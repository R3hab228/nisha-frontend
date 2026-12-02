// @ts-check
// ==========================================
// NISHA AUTH CHECKOUT OTP FLOW (LAZY CHUNK)
// ==========================================

import { apiClient, showToast } from '../../src/modules/index.js';
import { getRuntimeStorage, getRuntimeSupabase, getTurnstileApi, tSafe } from '../core/runtime-env.js';

const _apiClient = /** @type {import('../core/types.js').NishaApiClient} */ (apiClient);

/** @type {ReturnType<typeof setInterval> | null} */
let otpInterval = null;
let _otpPollSessionToken = 0;
/** @type {Promise<boolean> | null} */
let _otpCheckInFlight = null;
/** @type {(() => Promise<boolean>) | null} */
let _checkActiveOtp = null;

export function stopOtpCountdown() {
    if (otpInterval) {
        clearInterval(otpInterval);
        otpInterval = null;
    }
}

export function stopOtpPolling() {
    _otpPollSessionToken++;
    _otpCheckInFlight = null;
    _checkActiveOtp = null;
    if (typeof window !== 'undefined' && window.otpPollInterval) {
        clearTimeout(window.otpPollInterval);
        clearInterval(window.otpPollInterval);
        window.otpPollInterval = null;
    }
}

export function checkActiveOtpOnResume() {
    if (typeof _checkActiveOtp === 'function') {
        return _checkActiveOtp();
    }
    return Promise.resolve(false);
}

/**
 * @typedef {Object} OtpFlowContext
 * @property {() => any} getActiveUser
 * @property {() => string} getUserPhone
 * @property {(inputPhone: any, verifiedPhone: any) => boolean} isPhoneMatchingVerified
 * @property {(btnOtp: HTMLButtonElement | null) => void} setOtpButtonDefault
 * @property {() => Promise<void> | void} checkPhoneAuth
 * @property {(height?: number) => string} getWin95HourglassHtml
 * @property {() => string | null} getTurnstileOtpToken
 * @property {() => any} getTurnstileOtpWidgetId
 * @property {() => void} clearTurnstileOtpToken
 */

/**
 * Heavy checkout OTP verification flow:
 * Turnstile verification -> blacklist check -> RPC OTP generation ->
 * Telegram deep-link token -> serialized 2s polling with 150s deadline.
 *
 * @param {OtpFlowContext} ctx
 */
export async function runGenerateAndSendOTP(ctx) {
    const sb = getRuntimeSupabase();
    const rawPhone = (/** @type {HTMLInputElement | null} */ (document.getElementById('orderPhone')))?.value || '';
    const cleanPhone = rawPhone.replace(/[^\d+]/g, '');

    if (!cleanPhone || cleanPhone.length < 10) {
        showToast(tSafe('orders_modal.err_phone', 'Введите корректный номер телефона!'), 'error');
        return;
    }

    const btnOtp = /** @type {HTMLButtonElement | null} */ (document.getElementById('btnGetOtp'));
    if (!btnOtp || btnOtp.disabled) return;

    // Проверяем: если уже подтвержден в профиле
    const uPhone = (typeof ctx.getUserPhone === 'function' ? ctx.getUserPhone() : '').replace(/[^\d+]/g, '');
    if (uPhone && ctx.isPhoneMatchingVerified(cleanPhone, uPhone)) {
        ctx.checkPhoneAuth();
        return;
    }

    // Токен Turnstile из памяти
    const widgetId = ctx.getTurnstileOtpWidgetId();
    const tsApi = getTurnstileApi();
    const turnToken = ctx.getTurnstileOtpToken()
        || (tsApi && widgetId !== null && widgetId !== undefined ? tsApi.getResponse(widgetId) : null);

    // Блокируем кнопку от двойных нажатий
    btnOtp.disabled = true;
    btnOtp.textContent = tSafe('auth.db_connecting', 'Связь с БД...');
    btnOtp.style.opacity = '0.5';

    // Верификация капчи на бэкенде
    if (turnToken) {
        try {
            const vData = await _apiClient.post('/api/verify-turnstile', { token: turnToken }, { timeout: 8000 });
            if (!vData || !vData.success) {
                showToast(tSafe('auth.turnstile_err', 'Ошибка проверки безопасности Turnstile'), 'error');
                if (tsApi && widgetId !== null && widgetId !== undefined) {
                    tsApi.reset(widgetId);
                }
                ctx.clearTurnstileOtpToken();
                ctx.setOtpButtonDefault(btnOtp);
                return;
            }
        } catch (err) {
            console.warn('[TURNSTILE VERIFY FAILOVER]', err);
        }
    }

    if (!sb) {
        ctx.setOtpButtonDefault(btnOtp);
        return;
    }

    // 1. Проверяем черный список через защищенный серверный API (без прямого чтения таблицы blacklist)
    let isBlacklisted = false;
    try {
        const client = (typeof window !== 'undefined' && window.apiClient && typeof window.apiClient.post === 'function')
            ? window.apiClient
            : _apiClient;
        if (client && typeof client.post === 'function') {
            const blRes = await client.post('/api/auth/check-blacklist', { phone: cleanPhone }, { timeout: 6000, retries: 1 });
            isBlacklisted = Boolean(blRes && blRes.blacklisted);
        }
    } catch (err) {
        console.warn('[OTP] blacklist check warning:', err);
    }
    if (isBlacklisted) {
        const statusEl = document.getElementById('otpStatus');
        const secBlockedText = tSafe('profile.security_blocked', '[!] ОШИБКА БЕЗОПАСНОСТИ: ВАШ НОМЕР ЗАБЛОКИРОВАН');
        if (statusEl) statusEl.innerHTML = `<span class="otp-status-blocked">${secBlockedText}</span>`;
        showToast(tSafe('auth.access_denied', 'Доступ запрещен'), 'error');
        ctx.setOtpButtonDefault(btnOtp);
        return;
    }

    // 2. Двойная проверка: вдруг номер уже подтвержден
    let vResult = null;
    try {
        const vRes = await sb.rpc('check_otp_verified', { p_phone: cleanPhone });
        vResult = vRes?.data || null;
    } catch (err) {
        console.error('[OTP] check_otp_verified error:', err);
        showToast(tSafe('checkout.promo_error', 'Ошибка сервера'), 'error');
        ctx.setOtpButtonDefault(btnOtp);
        return;
    }
    const existCode = vResult ? [{ is_verified: true }] : [];
    if (existCode && existCode.length > 0 && existCode[0].is_verified) {
        ctx.checkPhoneAuth();
        return;
    }

    // 3. Таймер ожидания (60 сек) на основе временной метки (не замерзает при сворачивании)
    const otpEndTime = Date.now() + 60 * 1000;
    const updateOtpBtnText = () => {
        const remaining = Math.max(0, Math.ceil((otpEndTime - Date.now()) / 1000));
        if (remaining > 0) {
            btnOtp.textContent = tSafe('auth.wait_sec', `Ждите ${remaining}с`, { sec: remaining });
            return false;
        }
        stopOtpCountdown();
        ctx.setOtpButtonDefault(btnOtp);
        return true;
    };

    updateOtpBtnText();
    stopOtpCountdown();
    otpInterval = setInterval(updateOtpBtnText, 1000);

    // 4. Генерация кода в базе
    let otpError = null;
    try {
        const genRes = await sb.rpc('generate_secure_otp', { p_phone: cleanPhone });
        otpError = genRes?.error || null;
    } catch (err) {
        otpError = err;
    }
    // Ожидающую OTP-запись теперь создаёт и сервер (/api/auth/telegram-link-token).
    // Блокируем поток только на BLACKLISTED; прочие ошибки прямого RPC (в т.ч. отозванные права anon) не фатальны.
    if (otpError && !/BLACKLISTED/i.test(String(otpError?.message || ''))) {
        console.warn('[OTP] generate_secure_otp skipped, server will create pending OTP:', otpError);
        otpError = null;
    }
    if (otpError) {
        const errText = String(otpError?.message || '');
        if (/BLACKLISTED/i.test(errText)) {
            const statusEl = document.getElementById('otpStatus');
            const secBlockedText = tSafe('profile.security_blocked', '[!] ОШИБКА БЕЗОПАСНОСТИ: ВАШ НОМЕР ЗАБЛОКИРОВАН');
            if (statusEl) statusEl.innerHTML = `<span class="otp-status-blocked">${secBlockedText}</span>`;
            showToast(tSafe('auth.access_denied', 'Доступ запрещен'), 'error');
        } else {
            showToast(tSafe('checkout.promo_error', 'Ошибка сервера'), 'error');
        }
        stopOtpCountdown();
        ctx.setOtpButtonDefault(btnOtp);
        return;
    }

    // 5. Получаем одноразовый токен и открываем Telegram-бота
    const payloadPhone = cleanPhone.replace('+', '');
    const activeUser = ctx.getActiveUser();
    let tgLink = '';
    try {
        const client = (typeof window !== 'undefined' && window.apiClient && typeof window.apiClient.post === 'function')
            ? window.apiClient
            : _apiClient;
        if (client && typeof client.post === 'function') {
            const tokenRes = await client.post('/api/auth/telegram-link-token', {
                type: 'otp',
                phone: cleanPhone
            }, { timeout: 8000, retries: 1 });
            if (tokenRes && typeof tokenRes.botUrl === 'string' && /^https:\/\/t\.me\/[a-zA-Z0-9_/?=&%-]+$/.test(tokenRes.botUrl)) {
                tgLink = tokenRes.botUrl;
                // Гость: сохраняем proof-токен — после подтверждения в боте он даёт доступ к заказам ТОЛЬКО этому браузеру
                if (!activeUser && typeof tokenRes.token === 'string' && /^otpt_[A-Za-z0-9_-]{16,48}$/.test(tokenRes.token)) {
                    try {
                        const proofStore = getRuntimeStorage();
                        if (proofStore) {
                            proofStore.setJSON('nisha_phone_proof_v1', {
                                token: tokenRes.token,
                                last9: payloadPhone.replace(/[^\d]/g, '').slice(-9),
                                ts: Date.now()
                            });
                        }
                    } catch {}
                }
            }
        }
    } catch (tokenErr) {
        console.warn('[OTP] telegram-link-token fallback:', tokenErr);
    }

    if (!tgLink) {
        if (!activeUser || !activeUser.id) {
            // Гостевой фоллбэк без UUID (не изменяет profiles)
            tgLink = `https://t.me/nisha_store1_bot?start=otp_${payloadPhone}`;
        } else {
            showToast(tSafe('checkout.promo_error', 'Ошибка сервера'), 'error');
            stopOtpCountdown();
            ctx.setOtpButtonDefault(btnOtp);
            return;
        }
    }

    if (/android|iphone|ipad|ipod/i.test(navigator.userAgent.toLowerCase())) {
        window.location.href = tgLink;
    } else {
        window.open(tgLink, '_blank', 'noopener,noreferrer');
    }

    const statusEl = document.getElementById('otpStatus');
    if (statusEl) {
        const botPromptText = tSafe('profile.go_to_bot_phone', "Перейдите в бота и нажмите 'СТАРТ' для подтверждения... ");
        statusEl.innerHTML = botPromptText + ' ' + ctx.getWin95HourglassHtml(14);
    }

    // 6. Сериализованный опрос базы данных каждые 2 секунды без наложения запросов (таймаут 2.5 минуты)
    stopOtpPolling();

    const pollSession = ++_otpPollSessionToken;
    const pollDeadline = Date.now() + 150 * 1000;
    const POLL_INTERVAL_MS = 2000;

    const doOtpCheck = () => {
        if (pollSession !== _otpPollSessionToken || !window.otpPollInterval) {
            return Promise.resolve(false);
        }
        if (_otpCheckInFlight) {
            return _otpCheckInFlight;
        }

        _otpCheckInFlight = (async () => {
            try {
                const { data: isVerified, error: rpcErr } = await sb.rpc('check_otp_verified', { p_phone: cleanPhone });
                if (pollSession !== _otpPollSessionToken) return false;
                if (!rpcErr && isVerified) {
                    stopOtpPolling();
                    stopOtpCountdown();
                    ctx.checkPhoneAuth();
                    return true;
                }
            } catch (pollErr) {
                console.warn('[OTP POLL] Ошибка проверки статуса:', pollErr);
            } finally {
                _otpCheckInFlight = null;
            }
            return false;
        })();

        return _otpCheckInFlight;
    };
    _checkActiveOtp = doOtpCheck;

    const scheduleNextPoll = () => {
        if (pollSession !== _otpPollSessionToken) return;
        window.otpPollInterval = setTimeout(async () => {
            if (pollSession !== _otpPollSessionToken || !window.otpPollInterval) return;

            if (Date.now() >= pollDeadline) {
                stopOtpPolling();
                stopOtpCountdown();
                if (btnOtp) {
                    ctx.setOtpButtonDefault(btnOtp);
                }
                if (statusEl) {
                    const expiredMsg = tSafe('checkout.otp_expired', 'Время ожидания подтверждения истекло. Запросите код снова.');
                    statusEl.innerHTML = `<span class="otp-status-expired">${expiredMsg}</span>`;
                }
                return;
            }

            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
                scheduleNextPoll();
                return; // Пропускаем опрос при скрытой вкладке для экономии ресурсов
            }

            const verified = await doOtpCheck();
            if (!verified && pollSession === _otpPollSessionToken && window.otpPollInterval) {
                scheduleNextPoll();
            }
        }, POLL_INTERVAL_MS);
    };

    scheduleNextPoll();
}
