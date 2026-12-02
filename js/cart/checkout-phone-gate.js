// @ts-check
// ==========================================
// NISHA CHECKOUT — «ворота» подтверждения телефона
// Кнопка «Подтвердить заказ» до подтверждения номера выглядит неактивной, но нажимается:
// вместо молчаливого игнора мы спокойно показываем, что сделать (подсветка поля и кнопки «Подтвердить»).
// Красный текст появляется только после попытки оформить заказ, а не сразу при открытии формы.
// ==========================================

import { invokeAction, hasAction } from '../core/action-registry.js';
import { tSafe } from '../core/runtime-env.js';

const HINT_KEY = 'checkout.otp_status';
const ATTENTION_KEY = 'checkout.otp_status_attention';
/** @type {ReturnType<typeof setTimeout> | undefined} */
let _nudgeTimer;

/**
 * Включает/выключает «готовность» кнопки заказа. Кнопка остаётся кликабельной всегда:
 * неготовое состояние = приглушённая + aria-disabled, нажатие объясняет, что не так.
 * @param {HTMLElement | null} btn
 * @param {boolean} ready
 */
export function setOrderSubmitReady(btn, ready) {
    if (!btn) return;
    btn.style.opacity = ready ? '1' : '0.5';
    btn.style.pointerEvents = 'auto';
    if (typeof btn.setAttribute === 'function') btn.setAttribute('aria-disabled', ready ? 'false' : 'true');
    if (ready) resetPhoneStatusHint();
}

/** Возвращает подсказку под телефоном в спокойное состояние (без красного). */
export function resetPhoneStatusHint() {
    if (typeof document === 'undefined') return;
    const status = document.getElementById('otpStatus');
    if (!status || !status.classList || !status.classList.contains('is-attention')) return;
    status.classList.remove('is-attention');
    status.setAttribute('data-i18n', HINT_KEY);
    status.textContent = tSafe(HINT_KEY, 'Подтвердите номер в Telegram: один тап — и можно оформлять заказ.');
}

/**
 * Нажали «Подтвердить заказ» без подтверждённого номера: показываем, что сделать, прямо у поля.
 * Без модалок и без потери введённых данных.
 */
export function nudgePhoneVerification() {
    if (typeof document === 'undefined') return;
    const status = document.getElementById('otpStatus');
    const wrapper = document.getElementById('checkoutPhoneWrapper');
    const phoneInput = /** @type {HTMLInputElement | null} */ (document.getElementById('orderPhone'));
    const btnOtp = document.getElementById('btnGetOtp');

    if (status) {
        status.style.display = 'block';
        status.setAttribute('data-i18n', ATTENTION_KEY);
        status.textContent = tSafe(ATTENTION_KEY, 'Чтобы оформить заказ, подтвердите номер: нажмите «Подтвердить» рядом с телефоном.');
        // Перезапуск короткой анимации «внимание» при каждом нажатии
        status.classList.remove('is-attention');
        void status.offsetWidth;
        status.classList.add('is-attention');
    }

    const reduceMotion = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (wrapper && typeof wrapper.scrollIntoView === 'function') {
        wrapper.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' });
    }

    const digits = phoneInput ? phoneInput.value.replace(/\D/g, '') : '';
    if (phoneInput && digits.length <= 3) {
        // Номер ещё не введён — сразу ставим курсор в поле
        try { phoneInput.focus({ preventScroll: true }); } catch { phoneInput.focus(); }
    } else if (btnOtp) {
        btnOtp.classList.remove('otp-nudge');
        void btnOtp.offsetWidth;
        btnOtp.classList.add('otp-nudge');
        // По таймеру, а не по animationend: при «меньше движения» анимации нет, а подсветка должна погаснуть
        clearTimeout(_nudgeTimer);
        _nudgeTimer = setTimeout(() => btnOtp.classList.remove('otp-nudge'), 1100);
    }

    if (hasAction('triggerHaptic')) invokeAction('triggerHaptic', 'warning');
}
