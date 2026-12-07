// @ts-check
// ==========================================
// NISHA CART — MUTATIONS & SERVER SYNC
// ==========================================

import {
    cartState,
    clearDropdownInlineStyles,
    getActiveCart,
    setActiveCart,
    getCurrentUser,
    getSupabaseClient,
    withCartLock
} from './cart-state.js';
import { updateCartUI, closeCartDropdown, renderCartItems } from './cart-ui.js';
import { hasAction, invokeAction, registerActions } from '../core/action-registry.js';
import { getRuntimeCatalog, getRuntimeOpenedItem, getRuntimeFingerprint, getRuntimeStorage, isSiteHackedMode, tSafe } from '../core/runtime-env.js';
import { isBrowserOffline, isNetworkError, onBackOnline } from '../core/offline-sync.js';
import { getAcceptedBargain } from '../core/bargain-storage.js';

/** @param {any} item @returns {string} */
function getOptimizedImg(item) {
    const fn = /** @type {any} */ (globalThis).getOptimizedImg;
    return typeof fn === 'function' ? fn(item) : '';
}

// ==========================================
// ОФЛАЙН-КОРЗИНА
// Корзина всегда живёт локально (localStorage). Если сохранить её в профиль не удалось
// (нет сети), ставим флаг: тогда при следующем входе локальная корзина главнее серверной
// (удалённые без сети вещи не «воскресают»), а при появлении сети корзина досылается сама.
// ==========================================
export const CART_DIRTY_KEY = 'nisha_cart_dirty';

/** @returns {any} */
function getCartStorage() {
    return getRuntimeStorage();
}

/**
 * Есть ли локальные изменения корзины, которые ещё не дошли до профиля.
 * @returns {boolean}
 */
export function isCartSyncPending() {
    const store = getCartStorage();
    return Boolean(store && typeof store.getJSON === 'function' && store.getJSON(CART_DIRTY_KEY, false));
}

/**
 * @param {boolean} pending
 */
function setCartSyncPending(pending) {
    const store = getCartStorage();
    if (store && typeof store.setJSON === 'function') store.setJSON(CART_DIRTY_KEY, pending);
}

/**
 * Синхронизирует корзину с сервером и сервисом брошенных корзин (Abandoned Cart Recovery).
 * @returns {Promise<void>}
 */
export async function syncCartToServer() {
    const user = getCurrentUser();
    const sb = getSupabaseClient();
    const activeCart = getActiveCart();

    if (user && sb && isBrowserOffline()) {
        setCartSyncPending(true);
        return;
    }

    if (user && sb) {
        Promise.resolve(sb.from('profiles').update({ cart: activeCart }).eq('id', user.id)).then(
            (/** @type {any} */ res) => {
                if (res && res.error) {
                    if (isNetworkError(res.error)) setCartSyncPending(true);
                } else {
                    setCartSyncPending(false);
                }
            },
            (/** @type {any} */ err) => { if (isNetworkError(err)) setCartSyncPending(true); }
        ).catch(() => {});
    }

    if (typeof window !== 'undefined' && window.apiClient && typeof window.apiClient.post === 'function') {
        const fp = (getRuntimeFingerprint() || (window.store && window.store.get ? window.store.get('clientFingerprint') : null));

        window.apiClient.post('/api/cart/sync', {
            cart: activeCart,
            userId: user ? user.id : null,
            deviceId: fp || null
        }, { timeout: 6000, dedupe: true }).catch(() => {});
    }
}

/**
 * Добавляет товар в корзину по ID (с поддержкой согласованной ставки торга и скидки hacked).
 * @param {string|number} itemId
 * @param {number|string|null} [customPriceOrSize=null]
 * @param {{ price?: number|string, customPrice?: number|string }} [options={}]
 * @returns {Promise<boolean>}
 */
export async function addToCartById(itemId, customPriceOrSize = null, options = {}) {
    return await withCartLock(async () => {
        let customPrice = null;
        if (typeof customPriceOrSize === 'number') {
            customPrice = customPriceOrSize;
        } else if (typeof customPriceOrSize === 'string' && !Number.isNaN(Number(customPriceOrSize)) && customPriceOrSize.trim() !== '') {
            customPrice = Number(customPriceOrSize);
        } else if (options && (options.price || options.customPrice)) {
            customPrice = Number(options.price || options.customPrice);
        }

        if (customPrice === null) {
            /** @type {any} */
            const parsedBargain = getAcceptedBargain(itemId);
            if (parsedBargain && parsedBargain.acceptedPrice) {
                customPrice = Number(parsedBargain.acceptedPrice);
            }
        }

        const catalog = getRuntimeCatalog();
        const item = catalog.find(i => String(i.id) === String(itemId));
        if (!item) return false;
        if (item.status === 'sold') {
            if (typeof globalThis.showToast === 'function') globalThis.showToast(tSafe('messages.item_sold', 'Эта вещь уже продана!'), 'error');
            return false;
        }

        const currentCart = getActiveCart();
        const existingIndex = currentCart.findIndex(i => String(i.id) === String(item.id));
        if (existingIndex !== -1) {
            if (customPrice !== null && !Number.isNaN(customPrice) && customPrice > 0 && (customPriceOrSize !== null || Number(currentCart[existingIndex].price) !== Math.round(Number(customPrice)))) {
                currentCart[existingIndex].price = Math.round(Number(customPrice));
                currentCart[existingIndex].bargainPrice = Math.round(Number(customPrice));
                setActiveCart(currentCart);
                updateCartUI();
                syncCartToServer();
                const updateMsg = tSafe('product.offer_cart_updated', 'Цену в корзине обновлено по согласованной ставке!');
                if (typeof globalThis.showToast === 'function') globalThis.showToast(updateMsg, 'success');
                return true;
            }
            if (typeof globalThis.showToast === 'function') globalThis.showToast(tSafe('messages.cart_exist', 'Уже в корзине!'), 'error');
            return false;
        }

        const cartItem = (typeof globalThis.deepClone === 'function')
            ? globalThis.deepClone(item)
            : ((typeof structuredClone === 'function') ? structuredClone(item) : { ...item });

        if (customPrice !== null && !Number.isNaN(customPrice) && customPrice > 0) {
            cartItem.price = Math.round(Number(customPrice));
            cartItem.bargainPrice = Math.round(Number(customPrice));
        } else {
            const hacked = isSiteHackedMode();
            if (hacked) {
                cartItem.price = Math.floor(cartItem.price * 0.9);
                /** @type {any} */ (cartItem)._hackDiscountApplied = true;
            }
        }
        currentCart.push(cartItem);
        setActiveCart(currentCart);

        if (typeof window !== 'undefined' && window.analytics && typeof window.analytics.trackAddToCart === 'function') {
            window.analytics.trackAddToCart(cartItem);
        } else if (typeof window !== 'undefined' && window.ttq) {
            window.ttq.track('AddToCart', {
                contents: [{ content_id: cartItem.id, content_name: cartItem.name }],
                value: cartItem.price,
                currency: 'UAH'
            });
        }

        updateCartUI();
        if (hasAction('showCartToast')) {
            invokeAction('showCartToast', item, true, getOptimizedImg(item));
        } else if (typeof globalThis.showToast === 'function') {
            globalThis.showToast(tSafe('messages.cart_add', 'Добавлено в корзину!'), 'success', getOptimizedImg(item));
        }
        await syncCartToServer();
        return true;
    });
}

/**
 * Добавляет товар в корзину с анимацией полёта миниатюры в корзину.
 * @param {string|number} itemId
 * @param {HTMLElement} btnElement
 * @param {Event} [event]
 */
export function addToCartWithAnimation(itemId, btnElement, event) {
    if (event) event.stopPropagation();

    const now = Date.now();
    if (now - cartState.lastCartActionTime < 350) return;
    cartState.lastCartActionTime = now;

    const catalog = getRuntimeCatalog();
    const item = catalog.find(i => String(i.id) === String(itemId));
    if (!item) return;
    if (item.status === 'sold') {
        if (typeof globalThis.showToast === 'function') globalThis.showToast(tSafe('messages.item_sold', 'Эта вещь уже продана!'), 'error');
        return;
    }

    const alreadyInCart = getActiveCart().some(i => String(i.id) === String(item.id));
    addToCartById(itemId);
    if (alreadyInCart) return;

    const g = /** @type {any} */ (globalThis);
    if (typeof g.triggerHaptic === 'function') g.triggerHaptic('success');
    if (hasAction('warmupBackendServer')) invokeAction('warmupBackendServer');

    const cartIcon = document.getElementById('cartInfoWrapper');
    if (!cartIcon || !btnElement) return;

    const btnRect = btnElement.getBoundingClientRect();
    const flyingImg = document.createElement('div');
    flyingImg.className = 'flying-item';

    if (item.images && item.images.length > 0) {
        const rawImg = getOptimizedImg(item);
        const validatedUrl = hasAction('sanitizeHtmlMediaUrl')
            ? invokeAction('sanitizeHtmlMediaUrl', rawImg)
            : (/^https?:\/\/|^\//i.test(String(rawImg || '').trim()) ? String(rawImg).trim() : '');
        const safeCssomUrl = validatedUrl ? String(validatedUrl).replace(/['"\\()\r\n]/g, '') : '';
        if (safeCssomUrl) {
            flyingImg.style.backgroundImage = `url('${safeCssomUrl}')`;
        } else {
            flyingImg.style.backgroundColor = '#111';
        }
    } else {
        flyingImg.style.backgroundColor = '#111';
    }

    flyingImg.style.left = `${btnRect.left + (btnRect.width / 2) - 30}px`;
    flyingImg.style.top = `${btnRect.top - 30}px`;

    document.body.appendChild(flyingImg);

    requestAnimationFrame(() => {
        requestAnimationFrame(() => {
            flyingImg.style.left = '20px';
            flyingImg.style.top = `${window.innerHeight - 60}px`;
            // Зимняя тема: летит подарок с пиксельным бантом — без вращения, чтобы пиксели оставались ровными
            const isWinter = document.documentElement.getAttribute('data-theme') === 'winter';
            flyingImg.style.transform = isWinter ? 'scale(0.2)' : 'scale(0.1) rotate(360deg)';
            flyingImg.style.opacity = '0.3';
        });
    });

    setTimeout(() => flyingImg.remove(), 850);
}

/**
 * Добавляет открытый в модалке товар в корзину.
 * @returns {Promise<void>}
 */
export async function addToCartFromModal() {
    return await withCartLock(async () => {
        const g = /** @type {any} */ (globalThis);
        const now = Date.now();
        if (now - cartState.lastCartActionTime < 350) return;
        cartState.lastCartActionTime = now;

        const activeItem = getRuntimeOpenedItem();
        if (!activeItem) return;
        if (activeItem.status === 'sold') {
            if (typeof globalThis.showToast === 'function') globalThis.showToast(tSafe('messages.item_sold', 'Эта вещь уже продана!'), 'error');
            return;
        }

        const currentCart = getActiveCart();
        const existingIndex = currentCart.findIndex(i => String(i.id) === String(activeItem.id));

        const parsedBargain = /** @type {any} */ (getAcceptedBargain(activeItem.id));

        if (existingIndex !== -1) {
            if (parsedBargain && parsedBargain.acceptedPrice && currentCart[existingIndex].price !== Number(parsedBargain.acceptedPrice)) {
                currentCart[existingIndex].price = Number(parsedBargain.acceptedPrice);
                currentCart[existingIndex].bargainPrice = Number(parsedBargain.acceptedPrice);
                setActiveCart(currentCart);
                updateCartUI();
                if (typeof g.closeModal === 'function') g.closeModal('productModal');
                const updateMsg = tSafe('product.offer_cart_updated', 'Цену в корзине обновлено по согласованной ставке!');
                if (typeof globalThis.showToast === 'function') globalThis.showToast(updateMsg, 'success');
                syncCartToServer();
                return;
            }
            if (typeof globalThis.showToast === 'function') globalThis.showToast(tSafe('messages.cart_exist', 'Уже в корзине!'), 'error');
            return;
        }

        const cartItem = (typeof globalThis.deepClone === 'function')
            ? globalThis.deepClone(activeItem)
            : ((typeof structuredClone === 'function') ? structuredClone(activeItem) : { ...activeItem });
        const hacked = isSiteHackedMode();
        if (hacked) {
            cartItem.price = Math.floor(cartItem.price * 0.9);
            /** @type {any} */ (cartItem)._hackDiscountApplied = true;
        }
        if (parsedBargain && parsedBargain.acceptedPrice) {
            cartItem.price = Number(parsedBargain.acceptedPrice);
            cartItem.bargainPrice = Number(parsedBargain.acceptedPrice);
        }
        currentCart.push(cartItem);
        setActiveCart(currentCart);
        updateCartUI();
        if (typeof window !== 'undefined') {
            if (window.analytics && typeof window.analytics.trackAddToCart === 'function') {
                window.analytics.trackAddToCart(cartItem);
            } else if (window.ttq) {
                window.ttq.track('AddToCart', {
                    content_id: cartItem.id,
                    content_name: cartItem.name,
                    value: cartItem.price,
                    currency: 'UAH'
                });
            }
        }
        if (typeof g.closeModal === 'function') g.closeModal('productModal');
        if (hasAction('showCartToast')) {
            invokeAction('showCartToast', cartItem, true, getOptimizedImg(cartItem));
        } else if (typeof globalThis.showToast === 'function') {
            globalThis.showToast(tSafe('messages.cart_add', 'Добавлено в корзину!'), 'success');
        }
        if (hasAction('warmupBackendServer')) invokeAction('warmupBackendServer');
        await syncCartToServer();
    });
}

/**
 * Удаляет товар из корзины (защищено от двойного клика/свайпа по ID и блокировкой Web Locks).
 * @param {number} index
 * @param {Event} [event]
 * @param {HTMLElement} [rowElement]
 * @returns {Promise<void>}
 */
export async function removeFromCart(index, event, rowElement) {
    if (event) event.stopPropagation();

    const startCart = getActiveCart();
    const removedItem = startCart[index];
    if (!removedItem) return;

    const removedId = removedItem.id;
    const removingCartIds = cartState.removingCartIds;
    if (removingCartIds.has(removedId)) return;
    removingCartIds.add(removedId);

    const imgUrl = getOptimizedImg(removedItem);

    const executeRemoval = async () => {
        try {
            const liveCart = getActiveCart();
            const liveIndex = liveCart.findIndex(i => i && i.id === removedId);
            if (liveIndex === -1) return;

            liveCart.splice(liveIndex, 1);
            setActiveCart(liveCart);
            const openDropdown = document.getElementById('cartDropdown');
            if (liveCart.length === 0 && openDropdown && openDropdown.classList.contains('active')) {
                // Окно корзины открыто — не захлопываем его: покажем пустое состояние
                // (в зимней теме — снеговик с санками). Панель спрячется при закрытии окна.
                renderCartItems();
            } else if (liveCart.length === 0) {
                const dropdown = openDropdown;
                const panel = document.getElementById('cartPanel');
                if (dropdown) {
                    dropdown.classList.remove('active');
                    clearDropdownInlineStyles(dropdown);
                }
                if (panel) {
                    panel.classList.remove('show', 'dropdown-open');
                }
                closeCartDropdown();
            }
            updateCartUI();
            if (hasAction('showCartToast')) {
                invokeAction('showCartToast', removedItem, false, imgUrl);
            } else if (typeof globalThis.showToast === 'function') {
                globalThis.showToast(`${tSafe('messages.cart_delete', 'Удалено: ')}${removedItem.name}`, 'error', imgUrl);
            }
            await syncCartToServer();
        } finally {
            removingCartIds.delete(removedId);
        }
    };

    const lockedRemoval = () => withCartLock(executeRemoval);
    if (rowElement) {
        rowElement.classList.add('removing');
        setTimeout(lockedRemoval, 300);
    } else {
        await lockedRemoval();
    }
}

// Сеть вернулась — досылаем корзину, изменённую без сети
onBackOnline(() => {
    if (isCartSyncPending() && getCurrentUser()) syncCartToServer();
});

registerActions({
    isCartSyncPending,
    syncCartToServer,
    addToCartById,
    addToCartWithAnimation,
    addToCartFromModal,
    removeFromCart
});

if (typeof window !== 'undefined') {
    window.syncCartToServer = syncCartToServer;
    window.addToCartById = addToCartById;
    window.addToCartWithAnimation = addToCartWithAnimation;
    window.removeFromCart = removeFromCart;
}
