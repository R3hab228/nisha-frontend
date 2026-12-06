// @ts-nocheck
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const locales = Object.fromEntries(['ua', 'ru', 'en'].map((l) => [l, JSON.parse(read(`locales/${l}.json`)).translation]));

const makeClassList = (initial = []) => {
    const set = new Set(initial);
    return {
        add: (c) => set.add(c),
        remove: (c) => set.delete(c),
        contains: (c) => set.has(c),
        toggle: (c, on) => (on ? set.add(c) : set.delete(c))
    };
};
const makeEl = (id, extra = {}) => {
    const attrs = {};
    return {
        id,
        style: {},
        value: '',
        textContent: '',
        offsetWidth: 10,
        classList: makeClassList(),
        attrs,
        setAttribute: (k, v) => { attrs[k] = String(v); },
        getAttribute: (k) => (k in attrs ? attrs[k] : null),
        scrollIntoView: vi.fn(),
        focus: vi.fn(),
        ...extra
    };
};

describe('Бронь: одна понятная формулировка в корзине и в оформлении', () => {
    it('корзина и форма говорят одно и то же: до оформления вещь свободна, после — за покупателем до оплаты', () => {
        for (const lang of ['ua', 'ru', 'en']) {
            const { cart, checkout } = locales[lang];
            // Бронь без таймера: никаких «2 часа» — вещь держится до оплаты или отмены менеджером
            expect(cart.warning, lang).not.toMatch(/2 (час|годин|hours)/);
            expect(checkout.desc, lang).not.toMatch(/2 (час|годин|hours)/);
            expect(cart.warning, lang).toMatch(/до оплат|until payment/);
            expect(checkout.desc, lang).toMatch(/до оплат|until payment/);
            // Старые противоречивые формулировки ушли
            expect(cart.warning, lang).not.toMatch(/не заброньован|не забронирован|not reserved/i);
            expect(checkout.desc, lang).not.toMatch(/^.*(Бронь 2|Reserved for 2)/);
        }
        expect(locales.ru.cart.warning).toMatch(/После оформления держим её за вами до оплаты/);
        expect(locales.ru.checkout.desc).toMatch(/После оформления вещь закрепится за вами до оплаты/);
    });

    it('предупреждение в корзине — янтарное (информация), а не красное (ошибка)', () => {
        const css = read('css/05-cart-footer-reviews-ui.css');
        expect(css).toMatch(/\.cart-warning-bar \[data-i18n="cart\.warning"\] \{ color: var\(--accent-yellow\) !important; \}/);
        expect(read('js/cart/cart-ui.js')).toMatch(/color: var\(--accent-yellow\);[^"]*" data-i18n="cart\.warning"/);
    });
});

describe('Подтверждение телефона: спокойная подсказка вместо красной ошибки', () => {
    let gate;
    let els;
    beforeEach(async () => {
        vi.resetModules();
        els = {
            otpStatus: makeEl('otpStatus'),
            checkoutPhoneWrapper: makeEl('checkoutPhoneWrapper'),
            orderPhone: makeEl('orderPhone'),
            btnGetOtp: makeEl('btnGetOtp'),
            btnSubmitOrder: makeEl('btnSubmitOrder')
        };
        globalThis.document = { getElementById: (id) => els[id] || null };
        globalThis.window = globalThis.window || {};
        globalThis.window.matchMedia = () => ({ matches: false });
        gate = await import('../js/cart/checkout-phone-gate.js');
    });

    it('в разметке подсказка нейтральная, без красного; кнопка заказа приглушена, но нажимается', () => {
        const html = read('index.html');
        const status = html.match(/<div id=otpStatus[^>]*>/)[0];
        expect(status).toContain('class=otp-status');
        expect(status).toContain('aria-live=polite');
        expect(status).not.toMatch(/accent-red/);
        const submit = html.match(/<button[^>]*id=btnSubmitOrder[^>]*>/)[0];
        expect(submit).toContain('aria-disabled=true');
        expect(submit).not.toMatch(/pointer-events:\s*none/);
        const css = read('css/lazy-product-checkout-modal.css');
        expect(css).toMatch(/#otpStatus\.otp-status \{[^}]*color: #9aa0a6/);
        expect(css).toMatch(/#otpStatus\.otp-status\.is-attention \{[^}]*color: var\(--accent-red\)/);
        expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\s*#otpStatus\.otp-status\.is-attention \{ animation: none; \}/);
    });

    it('setOrderSubmitReady: неготовая кнопка остаётся кликабельной и помечена aria-disabled', () => {
        gate.setOrderSubmitReady(els.btnSubmitOrder, false);
        expect(els.btnSubmitOrder.style.pointerEvents).toBe('auto');
        expect(els.btnSubmitOrder.style.opacity).toBe('0.5');
        expect(els.btnSubmitOrder.attrs['aria-disabled']).toBe('true');
        gate.setOrderSubmitReady(els.btnSubmitOrder, true);
        expect(els.btnSubmitOrder.style.opacity).toBe('1');
        expect(els.btnSubmitOrder.attrs['aria-disabled']).toBe('false');
    });

    it('нажали «Подтвердить заказ» без номера: красный текст «что сделать», прокрутка к полю, курсор в поле телефона', () => {
        gate.nudgePhoneVerification();
        expect(els.otpStatus.classList.contains('is-attention')).toBe(true);
        expect(els.otpStatus.attrs['data-i18n']).toBe('checkout.otp_status_attention');
        expect(els.otpStatus.style.display).toBe('block');
        expect(els.checkoutPhoneWrapper.scrollIntoView).toHaveBeenCalled();
        expect(els.orderPhone.focus).toHaveBeenCalled();
        expect(els.btnGetOtp.classList.contains('otp-nudge')).toBe(false);
    });

    it('номер введён, но не подтверждён: подсвечивается кнопка «Подтвердить», клавиатура не открывается', () => {
        vi.useFakeTimers();
        els.orderPhone.value = '+380 (99) 123-45-67';
        gate.nudgePhoneVerification();
        expect(els.orderPhone.focus).not.toHaveBeenCalled();
        expect(els.btnGetOtp.classList.contains('otp-nudge')).toBe(true);
        vi.advanceTimersByTime(1200);
        expect(els.btnGetOtp.classList.contains('otp-nudge')).toBe(false);
        vi.useRealTimers();
    });

    it('после подтверждения подсказка возвращается в спокойное состояние', () => {
        gate.nudgePhoneVerification();
        gate.setOrderSubmitReady(els.btnSubmitOrder, true);
        expect(els.otpStatus.classList.contains('is-attention')).toBe(false);
        expect(els.otpStatus.attrs['data-i18n']).toBe('checkout.otp_status');
    });

    it('оформление без подтверждения вызывает подсказку у поля, а auth.js управляет кнопкой через gate', () => {
        const submit = read('js/cart/checkout-submit.js');
        expect(submit).toMatch(/'phone_unverified'\);[\s\S]{0,200}nudgePhoneVerification\(\);\s*return;/);
        const auth = read('js/auth/auth.js');
        expect(auth).not.toMatch(/btnSubmit\.style\.pointerEvents = 'none'/);
        expect(auth.match(/setOrderSubmitReady\(btnSubmit, (true|false)\)/g).length).toBe(4);
        expect(read('js/auth/auth-otp-flow.js')).toMatch(/statusEl\.classList\.remove\('is-attention'\);\s*statusEl\.innerHTML = botPromptText/);
    });

    it('тексты подсказки есть на всех трёх языках', () => {
        for (const lang of ['ua', 'ru', 'en']) {
            expect(locales[lang].checkout.otp_status, lang).toBeTruthy();
            expect(locales[lang].checkout.otp_status_attention, lang).toBeTruthy();
            expect(locales[lang].checkout.otp_status, lang).not.toMatch(/!$/);
        }
    });
});

describe('Корзина на телефоне: подсказка «свайп влево — удалить»', () => {
    let ui;
    let store;
    beforeEach(async () => {
        vi.resetModules();
        store = new Map();
        globalThis.localStorage = {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => store.set(k, String(v)),
            removeItem: (k) => store.delete(k)
        };
        ui = await import('../js/cart/cart-ui.js');
    });
    afterEach(() => { vi.useRealTimers(); });

    it('после удаления свайпом подсказка больше не показывается', () => {
        globalThis.document = { querySelectorAll: () => [] };
        expect(ui.hasLearnedCartSwipe()).toBe(false);
        ui.markCartSwipeLearned();
        expect(ui.hasLearnedCartSwipe()).toBe(true);
    });

    it('первая строка «подглядывает» влево не больше двух раз и только там, где нет крестика', () => {
        vi.useFakeTimers();
        const animate = vi.fn(() => ({ cancel: vi.fn() }));
        const surface = { animate };
        const cross = { animate: vi.fn(() => ({ cancel: vi.fn() })) };
        const removeBtn = {};
        const row = { querySelector: (s) => (s === '.swipe-surface' ? surface : s === '.swipe-cross-wrap' ? cross : s === '.cart-item-remove' ? removeBtn : null) };
        globalThis.document = {
            documentElement: { classList: makeClassList() },
            querySelector: () => row,
            querySelectorAll: () => []
        };
        globalThis.window.matchMedia = () => ({ matches: false });
        globalThis.getComputedStyle = () => ({ display: 'none' });
        for (let i = 0; i < 4; i++) {
            ui.maybePeekCartSwipe();
            vi.advanceTimersByTime(700);
        }
        expect(animate).toHaveBeenCalledTimes(2);
        expect(store.get('nisha_cart_swipe_peeks')).toBe('2');
    });

    it('на ПК (крестик виден), при «меньше движения» и в режиме экономии — без анимации', () => {
        vi.useFakeTimers();
        const animate = vi.fn(() => ({ cancel: vi.fn() }));
        const row = { querySelector: (s) => (s === '.swipe-surface' ? { animate } : s === '.cart-item-remove' ? {} : null) };
        const root = { classList: makeClassList() };
        globalThis.document = { documentElement: root, querySelector: () => row, querySelectorAll: () => [] };
        globalThis.getComputedStyle = () => ({ display: 'flex' });
        globalThis.window.matchMedia = () => ({ matches: false });
        ui.maybePeekCartSwipe(); vi.advanceTimersByTime(700);
        globalThis.window.matchMedia = () => ({ matches: true });
        globalThis.getComputedStyle = () => ({ display: 'none' });
        ui.maybePeekCartSwipe(); vi.advanceTimersByTime(700);
        globalThis.window.matchMedia = () => ({ matches: false });
        root.classList.add('low-power-mode');
        ui.maybePeekCartSwipe(); vi.advanceTimersByTime(700);
        expect(animate).not.toHaveBeenCalled();
    });

    it('без текстовой подписи в списке — только анимация подглядывания строки', () => {
        const src = read('js/cart/cart-ui.js');
        expect(src).not.toMatch(/cart-swipe-hint|cart\.swipe_hint/);
        expect(read('css/05-cart-footer-reviews-ui.css')).not.toMatch(/cart-swipe-hint/);
        expect(read('css/06-mobile.css')).not.toMatch(/cart-swipe-hint/);
        for (const lang of ['ua', 'ru', 'en']) expect(locales[lang].cart.swipe_hint, lang).toBeUndefined();
        expect(src).toMatch(/renderCartItems\(\);\s*maybePeekCartSwipe\(\);/);
        expect(src).toMatch(/cancelCartSwipePeek\(\);\s*rowSurface\.style\.transition = 'none';/);
        expect(src).toMatch(/triggerHaptic\('heavy'\);\s*markCartSwipeLearned\(\);/);
    });
});
