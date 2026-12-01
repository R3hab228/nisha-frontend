// @ts-check
// ==========================================
// NISHA CHECKOUT — DRAFT STORAGE, PROMOCODES & PAYMENT DROPDOWN
// ==========================================

import {
    cartState,
    parseCartPrice,
    renderPromoCodeNotice,
    getActiveCart,
    setSelectedCityRefState,
    setSelectedBranchRefState
} from './cart-state.js';
import { updateCartUI } from './cart-ui.js';
import { hasAction, invokeAction } from '../core/action-registry.js';
import { getRuntimeStorage, tSafe } from '../core/runtime-env.js';

/**
 * Защита поля промокода от автозаполнения браузера (Chrome подставлял туда ФИО).
 */
export function sanitizePromoField() {
    const promoEl = /** @type {HTMLInputElement | null} */ (document.getElementById('promoInput'));
    if (!promoEl) return;
    const val = (promoEl.value || '').trim();
    if (!val || (typeof window !== 'undefined' && window.appliedPromoCode)) return;
    const normStr = (/** @type {any} */ s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const nameVal = normStr((/** @type {HTMLInputElement | null} */ (document.getElementById('orderName')))?.value);
    const profName = normStr(typeof window !== 'undefined' && window.userProfile?.full_name);
    const v = normStr(val);
    const looksLikeName = /\s/.test(v) || (nameVal && v === nameVal) || (profName && v === profName);
    if (looksLikeName) promoEl.value = '';
}

/**
 * Сохраняет текущий черновик формы оформления заказа в sessionStorage.
 */
export function saveCheckoutDraft() {
    try {
        const draft = {
            name: (/** @type {HTMLInputElement | null} */ (document.getElementById('orderName')))?.value || '',
            phone: (/** @type {HTMLInputElement | null} */ (document.getElementById('orderPhone')))?.value || '',
            city: (/** @type {HTMLInputElement | null} */ (document.getElementById('orderCity')))?.value || '',
            branch: (/** @type {HTMLInputElement | null} */ (document.getElementById('orderBranch')))?.value || '',
            cityRef: (typeof window !== 'undefined' && window.selectedCityRef) || cartState.selectedCityRef || '',
            branchRef: (typeof window !== 'undefined' && window.selectedBranchRef) || cartState.selectedBranchRef || '',
            paymentMethod: (/** @type {HTMLInputElement | null} */ (document.getElementById('orderPaymentMethod')))?.value || '',
            paymentSelectedText: document.getElementById('paymentSelectedText')?.textContent || ''
        };
        const store = getRuntimeStorage();
        if (store && store.session) {
            store.session.setJSON('nisha_checkout_draft', draft);
        } else {
            try {
                if (typeof sessionStorage !== 'undefined') {
                    sessionStorage.setItem('nisha_checkout_draft', JSON.stringify(draft));
                }
            } catch {}
        }
    } catch {}
}

/**
 * Восстанавливает черновик оформления заказа из sessionStorage.
 * @returns {boolean}
 */
export function restoreCheckoutDraft() {
    try {
        const store = getRuntimeStorage();
        let draft = null;
        if (store && store.session) {
            draft = store.session.getJSON('nisha_checkout_draft', null);
        } else {
            try {
                if (typeof sessionStorage !== 'undefined') {
                    const raw = sessionStorage.getItem('nisha_checkout_draft');
                    draft = raw ? JSON.parse(raw) : null;
                }
            } catch {
                draft = null;
            }
        }
        if (!draft || typeof draft !== 'object') return false;

        let hasRestored = false;
        const nameEl = /** @type {HTMLInputElement | null} */ (document.getElementById('orderName'));
        const phoneEl = /** @type {HTMLInputElement | null} */ (document.getElementById('orderPhone'));
        const cityEl = /** @type {HTMLInputElement | null} */ (document.getElementById('orderCity'));
        const branchEl = /** @type {HTMLInputElement | null} */ (document.getElementById('orderBranch'));

        if (nameEl && draft.name) { nameEl.value = draft.name; hasRestored = true; }
        if (phoneEl && draft.phone) { phoneEl.value = draft.phone; hasRestored = true; }
        if (cityEl && draft.city) { cityEl.value = draft.city; hasRestored = true; }
        if (branchEl && draft.branch) { branchEl.value = draft.branch; hasRestored = true; }

        const paymentMethodEl = /** @type {HTMLInputElement | null} */ (document.getElementById('orderPaymentMethod'));
        const txtEl = document.getElementById('paymentSelectedText');
        if (draft.paymentMethod && paymentMethodEl) {
            const rawDraftPm = String(draft.paymentMethod).toLowerCase();
            const codAllowed = (typeof window !== 'undefined' && window.analytics && typeof window.analytics.isFeatureEnabled === 'function')
                ? window.analytics.isFeatureEnabled('enable_cod_payment', true)
                : true;
            const isCod = codAllowed && (rawDraftPm.includes('200') || rawDraftPm.includes('налож') || rawDraftPm.includes('наклад') || rawDraftPm.includes('delivery') || rawDraftPm.includes('cod'));
            paymentMethodEl.value = isCod ? 'Наложка (предоплата 200грн)' : 'Полная предоплата';
            if (txtEl) {
                txtEl.setAttribute('data-i18n', isCod ? 'checkout.payment_cod' : 'checkout.payment_full');
                txtEl.textContent = tSafe(isCod ? 'checkout.payment_cod' : 'checkout.payment_full', draft.paymentSelectedText || paymentMethodEl.value);
            }
        } else if (draft.paymentSelectedText && txtEl) {
            txtEl.textContent = draft.paymentSelectedText;
        }

        if (draft.cityRef) setSelectedCityRefState(draft.cityRef);
        if (draft.branchRef) setSelectedBranchRefState(draft.branchRef);
        return hasRestored;
    } catch { return false; }
}

/**
 * Очищает сохранённый черновик оформления заказа.
 */
export function clearCheckoutDraft() {
    const store = getRuntimeStorage();
    if (store && store.session) {
        store.session.remove('nisha_checkout_draft');
    }
    try {
        if (typeof sessionStorage !== 'undefined') {
            sessionStorage.removeItem('nisha_checkout_draft');
        }
    } catch {}
}

/**
 * Сбрасывает inline-стили выпадающего меню способа оплаты.
 * @param {HTMLElement|null} pd
 */
export function resetPaymentDropdownStyles(pd) {
    if (!pd) return;
    pd.style.display = 'none';
    pd.style.opacity = '0';
    pd.style.visibility = 'hidden';
    pd.style.transform = 'translateY(-6px)';
    pd.style.position = 'absolute';
    pd.style.top = '';
    pd.style.left = '';
    pd.style.width = '';
}

/**
 * Закрывает выпадающее меню выбора способа оплаты.
 */
export function closePaymentDropdown() {
    const pd = document.getElementById('paymentDropdown');
    const display = document.getElementById('paymentDisplay');
    const isDisplayOpen = Boolean(display && display.classList.contains('is-open'));
    let isPopoverOpen = false;
    if (pd && typeof pd.matches === 'function') {
        try { isPopoverOpen = pd.matches(':popover-open'); } catch {}
    }
    const isVisibleStyle = Boolean(pd && pd.style.display && pd.style.display !== 'none');
    if (!isDisplayOpen && !isPopoverOpen && !isVisibleStyle) return;

    const arrow = document.getElementById('paymentArrow');
    if (display) display.classList.remove('is-open');
    if (arrow) arrow.style.transform = 'rotate(0deg)';
    if (hasAction('hidePopoverSafe')) {
        invokeAction('hidePopoverSafe', pd);
    } else if (pd && typeof pd.hidePopover === 'function') {
        try { if (isPopoverOpen) pd.hidePopover(); } catch {}
    }
    resetPaymentDropdownStyles(pd);
}

/**
 * Нормализует строковое представление способа оплаты к каноничному виду БД.
 * @param {string} val
 * @returns {'Наложка (предоплата 200грн)'|'Полная предоплата'}
 */
export function normalizePaymentMethodRu(val) {
    const s = String(val || '').toLowerCase();
    if (s.includes('200') || s.includes('налож') || s.includes('наклад') || s.includes('delivery') || s.includes('cod')) {
        return 'Наложка (предоплата 200грн)';
    }
    return 'Полная предоплата';
}

/**
 * Синхронизирует класс .is-selected на пунктах #paymentDropdown с выбранным способом оплаты.
 * @param {string} selectedVal
 */
function syncPaymentDropdownSelectedState(selectedVal) {
    const pd = document.getElementById('paymentDropdown');
    if (!pd || typeof pd.querySelectorAll !== 'function') return;
    const normalized = normalizePaymentMethodRu(selectedVal);
    pd.querySelectorAll('.payment-dropdown-option').forEach(opt => {
        const optVal = normalizePaymentMethodRu(opt.getAttribute('data-payment-method') || '');
        opt.classList.toggle('is-selected', optVal === normalized);
    });
}

/**
 * Выбирает способ оплаты и сохраняет выбор в черновик заказа.
 * @param {string} dbVal
 * @param {string} [displayLabel]
 */
export function selectPaymentMethod(dbVal, displayLabel) {
    const txt = document.getElementById('paymentSelectedText');
    const input = /** @type {HTMLInputElement | null} */ (document.getElementById('orderPaymentMethod'));
    const codAllowed = (typeof window !== 'undefined' && window.analytics && typeof window.analytics.isFeatureEnabled === 'function')
        ? window.analytics.isFeatureEnabled('enable_cod_payment', true)
        : true;
    const rawNormalized = normalizePaymentMethodRu(dbVal);
    const ruVal = (!codAllowed && rawNormalized.includes('200')) ? 'Полная предоплата' : rawNormalized;
    if (txt) {
        txt.setAttribute('data-i18n', ruVal.includes('200') ? 'checkout.payment_cod' : 'checkout.payment_full');
        txt.textContent = (!codAllowed && rawNormalized.includes('200'))
            ? tSafe('checkout.payment_full', 'Полная предоплата')
            : (displayLabel || dbVal);
    }
    if (input) input.value = ruVal;
    syncPaymentDropdownSelectedState(ruVal);
    saveCheckoutDraft();
    closePaymentDropdown();
}

/**
 * Переключает открытие выпадающего списка способа оплаты.
 */
export function togglePaymentDropdown() {
    const pd = document.getElementById('paymentDropdown');
    const display = document.getElementById('paymentDisplay');
    const arrow = document.getElementById('paymentArrow');
    if (!pd) return;
    const isPopoverOpen = hasAction('isPopoverOpenSafe')
        ? Boolean(invokeAction('isPopoverOpenSafe', pd))
        : (() => { try { return Boolean(pd.matches && pd.matches(':popover-open')); } catch { return false; } })();
    const isOpen = isPopoverOpen || (pd.style.display === 'block' && pd.style.opacity === '1') || (display && display.classList.contains('is-open'));
    if (isOpen) {
        closePaymentDropdown();
    } else {
        const currentInput = /** @type {HTMLInputElement | null} */ (document.getElementById('orderPaymentMethod'));
        syncPaymentDropdownSelectedState(currentInput ? currentInput.value : '');
        const bd = document.getElementById('branchDropdown');
        if (bd) bd.style.display = 'none';
        const cd = document.getElementById('cityDropdown');
        if (cd) cd.style.display = 'none';
        if (display) display.classList.add('is-open');
        if (hasAction('showPopoverSafe')) {
            invokeAction('showPopoverSafe', pd);
        } else if (typeof pd.showPopover === 'function') {
            try { pd.showPopover(); } catch {}
        }
        const isNowOpen = hasAction('isPopoverOpenSafe')
            ? Boolean(invokeAction('isPopoverOpenSafe', pd))
            : (() => { try { return Boolean(pd.matches && pd.matches(':popover-open')); } catch { return false; } })();
        if (display && isNowOpen) {
            const rect = display.getBoundingClientRect();
            pd.style.position = 'fixed';
            pd.style.top = `${Math.round(rect.bottom + 4)}px`;
            pd.style.bottom = 'auto';
            pd.style.left = `${Math.round(rect.left)}px`;
            pd.style.width = `${Math.round(rect.width)}px`;
            pd.style.margin = '0';
        } else {
            pd.style.top = 'calc(100% + 4px)';
        }
        pd.style.display = 'block';
        requestAnimationFrame(() => {
            pd.style.opacity = '1';
            pd.style.visibility = 'visible';
            pd.style.transform = 'translateY(0)';
            if (arrow) arrow.style.transform = 'rotate(180deg)';
        });
    }
}

/**
 * Привязывает синхронизацию Popover API и скрытие списка оплаты при скролле.
 */
export function initPaymentPopoverSync() {
    if (typeof document === 'undefined') return;
    const pd = /** @type {(HTMLElement & Record<string, any>) | null} */ (document.getElementById('paymentDropdown'));
    if (pd && !pd._popoverBound) {
        pd._popoverBound = true;
        pd.addEventListener('toggle', (evt) => {
            if (evt.newState === 'closed') {
                const display = document.getElementById('paymentDisplay');
                const arrow = document.getElementById('paymentArrow');
                if (display) display.classList.remove('is-open');
                if (arrow) arrow.style.transform = 'rotate(0deg)';
                resetPaymentDropdownStyles(pd);
            }
        });
    }
    const checkoutModal = /** @type {(HTMLElement & Record<string, any>) | null} */ (document.getElementById('checkoutModal'));
    if (checkoutModal && !checkoutModal._scrollDismissBound) {
        checkoutModal._scrollDismissBound = true;
        checkoutModal.addEventListener('scroll', () => {
            closePaymentDropdown();
        }, { capture: true, passive: true });
    }
}

let _promoApplySeq = 0;

/**
 * Применяет промокод через API `/api/check-promo` и пересчитывает итог корзины.
 * @returns {Promise<void>}
 */
export async function applyPromoCode() {
    sanitizePromoField();
    const promoInputEl = /** @type {HTMLInputElement | null} */ (document.getElementById('promoInput'));
    const input = (promoInputEl ? promoInputEl.value : '').trim().toUpperCase();
    const msg = document.getElementById('promoMessage');
    const btn = document.querySelector('.promo-wrapper button');

    if (!input) return;

    const reqSeq = ++_promoApplySeq;
    if (btn) btn.textContent = '...';

    const currentCart = getActiveCart();
    const originalTotal = currentCart.reduce((sum, item) => sum + parseCartPrice(item.price), 0);

    try {
        const data = await window.apiClient.post('/api/check-promo', {
            code: input,
            cartTotal: originalTotal
        }, { timeout: 10000, retries: 1 });
        if (reqSeq !== _promoApplySeq) return;

        const store = getRuntimeStorage();
        const currentLang = store ? store.get('nisha_lang', 'ua') : 'ua';
        if (typeof i18next !== 'undefined' && i18next.language !== currentLang) {
            await i18next.changeLanguage(currentLang);
        }

        const limitErrorText = tSafe('checkout.promo_limit', 'Лимит использований исчерпан');
        const invalidErrorText = tSafe('checkout.promo_invalid', 'Неверный промокод');

        if (data && data.success) {
            cartState.currentPromoDiscount = data.discount_percent;
            cartState.appliedPromoCode = input;
            if (typeof window !== 'undefined') {
                window.currentPromoDiscount = cartState.currentPromoDiscount;
                window.appliedPromoCode = cartState.appliedPromoCode;
                window.currentPromoFixed = data.is_fixed ? (data.fixed_amount || data.saved_money) : null;
            }
            updateCartUI();
            invokeAction('playSound', 'chimes', { kind: 'success' });
        } else {
            cartState.currentPromoDiscount = 0;
            cartState.appliedPromoCode = '';
            if (typeof window !== 'undefined') {
                window.currentPromoDiscount = 0;
                window.appliedPromoCode = '';
                window.currentPromoFixed = null;
            }

            let errorMsg = invalidErrorText;
            if (data && data.message && (data.message.includes('Лимит') || data.message.includes('Ліміт') || data.message.includes('limit'))) {
                errorMsg = limitErrorText;
            }
            if (msg) {
                msg.innerHTML = renderPromoCodeNotice({
                    isError: true,
                    message: errorMsg
                });
            }
            updateCartUI();
            invokeAction('playSound', 'chord', { kind: 'alert' });
        }
    } catch (err) {
        const e = /** @type {any} */ (err);
        if (e && (e.name === 'AbortError' || e.isTimeout)) {
            const warmingMsg = tSafe('checkout.promo_warming', 'Сервер запускается, нажмите «Применить» ещё раз');
            if (msg) {
                msg.innerHTML = renderPromoCodeNotice({
                    isWarning: true,
                    message: warmingMsg
                });
            }
        } else {
            const errMsg = tSafe('checkout.promo_error', 'Ошибка сервера');
            if (msg) {
                msg.innerHTML = renderPromoCodeNotice({
                    isError: true,
                    message: errMsg
                });
            }
            invokeAction('playSound', 'chord', { kind: 'alert' });
        }
        updateCartUI();
    }

    if (btn) btn.textContent = tSafe('checkout.apply', 'ПРИМЕНИТЬ');
}
