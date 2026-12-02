// @ts-check
// ==========================================
// NISHA AUTH & SECURITY MODULE (OTP & Turnstile)
// ==========================================

import { store, storage } from '../../src/modules/index.js';
import { invokeAction, registerActions } from '../core/action-registry.js';
import { getRuntimeSupabase, getTurnstileApi, tSafe } from '../core/runtime-env.js';
import { fetchOtpVerifiedStatus } from '../core/phone-proof.js';

// --- CLOUDFLARE TURNSTILE (CAPTCHA / BOT SHIELD) ---
const locHost = (typeof window !== 'undefined' && window.location && window.location.hostname) || '';
const locProto = (typeof window !== 'undefined' && window.location && window.location.protocol) || '';
const isLocalhost = Boolean(
    locHost === 'localhost' ||
    locHost === '[::1]' ||
    locHost === '127.0.0.1' ||
    locHost.startsWith('192.168.') ||
    locHost.startsWith('10.') ||
    locProto === 'file:'
);

// Для локальной разработки используем официальный тестовый ключ Cloudflare (Always passes),
// чтобы challenges.cloudflare.com не возвращал ошибку 401 Unauthorized из-за несовпадения домена.
// На боевом домене (nisha-store.shop) используется продакшн-ключ.
const TURNSTILE_SITE_KEY = isLocalhost 
    ? '1x00000000000000000000AA' 
    : '0x4AAAAAAFPA7MSg5EklX3ye';

const _store = /** @type {import('../core/types.js').NishaStoreApi} */ (store);
const _storage = /** @type {import('../core/types.js').NishaStorageApi} */ (storage);

/** @type {any} */
let turnstileOtpWidgetId = null;
/** @type {any} */
let turnstilePropWidgetId = null;
/** @type {Promise<any> | null} */
let _turnstileLoadPromise = null;
/** @type {string | null} */
let _turnstileOtpToken = null;
/** @type {typeof import('./auth-otp-flow.js') | null} */
let _otpFlowMod = null;
/** @type {Promise<typeof import('./auth-otp-flow.js')> | null} */
let _otpFlowPromise = null;
window._turnstilePropToken = null;

function loadOtpFlowModule() {
    if (_otpFlowMod) return Promise.resolve(_otpFlowMod);
    if (!_otpFlowPromise) {
        _otpFlowPromise = import('./auth-otp-flow.js')
            .then((mod) => {
                _otpFlowMod = mod;
                return mod;
            })
            .catch((err) => {
                _otpFlowPromise = null;
                throw err;
            });
    }
    return _otpFlowPromise;
}

function ensureTurnstileLoaded() {
    const existingTs = getTurnstileApi();
    if (existingTs) {
        return Promise.resolve(existingTs);
    }
    if (_turnstileLoadPromise) {
        return _turnstileLoadPromise;
    }
    if (typeof document === 'undefined') {
        return Promise.resolve(null);
    }

    /** @type {{ promise: Promise<any>, resolve: (value?: any) => void }} */
    const { promise, resolve } = typeof Promise.withResolvers === 'function'
        ? Promise.withResolvers()
        : (() => {
            /** @type {(value?: any) => void} */
            let res = () => {};
            const p = new Promise((r) => { res = r; });
            return { promise: p, resolve: res };
        })();
    _turnstileLoadPromise = promise;

    const existing = document.querySelector('script[src*="challenges.cloudflare.com/turnstile/v0/api.js"]');
    if (existing) {
        const tsApi = getTurnstileApi();
        if (tsApi) {
            resolve(tsApi);
        } else {
            existing.addEventListener('load', () => resolve(getTurnstileApi()), { once: true });
            existing.addEventListener('error', () => {
                _turnstileLoadPromise = null;
                resolve(null);
            }, { once: true });
        }
        return _turnstileLoadPromise;
    }

    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve(getTurnstileApi());
    script.onerror = () => {
        _turnstileLoadPromise = null;
        resolve(null);
    };
    (document.head || document.documentElement).appendChild(script);

    return _turnstileLoadPromise;
}
window.ensureTurnstileLoaded = ensureTurnstileLoaded;

function initTurnstileOtpWidget() {
    const ts = getTurnstileApi();
    if (!ts) return;
    const otpContainer = document.getElementById('turnstile-otp-container');
    if (otpContainer && turnstileOtpWidgetId === null) {
        try {
            turnstileOtpWidgetId = ts.render('#turnstile-otp-container', {
                sitekey: TURNSTILE_SITE_KEY,
                size: 'compact',
                callback: function(/** @type {string} */ token) {
                    _turnstileOtpToken = token;
                },
                'expired-callback': function() {
                    _turnstileOtpToken = null;
                },
                'error-callback': function() {
                    _turnstileOtpToken = null;
                }
            });
        } catch(e) {
            console.warn('[TURNSTILE OTP ERROR]', e);
        }
    }
}

function initTurnstilePropWidget() {
    const ts = getTurnstileApi();
    if (!ts) return;
    const propContainer = document.getElementById('turnstile-prop-container');
    if (propContainer && turnstilePropWidgetId === null) {
        try {
            turnstilePropWidgetId = ts.render('#turnstile-prop-container', {
                sitekey: TURNSTILE_SITE_KEY,
                size: 'compact',
                callback: function(/** @type {string} */ token) {
                    window._turnstilePropToken = token;
                },
                'expired-callback': function() {
                    window._turnstilePropToken = null;
                },
                'error-callback': function() {
                    window._turnstilePropToken = null;
                }
            });
            window.turnstilePropWidgetId = turnstilePropWidgetId;
        } catch(e) {
            console.warn('[TURNSTILE PROP ERROR]', e);
        }
    }
}

function initTurnstileWidgets() {
    if (getTurnstileApi()) {
        initTurnstileOtpWidget();
        initTurnstilePropWidget();
        return;
    }
    ensureTurnstileLoaded().then((/** @type {any} */ ts) => {
        if (ts || getTurnstileApi()) {
            initTurnstileOtpWidget();
            initTurnstilePropWidget();
        }
    });
}
window.initTurnstileWidgets = initTurnstileWidgets;

// --- КОНТАКТНЫЕ ДАННЫЕ ЮЗЕРА ---
function getActiveUser() {
    const fromStore = (_store && typeof _store.get === 'function') ? _store.get('currentUser') : null;
    return fromStore || _store?.user || (typeof window !== 'undefined' ? window.currentUser : null) || null;
}

function getActiveProfile() {
    const fromStore = (_store && typeof _store.get === 'function') ? _store.get('userProfile') : null;
    return fromStore || _store?.profile || (typeof window !== 'undefined' ? window.userProfile : null) || null;
}

function getUserPhone() {
    const activeUser = getActiveUser();
    const profile = getActiveProfile();
    if (profile?.phone && profile.phone.trim()) {
        return profile.phone.trim();
    }
    if (activeUser?.phone && activeUser.phone.trim()) {
        return activeUser.phone.trim();
    }
    if (activeUser?.user_metadata?.phone && activeUser.user_metadata.phone.trim()) {
        return activeUser.user_metadata.phone.trim();
    }
    return (_storage ? _storage.get('nisha_last_phone', '') : (typeof localStorage !== 'undefined' ? localStorage.getItem('nisha_last_phone') : '') || '').trim();
}
window.getUserPhone = getUserPhone;

function getUserTg() {
    const activeUser = getActiveUser();
    const profile = getActiveProfile();
    if (profile?.tg && profile.tg.trim()) {
        return profile.tg.trim();
    }
    if (activeUser?.user_metadata?.tg && activeUser.user_metadata.tg.trim()) {
        return activeUser.user_metadata.tg.trim();
    }
    return (_storage ? _storage.get('nisha_last_tg', '') : (typeof localStorage !== 'undefined' ? localStorage.getItem('nisha_last_tg') : '') || '').trim();
}

/**
 * @param {any} inputPhone
 * @param {any} verifiedPhone
 */
export function isPhoneMatchingVerified(inputPhone, verifiedPhone) {
    if (!inputPhone || !verifiedPhone) return false;
    const cleanA = String(inputPhone).replace(/\D/g, '');
    const cleanB = String(verifiedPhone).replace(/\D/g, '');
    if (!cleanA || !cleanB) return false;
    if (cleanA === cleanB) return true;
    if (cleanA.length >= 9 && cleanB.length >= 9) {
        return cleanA.slice(-9) === cleanB.slice(-9);
    }
    return false;
}

/** @param {HTMLButtonElement | null} btnOtp */
export function setOtpButtonSuccess(btnOtp) {
    if (!btnOtp) return;
    const successText = tSafe('checkout.btn_otp_success', 'УСПЕХ ✓');
    btnOtp.classList.add('btn-otp-success');
    btnOtp.setAttribute('data-i18n', 'checkout.btn_otp_success');
    btnOtp.disabled = true;
    btnOtp.style.display = 'block';
    btnOtp.style.pointerEvents = 'none';
    btnOtp.style.cursor = 'default';
    btnOtp.style.background = '#141414';
    btnOtp.style.borderColor = '#777';
    btnOtp.style.borderStyle = 'outset';
    btnOtp.style.opacity = '1';
    btnOtp.innerHTML = `<span class="otp-btn-success-label">${successText}</span>`;
}

/** @param {HTMLButtonElement | null} btnOtp */
export function setOtpButtonDefault(btnOtp) {
    if (!btnOtp) return;
    const defaultText = tSafe('checkout.btn_otp', 'Подтвердить');
    btnOtp.classList.remove('btn-otp-success');
    btnOtp.setAttribute('data-i18n', 'checkout.btn_otp');
    btnOtp.disabled = false;
    btnOtp.style.display = 'block';
    btnOtp.style.pointerEvents = 'auto';
    btnOtp.style.cursor = 'pointer';
    btnOtp.style.background = 'var(--text-main)';
    btnOtp.style.borderColor = '#eee';
    btnOtp.style.borderStyle = 'outset';
    btnOtp.style.opacity = '1';
    btnOtp.textContent = defaultText;
}

// Автоподстановка контактов в форму предложки и оформление заказа
function updateProposeAndCheckoutFields() {
    const phone = getUserPhone();
    const tg = getUserTg();
    const activeUser = getActiveUser();
    const profile = getActiveProfile();
    const isAuthenticated = Boolean(activeUser || profile);
    const profilePhone = String(profile?.phone || activeUser?.phone || activeUser?.user_metadata?.phone || (isAuthenticated ? phone : '') || '').trim();
    const profileTg = String(profile?.tg || activeUser?.user_metadata?.tg || (isAuthenticated ? tg : '') || '').trim();
    const hasCompleteProfileContacts = Boolean(isAuthenticated && profilePhone && profileTg);

    // 1. Предложка: если в профиле заполнены и телефон, и tg — поле связи скрывается и данные подставляются автоматически.
    // Если поле остаётся видимым — в него НИКОГДА не подставляются оба контакта сразу (только один: @tg или телефон).
    const propContactWrap = document.getElementById('propContactWrapper');
    const propContactInput = /** @type {HTMLInputElement | null} */ (document.getElementById('propContact'));
    if (hasCompleteProfileContacts) {
        if (propContactWrap) {
            propContactWrap.style.display = 'none';
            propContactWrap.hidden = true;
        }
        if (propContactInput) {
            propContactInput.value = `${profileTg} | ${profilePhone}`;
            if (propContactInput.dataset) {
                propContactInput.dataset.isProfileAuto = '1';
            }
        }
    } else {
        if (propContactWrap) {
            propContactWrap.style.display = 'block';
            propContactWrap.hidden = false;
        }
        if (propContactInput) {
            const wasProfileAuto = Boolean(propContactInput.dataset?.isProfileAuto === '1');
            if (propContactInput.dataset) {
                delete propContactInput.dataset.isProfileAuto;
            }
            const singleFallback = profileTg || profilePhone || tg || phone || '';
            const currentVal = String(propContactInput.value || '').trim();
            // Очищаем устаревшую связку "tg | phone" (после логаута или удаления одного из контактов профиля)
            if (wasProfileAuto || currentVal.includes('|')) {
                propContactInput.value = singleFallback;
            } else if (!currentVal && singleFallback) {
                propContactInput.value = singleFallback;
            }
        }
    }

    // 2. Оформление заказа: поле телефона всегда остается видимым
    const checkoutPhoneWrap = document.getElementById('checkoutPhoneWrapper');
    const orderPhoneInput = /** @type {HTMLInputElement | null} */ (document.getElementById('orderPhone'));
    const btnOtp = /** @type {HTMLButtonElement | null} */ (document.getElementById('btnGetOtp'));
    const statusOtp = document.getElementById('otpStatus');
    const btnSubmit = document.getElementById('btnSubmitOrder');

    if (checkoutPhoneWrap) checkoutPhoneWrap.style.display = 'flex';

    if (orderPhoneInput && phone) {
        if (!orderPhoneInput.value || !orderPhoneInput.dataset.userTyped) {
            if (typeof window !== 'undefined' && typeof window.formatPhoneInput === 'function') {
                window.formatPhoneInput(orderPhoneInput, phone);
            } else {
                orderPhoneInput.value = phone;
            }
        }
    }

    const currentInputPhone = orderPhoneInput?.value || '';
    if (phone && isPhoneMatchingVerified(currentInputPhone, phone)) {
        window.otpVerified = true;
        otpVerified = true;
        if (btnSubmit) {
            btnSubmit.style.opacity = '1';
            btnSubmit.style.pointerEvents = 'auto';
        }
        if (statusOtp) statusOtp.style.display = 'none';
        if (orderPhoneInput) {
            orderPhoneInput.classList.add('input-valid');
            orderPhoneInput.classList.remove('input-invalid');
        }
        if (btnOtp) {
            setOtpButtonSuccess(btnOtp);
        }
    }
}
window.updateProposeAndCheckoutFields = updateProposeAndCheckoutFields;

// --- ПЕСОЧНЫЕ ЧАСЫ (WIN95 SVG ДЛЯ СТАТУСА) ---
function getWin95HourglassHtml(height = 14) {
    return `<svg class="win95-pixel-hourglass" style="height:${height}px;width:auto" viewBox="0 0 15 24" shape-rendering="crispEdges">
<path fill="#fff" d="M3,4 H12 V8 H11 V9 H10 V10 H9 V11 H8 V13 H9 V14 H10 V15 H11 V16 H12 V20 H3 V16 H4 V15 H5 V14 H6 V13 H7 V11 H6 V10 H5 V9 H4 V8 H3 Z" />
<rect x="3" y="2" width="9" height="1" fill="#fff" />
<rect x="3" y="21" width="9" height="1" fill="#fff" />
<g class="hg-top-1"><rect x="3" y="4" width="9" height="1" fill="#000" /></g>
<g class="hg-top-2"><rect x="3" y="5" width="9" height="1" fill="#000" /></g>
<g class="hg-top-3"><rect x="3" y="6" width="9" height="1" fill="#000" /></g>
<g class="hg-top-4"><rect x="4" y="7" width="7" height="1" fill="#000" /></g>
<g class="hg-top-5"><rect x="5" y="8" width="5" height="1" fill="#000" /></g>
<g class="hg-top-6"><rect x="6" y="9" width="3" height="1" fill="#000" /><rect x="7" y="10" width="1" height="1" fill="#000" /></g>
<g class="hg-stream"><rect class="hg-drop-1" x="7" y="11" width="1" height="1" fill="#000" /><rect class="hg-drop-2" x="7" y="13" width="1" height="1" fill="#000" /></g>
<g class="hg-bot-1"><rect x="3" y="19" width="9" height="1" fill="#000" /></g>
<g class="hg-bot-2"><rect x="3" y="18" width="9" height="1" fill="#000" /></g>
<g class="hg-bot-3"><rect x="4" y="17" width="7" height="1" fill="#000" /></g>
<g class="hg-bot-4"><rect x="5" y="16" width="5" height="1" fill="#000" /></g>
<g class="hg-bot-5"><rect x="6" y="15" width="3" height="1" fill="#000" /><rect x="7" y="14" width="1" height="1" fill="#000" /></g>
<g class="hg-bot-sand"><rect x="6" y="18" width="3" height="2" fill="#fff" /></g>
</svg>`;
}

// --- OTP ПОДТВЕРЖДЕНИЕ НОМЕРА ТЕЛЕФОНА (ЧЕКАУТ) ---
let otpVerified = false;
window.otpVerified = otpVerified;

export function stopOtpPolling() {
    if (_otpFlowMod && typeof _otpFlowMod.stopOtpPolling === 'function') {
        _otpFlowMod.stopOtpPolling();
    }
    if (typeof window !== 'undefined' && window.otpPollInterval) {
        clearTimeout(window.otpPollInterval);
        clearInterval(window.otpPollInterval);
        window.otpPollInterval = null;
    }
}
if (typeof window !== 'undefined') {
    window.stopOtpPolling = stopOtpPolling;
}

let _phoneAuthCheckSeq = 0;

async function checkPhoneAuth() {
    const checkSeq = ++_phoneAuthCheckSeq;
    const sb = getRuntimeSupabase();
    const btnSubmit = document.getElementById('btnSubmitOrder');
    const btnOtp = /** @type {HTMLButtonElement | null} */ (document.getElementById('btnGetOtp'));
    const statusOtp = document.getElementById('otpStatus');
    const rawPhone = (/** @type {HTMLInputElement | null} */ (document.getElementById('orderPhone')))?.value || '';
    const cleanPhone = rawPhone.replace(/[^\d+]/g, ''); 

    const uPhone = (typeof getUserPhone === 'function' ? getUserPhone() : '').replace(/[^\d+]/g, '');
    const isProfileVerified = Boolean(uPhone && isPhoneMatchingVerified(cleanPhone, uPhone));

    if (isProfileVerified) {
        otpVerified = true;
        window.otpVerified = true;
        if (_storage) _storage.set('nisha_last_phone', cleanPhone);
        if (btnSubmit) {
            btnSubmit.style.opacity = '1';
            btnSubmit.style.pointerEvents = 'auto';
        }
        if (statusOtp) statusOtp.style.display = 'none';
        const phoneEl = document.getElementById('orderPhone');
        if (phoneEl) {
            phoneEl.classList.add('input-valid');
            phoneEl.classList.remove('input-invalid');
        }
        if (btnOtp) {
            setOtpButtonSuccess(btnOtp);
        }
        return;
    } 

    // Блокируем кнопку заказа по умолчанию
    otpVerified = false;
    window.otpVerified = false;
    if (btnSubmit) {
        btnSubmit.style.opacity = '0.5';
        btnSubmit.style.pointerEvents = 'none';
    }

    // Если номер короткий - просто показываем кнопку подтверждения
    if (!cleanPhone || cleanPhone.replace(/\D/g, '').length < 10) {
        if (btnOtp) {
            setOtpButtonDefault(btnOtp);
        }
        if (statusOtp) statusOtp.style.display = 'block';
        return;
    }

    // Проверяем статус на сервере: «подтверждено» только если номер подтвердил этот пользователь/браузер
    if (sb) {
        try {
            const vResult = await fetchOtpVerifiedStatus({ phone: cleanPhone });
            // Отбрасываем устаревший ответ, если пользователь успел изменить номер во время RPC
            const latestRaw = (/** @type {HTMLInputElement | null} */ (document.getElementById('orderPhone')))?.value || '';
            const latestClean = latestRaw.replace(/[^\d+]/g, '');
            if (checkSeq !== _phoneAuthCheckSeq || latestClean !== cleanPhone) return;
            const existCode = vResult ? [{ is_verified: true }] : [];
            
            if (existCode && existCode.length > 0 && existCode[0].is_verified) {
                // Номер уже подтвержден
                otpVerified = true;
                window.otpVerified = true;
                if (_storage) _storage.set('nisha_last_phone', cleanPhone);
                if (btnSubmit) {
                    btnSubmit.style.opacity = '1';
                    btnSubmit.style.pointerEvents = 'auto';
                }
                if (statusOtp) statusOtp.style.display = 'none';
                const phoneEl = document.getElementById('orderPhone');
                if (phoneEl) {
                    phoneEl.classList.add('input-valid');
                    phoneEl.classList.remove('input-invalid');
                }
                if (btnOtp) {
                    setOtpButtonSuccess(btnOtp);
                }
            } else {
                // Номер есть, но еще не подтвержден
                if (btnOtp) {
                    setOtpButtonDefault(btnOtp);
                }
                if (statusOtp) statusOtp.style.display = 'block';
            }
        } catch (err) {
            console.warn('[checkPhoneAuth] Ошибка проверки статуса подтверждения:', err);
        }
    }
}
window.checkPhoneAuth = checkPhoneAuth;

async function generateAndSendOTP() {
    const mod = await loadOtpFlowModule();
    return mod.runGenerateAndSendOTP({
        getActiveUser,
        getUserPhone,
        isPhoneMatchingVerified,
        setOtpButtonDefault,
        checkPhoneAuth,
        getWin95HourglassHtml,
        getTurnstileOtpToken: () => _turnstileOtpToken,
        getTurnstileOtpWidgetId: () => turnstileOtpWidgetId,
        clearTurnstileOtpToken: () => {
            _turnstileOtpToken = null;
        }
    });
}

// Мгновенная проверка OTP и восстановление таймера при возврате пользователя во вкладку
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
        if (_otpFlowMod && typeof _otpFlowMod.checkActiveOtpOnResume === 'function') {
            _otpFlowMod.checkActiveOtpOnResume();
        }
        if (_storage && _storage.get('nisha_pending_otp_phone')) {
            invokeAction('checkPendingPhoneVerification');
        }
        if (_storage && _storage.get('nisha_pending_otp_tg')) {
            invokeAction('checkPendingTgVerification');
        }
    }
});

registerActions({
    ensureTurnstileLoaded,
    initTurnstileOtpWidget,
    initTurnstilePropWidget,
    initTurnstileWidgets,
    getUserPhone,
    getUserTg,
    isPhoneMatchingVerified,
    setOtpButtonSuccess,
    setOtpButtonDefault,
    updateProposeAndCheckoutFields,
    getWin95HourglassHtml,
    checkPhoneAuth,
    generateAndSendOTP,
    stopOtpPolling
});
