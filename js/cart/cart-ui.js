// @ts-check
// ==========================================
// NISHA CART — UI, DROPDOWN, SCROLL ISOLATION & SWIPE-TO-DELETE
// ==========================================

import {
    cartState,
    escCartHtml,
    parseCartPrice,
    resetPromoState,
    renderPromoCodeNotice,
    clearDropdownInlineStyles,
    getActiveCart,
    getSupabaseClient
} from './cart-state.js';
import { hasAction, invokeAction, registerActions } from '../core/action-registry.js';
import { isSiteHackedMode, tSafe } from '../core/runtime-env.js';
import { pushBackLayer, removeBackLayerFromUI } from '../ui/back-gesture.js';

/**
 * Изоляция скролла списка корзины на ПК: скроллится только сам список корзины, а не весь сайт.
 */
export function initCartScrollIsolation() {
    if (typeof document === 'undefined') return;
    const dropdown = document.getElementById('cartDropdown');
    const list = document.getElementById('cartDropdownList');
    if (!dropdown && !list) return;

    [dropdown, list].forEach(el => {
        if (!el) return;
        if (typeof el.setAttribute === 'function') {
            el.setAttribute('data-lenis-prevent', 'true');
            el.setAttribute('data-no-pull', 'true');
        }
        if (el.classList && !el.classList.contains('lenis-prevent')) {
            el.classList.add('lenis-prevent', 'no-pull');
        }
    });

    if (list && !(/** @type {any} */ (list))._cartScrollIsoBound) {
        (/** @type {any} */ (list))._cartScrollIsoBound = true;
        list.addEventListener('wheel', (e) => {
            if (typeof window !== 'undefined' && window.innerWidth <= 900) return;
            const scrollTop = list.scrollTop;
            const scrollHeight = list.scrollHeight;
            const clientHeight = list.clientHeight;
            const deltaY = e.deltaY;

            if (scrollHeight > clientHeight) {
                const isAtTop = scrollTop <= 0 && deltaY < 0;
                const isAtBottom = (scrollTop + clientHeight >= scrollHeight - 1) && deltaY > 0;
                if (isAtTop || isAtBottom) {
                    e.preventDefault();
                }
            } else {
                e.preventDefault();
            }
            e.stopPropagation();
        }, { passive: false });
    }

    if (dropdown && !(/** @type {any} */ (dropdown))._cartScrollIsoBound) {
        (/** @type {any} */ (dropdown))._cartScrollIsoBound = true;
        dropdown.addEventListener('wheel', (e) => {
            if (typeof window !== 'undefined' && window.innerWidth <= 900) return;
            const target = /** @type {Element | null} */ (e.target);
            if (list && list.scrollHeight > list.clientHeight && !target?.closest('#cartDropdownList')) {
                list.scrollTop += e.deltaY;
                e.preventDefault();
                e.stopPropagation();
            } else if (!target?.closest('#cartDropdownList')) {
                e.preventDefault();
                e.stopPropagation();
            }
        }, { passive: false });
    }
}

let _lastRenderedCartSignature = '';
/** @type {AbortController | null} */
let _hoverSuppressCtrl = null;

/** @param {any[]} items */
function computeCartRenderSignature(items) {
    const lang = (typeof i18next !== 'undefined' && i18next.language) ? i18next.language : '';
    const curr = (typeof window !== 'undefined' && typeof window.getActiveCurrencyCode === 'function') ? window.getActiveCurrencyCode() : 'UAH';
    if (!Array.isArray(items) || items.length === 0) return `empty|${lang}|${curr}`;
    return `${lang}|${curr}|` + items.map(i => `${i?.id ?? ''}:${i?.price ?? ''}:${i?._isSold ? 1 : 0}`).join(',');
}

/**
 * Гарантия обновления содержимого корзины при наведении курсора на ПК.
 */
export function initCartHoverDesktop() {
    initCartScrollIsolation();
    if (typeof document === 'undefined') return;
    const infoWrapper = document.getElementById('cartInfoWrapper');
    if (!infoWrapper || (/** @type {any} */ (infoWrapper))._cartHoverBound) return;
    (/** @type {any} */ (infoWrapper))._cartHoverBound = true;

    infoWrapper.addEventListener('mouseenter', () => {
        if (typeof window !== 'undefined' && window.innerWidth > 900) {
            const dropdown = document.getElementById('cartDropdown');
            if (dropdown) clearDropdownInlineStyles(dropdown);
            const currentCart = getActiveCart();
            if (currentCart && currentCart.length > 0) {
                const list = document.getElementById('cartDropdownList');
                const sig = computeCartRenderSignature(currentCart);
                if (!list || list.children.length === 0 || sig !== _lastRenderedCartSignature) {
                    renderCartItems();
                }
            }
        }
    });
}

/**
 * Проверяет актуальный статус наличия товаров корзины в базе данных.
 * @returns {Promise<void>}
 */
export async function checkCartItemsAvailability() {
    try {
        const currentCart = getActiveCart();
        if (!currentCart || currentCart.length === 0) return;
        const itemIds = currentCart.map(i => i && (i.id || i)).filter(Boolean);
        const sb = getSupabaseClient();
        if (!sb || itemIds.length === 0) return;

        const { data: dbItems, error } = await sb.from('items').select('id, name, status, price, old_price').in('id', itemIds);
        if (dbItems && !error) {
            let hasChanges = false;
            let hasPriceChanges = false;
            /** @type {string[]} */
            const unavailableNames = [];
            currentCart.forEach(cartItem => {
                const cId = String(cartItem?.id || cartItem?.item_id || cartItem).trim();
                const dbItem = dbItems.find((/** @type {any} */ i) => String(i.id).trim() === cId);
                const isUnavailable = Boolean(dbItem && (dbItem.status === 'sold' || dbItem.status === 'reserved'));
                if (cartItem._isSold !== isUnavailable) {
                    cartItem._isSold = isUnavailable;
                    hasChanges = true;
                }
                if (dbItem && typeof dbItem.price === 'number' && dbItem.price > 0 && !cartItem._bargainApplied && !cartItem.bargainPrice && !cartItem._hackDiscountApplied && !isSiteHackedMode()) {
                    if (Number(cartItem.price) !== dbItem.price) {
                        cartItem.price = dbItem.price;
                        hasChanges = true;
                        hasPriceChanges = true;
                    }
                    if (dbItem.old_price !== undefined && cartItem.old_price !== dbItem.old_price) {
                        cartItem.old_price = dbItem.old_price;
                        hasChanges = true;
                    }
                }
                if (isUnavailable) {
                    unavailableNames.push(cartItem.name || 'Товар');
                }
            });

            if (hasPriceChanges && typeof window !== 'undefined' && window.storage && typeof window.storage.setJSON === 'function') {
                window.storage.setJSON('nisha_cart', currentCart);
            }
            if (hasPriceChanges) {
                updateCartUI();
            } else if (hasChanges) {
                renderCartItems();
            }

            if (unavailableNames.length > 0) {
                const soldMsg = tSafe('messages.item_sold', 'Товар уже куплен');
                const safeItemName = String(unavailableNames.at(0) || '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
                globalThis.showToast(`⚠️ ${soldMsg}: ${safeItemName}`, 'error');
            }
        }
    } catch (e) {
        console.warn('[CART] Ошибка проверки наличия:', e);
    }
}

/**
 * Отрисовывает список товаров в выпадающей панели корзины с поддержкой свайпа.
 */
export function renderCartItems() {
    const list = /** @type {any} */ (document.getElementById('cartDropdownList'));
    if (!list) return;
    if (typeof list.replaceChildren === 'function') list.replaceChildren();
    else list.innerHTML = '';

    const currentCart = getActiveCart();
    _lastRenderedCartSignature = computeCartRenderSignature(currentCart);
    if (currentCart.length === 0) {
        list.innerHTML = `
            <div class="cart-empty-state" style="text-align:center; padding: 40px 20px; border: 1px dashed #222; background: #000; margin: 15px 5px;">
                <div class="cart-empty-icon" style="font-size: 30px; margin-bottom: 15px;">🛒</div>
                <div style="color:var(--accent-red); font-family: var(--font-mono); font-weight:bold; margin-bottom: 10px;" data-i18n="cart.empty_title">${tSafe('cart.empty_title', 'КОРЗИНА ПУСТА')}</div>
                <div style="color:#888; font-size: 12px; line-height: 1.5;" data-i18n="cart.empty_desc">${tSafe('cart.empty_desc', 'Выберите понравившиеся вещи в каталоге')}</div>
            </div>`;
        return;
    }

    list.innerHTML = `
        <div class="cart-warning-bar" style="padding: 10px 14px; margin-bottom: 10px; border-bottom: 1px dashed #333; background: #000; text-align: center;">
            <div style="color: var(--accent-yellow); font-size: 11px; line-height: 1.45; font-family: var(--font-main);" data-i18n="cart.warning">
                ${tSafe('cart.warning', 'Пока заказ не оформлен, вещь может купить кто-то другой. После оформления держим её за вами до оплаты.')}
            </div>
        </div>
    `;

    currentCart.forEach((item, index) => {
        const rawImgUrl = String(globalThis.getOptimizedImg(item) || '').trim();
        const safeCssUrl = /^https?:\/\/|^\/(?!\/)/i.test(rawImgUrl)
            ? rawImgUrl.replaceAll("'", '%27').replaceAll('"', '%22').replaceAll('(', '%28').replaceAll(')', '%29')
            : '';
        const row = document.createElement('div');
        row.className = 'cart-item-row';
        const isSold = !!item._isSold;
        const soldLabel = tSafe('messages.item_sold', 'Товар уже куплен');
        const soldBadgeHtml = isSold
            ? `<div class="cart-sold-badge"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg><span>${escCartHtml(soldLabel)}</span></div>`
            : '';
        const rowStyle = isSold ? 'opacity: 0.8; border-left: 3px solid #ff4444;' : '';
        const sizePrefix = tSafe('grid.size_prefix', 'Размер: ');
        const priceLabel = typeof globalThis.formatPrice === 'function' ? globalThis.formatPrice(item.price) : `${item.price} ${globalThis.getCurrency()}`;

        row.innerHTML = `
            <div class="swipe-background">
                <div class="swipe-cross-wrap">
                    <svg class="swipe-cross-icon" viewBox="0 0 24 24" aria-hidden="true">
                        <line x1="6" y1="6" x2="18" y2="18"></line>
                        <line x1="18" y1="6" x2="6" y2="18"></line>
                    </svg>
                </div>
            </div>
            <div class="swipe-surface" 
                 data-index="${index}"
                 style="${rowStyle}">
                <div class="cart-item-img"${safeCssUrl ? ` style="background-image: url('${escCartHtml(safeCssUrl)}')"` : ''}></div>
                <div class="cart-item-info">
                    <div class="cart-item-name" title="${escCartHtml(item.name)}">${escCartHtml(item.name)}</div>
                    ${(() => {
                    const rawSize = String(item.size || '').trim();
                    const cleanSize = rawSize ? rawSize.toUpperCase() : '-';
                    return `<div class="cart-item-size"><span data-i18n="grid.size_prefix">${escCartHtml(sizePrefix)}</span><span class="size-val">${escCartHtml(cleanSize)}</span></div>`;
                })()}
                    ${soldBadgeHtml}
                </div>
                <div class="cart-item-price-wrapper">
                    <div class="cart-item-price">${escCartHtml(priceLabel)}</div>
                    <div class="cart-item-remove hide-on-mobile" data-action="remove-from-cart" data-index="${index}">×</div>
                </div>
            </div>
        `;
        list.appendChild(row);
    });
    if (!list._swipeDelegatedBound) {
        list._swipeDelegatedBound = true;
        list.addEventListener('touchstart', (/** @type {any} */ e) => invokeAction('handleSwipeStart', e), { passive: true });
        list.addEventListener('touchmove', (/** @type {any} */ e) => invokeAction('handleSwipeMove', e), { passive: true });
        list.addEventListener('touchend', (/** @type {any} */ e) => invokeAction('handleSwipeEnd', e), { passive: true });
    }
}

/**
 * Обновляет интерфейс плавающей панели корзины (бейдж, итог, промокод).
 */
export function updateCartUI() {
    const p = document.getElementById('cartPanel');
    const fab = /** @type {HTMLElement | null} */ (document.querySelector('.fab-propose'));
    if (!p) return;

    const currentCart = getActiveCart();
    const dropdown = document.getElementById('cartDropdown');
    if (currentCart.length === 0 && dropdown && dropdown.classList.contains('active')) {
        // Окно корзины открыто, а вещей не осталось — окно остаётся, внутри пустое состояние
        // (в зимней теме — снеговик). Счётчики обнуляем; панель спрячется в closeCartDropdown.
        p.classList.add('is-empty');
        const countEl = document.getElementById('cartCount');
        if (countEl) countEl.textContent = '0';
        if (hasAction('updateAppBadge')) invokeAction('updateAppBadge', 0);
        const totalEl = document.getElementById('cartTotal');
        if (totalEl) totalEl.textContent = (typeof globalThis.formatPrice === 'function') ? globalThis.formatPrice(0) : ('0 ' + globalThis.getCurrency());
        if (window.currentPromoDiscount || window.appliedPromoCode) resetPromoState();
        if (typeof window !== 'undefined' && window.analytics && typeof window.analytics.syncFreeShippingUI === 'function') {
            window.analytics.syncFreeShippingUI(0);
        }
        renderCartItems();
        return;
    }
    if (currentCart.length === 0) {
        p.classList.remove('show', 'dropdown-open');
        if (dropdown) {
            dropdown.classList.remove('active');
            clearDropdownInlineStyles(dropdown);
            if (hasAction('hidePopoverSafe')) invokeAction('hidePopoverSafe', dropdown);
            else if (typeof dropdown.hidePopover === 'function') { try { if (dropdown.matches && dropdown.matches(':popover-open')) dropdown.hidePopover(); } catch {} }
        }
        if (fab) {
            fab.classList.remove('cart-active');
            fab.classList.remove('hidden-scroll');
            fab.style.removeProperty('display');
            fab.style.removeProperty('opacity');
            fab.style.removeProperty('pointer-events');
        }
        if (window.currentPromoDiscount || window.appliedPromoCode) resetPromoState();
        if (typeof window !== 'undefined' && window.analytics && typeof window.analytics.syncFreeShippingUI === 'function') {
            window.analytics.syncFreeShippingUI(0);
        }
        return;
    }

    p.classList.add('show');
    p.classList.remove('is-empty');
    if (dropdown) {
        clearDropdownInlineStyles(dropdown);
    }
    initCartHoverDesktop();
    if (fab) fab.classList.add('cart-active');
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) themeMeta.setAttribute('content', '#000a1a');
    if (window.Telegram && window.Telegram.WebApp) {
        if (typeof window.Telegram.WebApp.setBackgroundColor === 'function') window.Telegram.WebApp.setBackgroundColor('#000a1a');
        if (typeof window.Telegram.WebApp.setBottomBarColor === 'function') window.Telegram.WebApp.setBottomBarColor('#000a1a');
    }

    const countEl = document.getElementById('cartCount');
    if (countEl) countEl.textContent = String(currentCart.length);
    if (hasAction('updateAppBadge')) invokeAction('updateAppBadge', currentCart.length);
    let total = currentCart.reduce((sum, item) => sum + parseCartPrice(item.price), 0);

    const promoDiscount = window.currentPromoDiscount || cartState.currentPromoDiscount || 0;
    const fixedAmt = Number(window.currentPromoFixed) || 0;
    const promoCode = window.appliedPromoCode || cartState.appliedPromoCode || '';
    const msg = document.getElementById('promoMessage');
    if ((promoDiscount > 0 || fixedAmt > 0) && promoCode) {
        const savedMoney = fixedAmt > 0
            ? Math.min(fixedAmt, Math.max(0, total - 1))
            : Math.floor(total * promoDiscount);
        total = total - savedMoney;

        if (msg) {
            const isFixed = fixedAmt > 0;
            const percentVal = Math.round(promoDiscount * 100);
            msg.innerHTML = renderPromoCodeNotice({
                promoCode,
                percent: percentVal,
                savedMoney,
                isFixed
            });
        }
    } else if (!promoCode && msg && !msg.querySelector('.promo-notice-error, .promo-notice-warning')) {
        if (typeof msg.replaceChildren === 'function') msg.replaceChildren();
        else msg.innerHTML = '';
    }

    const totalEl = document.getElementById('cartTotal');
    if (totalEl) totalEl.textContent = (typeof globalThis.formatPrice === 'function') ? globalThis.formatPrice(total) : (total + ' ' + globalThis.getCurrency());

    renderCartItems();
    if (typeof window !== 'undefined' && window.analytics && typeof window.analytics.syncFreeShippingUI === 'function') {
        window.analytics.syncFreeShippingUI(total);
    }
}

/**
 * Переключает состояние выпадающей шторки корзины.
 * @param {Event} [e]
 */
export function toggleCartDropdown(e) {
    if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
    const dropdown = document.getElementById('cartDropdown');
    if (dropdown) clearDropdownInlineStyles(dropdown);
    const panel = document.getElementById('cartPanel');
    const fab = /** @type {HTMLElement | null} */ (document.querySelector('.fab-propose'));
    if (dropdown) {
        dropdown.classList.toggle('active');
        const isActive = dropdown.classList.contains('active');
        if (isActive) dropdown.classList.remove('hover-suppressed');
        if (panel) {
            if (isActive) panel.classList.add('dropdown-open');
            else panel.classList.remove('dropdown-open');
        }
        if (isActive) {
            if (typeof globalThis.triggerModalTypewriter === 'function') globalThis.triggerModalTypewriter(dropdown);
            checkCartItemsAvailability();
            renderCartItems();
            maybePeekCartSwipe();
            pushBackLayer({
                key: 'cart:main',
                type: 'cart',
                id: 'main',
                onBackClose: () => closeCartDropdown(null, { fromBackGesture: true })
            });
        } else {
            removeBackLayerFromUI('cart:main');
        }
        if (fab) {
            if (isActive) {
                fab.style.setProperty('display', 'none', 'important');
                fab.style.setProperty('opacity', '0', 'important');
                fab.style.setProperty('pointer-events', 'none', 'important');
            } else {
                fab.style.removeProperty('display');
                fab.style.removeProperty('opacity');
                fab.style.removeProperty('pointer-events');
            }
        }
    }
}

/**
 * Закрывает выпадающую шторку корзины и восстанавливает FAB.
 * @param {Event | null} [e]
 * @param {{ fromBackGesture?: boolean }} [options={}]
 */
export function closeCartDropdown(e, options = {}) {
    if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
    if (!options || !options.fromBackGesture) {
        removeBackLayerFromUI('cart:main');
    }
    const dropdown = document.getElementById('cartDropdown');
    const panel = document.getElementById('cartPanel');
    const fab = /** @type {HTMLElement | null} */ (document.querySelector('.fab-propose'));
    if (dropdown) {
        dropdown.classList.remove('active');
        clearDropdownInlineStyles(dropdown);
        // ПК: курсор всё ещё над корзиной — не даём :hover снова показать окно, пока мышь не уйдёт
        const wrapper = document.getElementById('cartInfoWrapper');
        if (typeof window !== 'undefined' && window.innerWidth > 900 && wrapper && wrapper.matches && wrapper.matches(':hover')) {
            // Спрятанное окно перестаёт ловить мышь, поэтому mouseleave сработал бы сразу.
            // Снимаем подавление, только когда курсор вышел за прямоугольники окна и кнопки корзины.
            const zones = [dropdown.getBoundingClientRect(), wrapper.getBoundingClientRect()];
            dropdown.classList.add('hover-suppressed');
            // Повторное закрытие до ухода мыши не должно копить слушатели mousemove на document.
            if (_hoverSuppressCtrl) _hoverSuppressCtrl.abort();
            const ctrl = new AbortController();
            _hoverSuppressCtrl = ctrl;
            const onMove = (/** @type {MouseEvent} */ ev) => {
                const inside = zones.some((r) => ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom);
                if (inside) return;
                dropdown.classList.remove('hover-suppressed');
                ctrl.abort();
                if (_hoverSuppressCtrl === ctrl) _hoverSuppressCtrl = null;
            };
            document.addEventListener('mousemove', onMove, { passive: true, signal: ctrl.signal });
        }
    }
    if (panel) {
        panel.classList.remove('dropdown-open');
        // Окно закрыли, а корзина пуста — панель уезжает вниз, как обычно для пустой корзины
        if (getActiveCart().length === 0) panel.classList.remove('show', 'is-empty');
    }
    if (fab) {
        fab.style.removeProperty('display');
        fab.style.removeProperty('opacity');
        fab.style.removeProperty('pointer-events');
        const currentCart = getActiveCart();
        if (currentCart && currentCart.length > 0) {
            fab.classList.add('cart-active');
        } else {
            fab.classList.remove('cart-active');
        }
    }
}

const CART_SWIPE_LEARNED_KEY = 'nisha_cart_swipe_learned';
const CART_SWIPE_PEEKS_KEY = 'nisha_cart_swipe_peeks';
const CART_SWIPE_MAX_PEEKS = 2;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let _cartPeekTimer;
/** @type {Animation[]} */
let _cartPeekAnimations = [];

/** @param {string} key */
function readCartHintStore(key) {
    try { return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null; } catch { return null; }
}
/** @param {string} key @param {string} value */
function writeCartHintStore(key, value) {
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(key, value); } catch { /* приватный режим */ }
}

/** Человек уже удалял товар свайпом — подсказки больше не нужны. */
export function hasLearnedCartSwipe() {
    return readCartHintStore(CART_SWIPE_LEARNED_KEY) === '1';
}

export function markCartSwipeLearned() {
    writeCartHintStore(CART_SWIPE_LEARNED_KEY, '1');
    cancelCartSwipePeek();
}

export function cancelCartSwipePeek() {
    clearTimeout(_cartPeekTimer);
    _cartPeekTimer = undefined;
    _cartPeekAnimations.forEach((a) => { try { a.cancel(); } catch { /* уже снята */ } });
    _cartPeekAnimations = [];
}

/**
 * Первые два открытия корзины на телефоне: первая строка сама чуть отъезжает влево, показывая
 * красный крестик под ней, и возвращается — так видно, что товар убирается свайпом.
 * Без «меньше движения» / режима экономии, только там, где крестика удаления нет (телефон).
 */
export function maybePeekCartSwipe() {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    if (hasLearnedCartSwipe()) return;
    const peeks = Number(readCartHintStore(CART_SWIPE_PEEKS_KEY) || '0');
    if (!(peeks < CART_SWIPE_MAX_PEEKS)) return;
    const reduceMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const rootEl = document.documentElement;
    if (reduceMotion || (rootEl && rootEl.classList && rootEl.classList.contains('low-power-mode'))) return;

    cancelCartSwipePeek();
    _cartPeekTimer = setTimeout(() => {
        const row = typeof document.querySelector === 'function' ? document.querySelector('#cartDropdown.active .cart-item-row') : null;
        const surface = /** @type {HTMLElement | null} */ (row ? row.querySelector('.swipe-surface') : null);
        const cross = /** @type {HTMLElement | null} */ (row ? row.querySelector('.swipe-cross-wrap') : null);
        const removeBtn = row ? row.querySelector('.cart-item-remove') : null;
        if (!surface || typeof surface.animate !== 'function') return;
        // Есть видимый крестик (ПК) — подсказка не нужна
        if (removeBtn && getComputedStyle(removeBtn).display !== 'none') return;
        writeCartHintStore(CART_SWIPE_PEEKS_KEY, String(peeks + 1));
        const timing = { duration: 1100, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' };
        _cartPeekAnimations = [
            surface.animate([
                { transform: 'translateX(0)' },
                { transform: 'translateX(-64px)', offset: 0.35 },
                { transform: 'translateX(-64px)', offset: 0.6 },
                { transform: 'translateX(0)' }
            ], timing)
        ];
        if (cross && typeof cross.animate === 'function') {
            _cartPeekAnimations.push(cross.animate([
                { opacity: 0 },
                { opacity: 0.9, offset: 0.35 },
                { opacity: 0.9, offset: 0.6 },
                { opacity: 0 }
            ], timing));
        }
    }, 650);
}

/**
 * Определяет элемент поверхности свайпа для строки корзины.
 * @param {TouchEvent|Event} e
 * @returns {HTMLElement|null}
 */
export function resolveSwipeSurface(e) {
    if (!e) return null;
    const curTarget = /** @type {HTMLElement | null} */ (e.currentTarget);
    if (curTarget && curTarget.classList && curTarget.classList.contains('swipe-surface')) {
        return curTarget;
    }
    const target = /** @type {Element | null} */ (e.target);
    return (target && typeof target.closest === 'function') ? /** @type {HTMLElement | null} */ (target.closest('.swipe-surface')) : null;
}

if (typeof window !== 'undefined') {
    window.initCartScrollIsolation = initCartScrollIsolation;
    window.renderCartItems = renderCartItems;
    window.updateCartUI = updateCartUI;

    let cartSwipeStartX = 0;
    let cartSwipeCurrentX = 0;
    let cartSwipeArmed = false;

    window.handleSwipeStart = function(/** @type {any} */ e) {
        const rowSurface = resolveSwipeSurface(e);
        if (!rowSurface || !e.touches || !e.touches[0]) return;
        cartSwipeStartX = e.touches[0].clientX;
        cartSwipeCurrentX = cartSwipeStartX;
        cartSwipeArmed = false;
        cartState.cartSwipeStartX = cartSwipeStartX;
        cartState.cartSwipeCurrentX = cartSwipeCurrentX;
        cancelCartSwipePeek();
        rowSurface.style.transition = 'none';
    };

    window.handleSwipeMove = function(/** @type {any} */ e) {
        const rowSurface = resolveSwipeSurface(e);
        if (!rowSurface || !e.touches || !e.touches[0]) return;
        cartSwipeCurrentX = e.touches[0].clientX;
        cartState.cartSwipeCurrentX = cartSwipeCurrentX;
        const diff = cartSwipeStartX - cartSwipeCurrentX;

        if (diff > 0) {
            const moveX = diff > 200 ? 200 + (diff - 200) * 0.2 : diff;
            rowSurface.style.transform = `translateX(-${moveX}px)`;

            rowSurface.style.opacity = '1';

            const parentRow = rowSurface.closest('.cart-item-row');
            const swipeBg = parentRow ? parentRow.querySelector('.swipe-background') : null;
            const crossWrap = /** @type {HTMLElement | null} */ (parentRow ? parentRow.querySelector('.swipe-cross-wrap') : null);

            const bgOpacity = Math.min(1, moveX / 75);
            const isArmed = diff > 120;
            if (isArmed !== cartSwipeArmed) {
                cartSwipeArmed = isArmed;
                if (isArmed && typeof globalThis.triggerHaptic === 'function') globalThis.triggerHaptic('light');
            }
            if (swipeBg && swipeBg.classList) {
                swipeBg.classList.toggle('armed', isArmed);
            }
            if (crossWrap) {
                crossWrap.style.opacity = String(bgOpacity);
            }
        }
    };

    window.handleSwipeEnd = function(/** @type {any} */ e) {
        const rowSurface = resolveSwipeSurface(e);
        if (!rowSurface) return;
        const diff = cartSwipeStartX - cartSwipeCurrentX;
        const parentRow = rowSurface.closest('.cart-item-row');
        const itemIndex = Number.parseInt(rowSurface.getAttribute('data-index') || '', 10);

        rowSurface.style.transition = 'transform 0.3s ease-out, opacity 0.3s ease-out';

        if (diff > 120) {
            if (typeof globalThis.triggerHaptic === 'function') globalThis.triggerHaptic('heavy');
            markCartSwipeLearned();
            rowSurface.style.transform = 'translateX(-150%)';
            rowSurface.style.opacity = '0';

            setTimeout(() => {
                invokeAction('removeFromCart', itemIndex, null, parentRow);
            }, 200);
        } else {
            rowSurface.style.transform = 'translateX(0px)';
            rowSurface.style.opacity = '1';

            if (parentRow) {
                const swipeBg = parentRow.querySelector('.swipe-background');
                const crossWrap = /** @type {HTMLElement | null} */ (parentRow.querySelector('.swipe-cross-wrap'));
                if (swipeBg && swipeBg.classList) swipeBg.classList.remove('armed');
                if (crossWrap) crossWrap.style.opacity = '0';
            }
        }

        cartSwipeStartX = 0;
        cartSwipeCurrentX = 0;
        cartSwipeArmed = false;
        cartState.cartSwipeStartX = 0;
        cartState.cartSwipeCurrentX = 0;
    };

    window.openCart = function() {
        const dropdown = document.getElementById('cartDropdown');
        const panel = document.getElementById('cartPanel');
        const fab = /** @type {HTMLElement | null} */ (document.querySelector('.fab-propose'));
        if (dropdown) {
            clearDropdownInlineStyles(dropdown);
            dropdown.classList.remove('hover-suppressed');
            dropdown.classList.add('active');
            // .show нужен и для пустой корзины: без него окно скрыто правилом .cart-panel:not(.show) .cart-dropdown
            if (panel) panel.classList.add('show', 'dropdown-open');
            if (panel && getActiveCart().length === 0) panel.classList.add('is-empty');
            if (fab) {
                fab.style.setProperty('display', 'none', 'important');
                fab.style.setProperty('opacity', '0', 'important');
                fab.style.setProperty('pointer-events', 'none', 'important');
            }
            if (hasAction('pushBackLayer')) {
                invokeAction('pushBackLayer', {
                    key: 'cart:main',
                    close: () => closeCartDropdown()
                });
            }
            checkCartItemsAvailability();
            renderCartItems();
        }
    };

    registerActions({
        renderCartItems,
        updateCartUI,
        toggleCartDropdown,
        closeCartDropdown,
        handleSwipeStart: window.handleSwipeStart,
        handleSwipeMove: window.handleSwipeMove,
        handleSwipeEnd: window.handleSwipeEnd,
        openCart: window.openCart
    });
}
