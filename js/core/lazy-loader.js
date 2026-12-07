// @ts-check
/// <reference types="vite/client" />
// ==========================================
// NISHA LAZY MODULE LOADER (Code Splitting Bridge)
// Registers lazy chunk loaders directly into ActionRegistry (+ compat global bridge)
// ==========================================

import { trackBusy } from './busy-cursor.js';
import { invokeAction, registerAction, resolveAction } from './action-registry.js';
import { getRuntimeStorage, tSafe } from './runtime-env.js';

const CHUNK_RELOAD_STORAGE_KEY = 'nisha_chunk_reload_at';
const CHUNK_RELOAD_COOLDOWN_MS = 30_000;
let _preloadRecoveryBound = false;

/**
 * Detects dynamic import / stale deploy chunk errors across Chromium, Safari and Firefox.
 * @param {unknown} err
 * @returns {boolean}
 */
export function isStaleChunkError(err) {
    const msg = String(err instanceof Error ? err.message : (err || ''));
    const name = err && typeof err === 'object' && 'name' in err ? String(/** @type {any} */ (err).name || '') : '';
    return (
        name === 'ChunkLoadError' ||
        /Failed to fetch dynamically imported module/i.test(msg) ||
        /Importing a module script failed/i.test(msg) ||
        /error loading dynamically imported module/i.test(msg) ||
        /Loading chunk [\w-]+ failed/i.test(msg) ||
        /Unable to preload CSS/i.test(msg) ||
        /Vite preload error/i.test(msg)
    );
}

/**
 * Gracefully recovers from stale-deploy lazy chunk errors without infinite reload loops.
 * When offline, shows an informative toast instead of reloading into a browser offline page.
 * @param {unknown} err
 * @param {{ reloadFn?: (url: string) => void, now?: number }} [opts]
 * @returns {'offline' | 'reloaded' | 'cooldown' | 'ignored'}
 */
export function tryRecoverFromChunkError(err, opts = {}) {
    if (!isStaleChunkError(err)) return 'ignored';

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        const offlineMsg = tSafe('errors.offline', 'Нет подключения к интернету. Проверьте сеть и попробуйте снова.');
        invokeAction('showToast', offlineMsg, 'error');
        return 'offline';
    }

    const now = typeof opts.now === 'number' ? opts.now : Date.now();
    try {
        if (typeof sessionStorage !== 'undefined') {
            const lastAt = Number.parseInt(sessionStorage.getItem(CHUNK_RELOAD_STORAGE_KEY) || '0', 10);
            if (Number.isFinite(lastAt) && lastAt > 0 && (now - lastAt) < CHUNK_RELOAD_COOLDOWN_MS) {
                const retryMsg = tSafe('errors.chunk_reload_hint', 'Сайт обновился. Обновите страницу и попробуйте снова.');
                invokeAction('showToast', retryMsg, 'warning');
                return 'cooldown';
            }
            sessionStorage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(now));
        }
    } catch {}

    if (typeof window !== 'undefined' && window.location && window.location.href) {
        try {
            const freshUrl = new URL(window.location.href);
            freshUrl.searchParams.set('_sw_upd', String(now));
            if (typeof opts.reloadFn === 'function') {
                opts.reloadFn(freshUrl.toString());
            } else {
                window.location.replace(freshUrl.toString());
            }
            return 'reloaded';
        } catch {}
    }
    return 'ignored';
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function' && !_preloadRecoveryBound) {
    _preloadRecoveryBound = true;
    window.addEventListener('vite:preloadError', (evt) => {
        if (evt && typeof evt.preventDefault === 'function') {
            evt.preventDefault();
        }
        const payload = /** @type {any} */ (evt)?.payload;
        tryRecoverFromChunkError(payload || new Error('Vite preload error'));
    });
}

/**
 * @param {() => Promise<any>} loaderFn
 * @param {Array<string | string[]>} methodEntries
 */
function registerLazyModuleBridge(loaderFn, methodEntries) {
    /** @type {Promise<any> | null} */
    let modulePromise = null;
    const ensureLoaded = () => {
        if (!modulePromise) {
            modulePromise = loaderFn()
                .catch(async (/** @type {any} */ firstErr) => {
                    // Single fast silent retry on transient mobile/4G blip before escalating
                    if (isStaleChunkError(firstErr) && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
                        await new Promise((r) => setTimeout(r, 220));
                        return loaderFn();
                    }
                    throw firstErr;
                })
                .catch((/** @type {any} */ err) => {
                    modulePromise = null;
                    console.error('[LazyModule] Load error:', err);
                    tryRecoverFromChunkError(err);
                    throw err;
                });
        }
        return modulePromise;
    };

    const win = /** @type {any} */ (typeof window !== 'undefined' ? window : null);
    const g = /** @type {any} */ (typeof globalThis !== 'undefined' ? globalThis : null);

    methodEntries.forEach((entry) => {
        const [fnName, ...actionAliases] = Array.isArray(entry) ? entry : [entry];
        /**
         * @this {any}
         * @param {...any} args
         */
        const proxyStub = async function (...args) {
            const loadedMod = await trackBusy(ensureLoaded());
            if (loadedMod && typeof loadedMod[fnName] === 'function') {
                return Reflect.apply(loadedMod[fnName], this, args);
            }
            const resolved = win ? win[fnName] : (g ? g[fnName] : undefined);
            if (typeof resolved === 'function' && resolved !== proxyStub) {
                return Reflect.apply(resolved, this, args);
            }
            const actionFn = resolveAction(fnName);
            if (typeof actionFn === 'function' && actionFn !== proxyStub) {
                return invokeAction(fnName, ...args);
            }
            console.warn(`[LazyModule] Action "${fnName}" is not exported after chunk load.`);
            return undefined;
        };
        proxyStub._isNishaLazyStub = true;

        registerAction(fnName, proxyStub, { compatName: fnName, isLazyStub: true });
        actionAliases.forEach(alias => {
            registerAction(alias, proxyStub, { compatName: fnName, isLazyStub: true });
        });

        if (win && typeof win[fnName] !== 'function') {
            win[fnName] = proxyStub;
        }
        if (g && typeof g[fnName] !== 'function') {
            g[fnName] = proxyStub;
        }
    });

    return ensureLoaded;
}

const loadDropModule = registerLazyModuleBridge(
    () => Promise.all([
        import('../drop/drop.js'),
        typeof document !== 'undefined' ? import('../../css/lazy-drop-modal.css').catch(() => {}) : Promise.resolve()
    ]).then(([mod]) => mod),
    [
        ['openProposeModal', 'open-propose-modal'],
        'compressImage',
        'resetProposalForm',
        'handleNewProposalFiles',
        'renderProposalPreviews',
        ['submitProposal', 'submit-proposal'],
        ['openPropBargainInput', 'toggle-prop-bargain'],
        ['confirmPropBargainInput', 'confirm-prop-bargain'],
        ['hidePropBargainInput', 'cancel-prop-bargain'],
        'resetPropBargainState',
        'updateCharCount'
    ]
);

const loadReviewsModule = registerLazyModuleBridge(
    () => Promise.all([
        import('../reviews/reviews.js'),
        typeof document !== 'undefined' ? import('../../css/lazy-reviews-modal.css').catch(() => {}) : Promise.resolve()
    ]).then(([mod]) => mod),
    [
        ['openReviewsModal', 'open-reviews'],
        ['openReviewImage', 'open-review-image'],
        ['scrollReviews', 'scroll-reviews'],
        'equalizeReviewCardHeights',
        ['promptOrderReview', 'prompt-order-review'],
        ['submitAutoReview', 'submit-auto-review'],
        ['skipAutoReview', 'skip-auto-review'],
        'writeReviewOnSite',
        ['submitManualReview', 'submit-manual-review'],
        'initReviewsRealtime'
    ]
);

const loadChatModule = registerLazyModuleBridge(
    () => import('../chat/chat.js'),
    [
        ['openSupportModalWindow', 'open-support-modal'],
        ['submitSupportTicket', 'submit-support-ticket'],
        'initSupportRepliesSystem',
        'checkUnreadSupportReplies'
    ]
);

const loadOrdersModule = registerLazyModuleBridge(
    () => Promise.all([
        import('../orders/orders.js'),
        typeof document !== 'undefined' ? import('../../css/lazy-orders-modal.css').catch(() => {}) : Promise.resolve()
    ]).then(([mod]) => mod),
    [
        ['openOrdersModal', 'open-orders'],
        ['fetchMyOrders', 'fetch-my-orders'],
        ['switchOrderTab', 'switch-order-tab'],
        ['copyTTN', 'copy-ttn'],
        ['refreshOrderTracking', 'refresh-ttn-track']
    ]
);

const loadProductCheckoutCss = () => (
    typeof document !== 'undefined'
        ? import('../../css/lazy-product-checkout-modal.css').catch(() => {})
        : Promise.resolve()
);

const loadProductModule = registerLazyModuleBridge(
    () => Promise.all([
        import('../product/product.js'),
        loadProductCheckoutCss()
    ]).then(([mod]) => mod),
    [
        ['openProductModal', 'open-product'],
        'openProductModalById',
        'prewarmProductModal',
        'cancelPrewarmProductModal',
        'prewarmProductDetails',
        'renderHistory',
        ['toggleHistory', 'toggle-history'],
        ['removeHistoryItem', 'remove-history-item'],
        ['clearHistory', 'clear-history'],
        ['changeSlide', 'change-slide'],
        ['setSlide', 'set-slide'],
        'preloadSlide',
        ['toggleFavFromModal', 'toggle-fav-from-modal'],
        ['shareItem', 'share-item'],
        ['toggleQuestionForm', 'toggle-question-form'],
        ['submitQuestion', 'submit-question'],
        'loadItemQuestions',
        ['toggleAccordion', 'toggle-accordion'],
        ['showInlineOfferPriceInput', 'offer-price'],
        ['hideInlineOfferPriceInput', 'cancel-offer-price'],
        ['submitInlineBargainOffer', 'submit-inline-bargain'],
        ['submitBargainOffer', 'submit-bargain-offer'],
        'openOfferPriceModal',
        'openBargainModal',
        'syncUserBargains',
        'renderSimilarItems',
        'preloadSimilarItemsImages'
    ]
);

const loadCheckoutModule = registerLazyModuleBridge(
    () => Promise.all([
        import('../cart/checkout-bundle.js'),
        loadProductCheckoutCss()
    ]).then(([mod]) => mod),
    [
        ['openCheckoutModal', 'open-checkout'],
        ['submitOrder', 'submit-order'],
        ['applyPromoCode', 'apply-promo-code'],
        ['togglePaymentDropdown', 'toggle-payment-dropdown'],
        ['selectPaymentMethod', 'select-payment-method'],
        'searchCities',
        'debouncedNPCitySearch',
        'selectCity',
        'searchBranches',
        'loadNPBranches',
        'filterNPBranches',
        'selectBranch',
        'detectUserCityAuto',
        'updateCheckoutTotal',
        'npStorageGet',
        'npStorageSet',
        'npStorageRemove'
    ]
);

const loadProfileModalModule = registerLazyModuleBridge(
    () => Promise.all([
        typeof document !== 'undefined' ? import(/** @type {string} */ ('../../css/lazy-profile-modal.css')).catch(() => {}) : Promise.resolve(),
        import('../profile/profile-modal-bundle.js')
    ]).then(([, mod]) => mod),
    [
        'renderProfilePhone',
        'renderProfileTg',
        ['removeProfilePhone', 'remove-profile-phone'],
        ['removeProfileTg', 'remove-profile-tg'],
        ['showPhoneInput', 'show-phone-input'],
        ['showTgInput', 'show-tg-input'],
        ['hidePhoneInput', 'hide-phone-input'],
        ['hideTgInput', 'hide-tg-input'],
        ['savePhoneFromInput', 'save-phone-input'],
        ['saveTgFromInput', 'save-tg-input'],
        'checkPendingPhoneVerification',
        'checkPendingTgVerification',
        'initProfileDeliveryEvents',
        'setProfileDeliveryLockState',
        'renderProfileDelivery',
        ['toggleProfileDeliveryAccordion', 'toggle-profile-delivery'],
        ['saveProfileDeliveryFromForm', 'save-profile-delivery'],
        'saveDeliveryToProfile',
        'syncProfileCombinedAddress',
        'searchProfileNPCity',
        'loadProfileBranches'
    ]
);

// ==========================================
// КОРЗИНА И ПРОФИЛЬ ВНЕ КРИТИЧЕСКОГО ПУТИ
// Сразу грузятся только маленькие cart-state.js и profile-state.js (синхронное состояние).
// UI шторки корзины и операции add/remove (app-cart), а также сессия, вход и избранное (app-profile)
// подтягиваются по первому действию, при наведении/касании или в простое браузера.
// ==========================================

const loadCartModule = registerLazyModuleBridge(
    () => import('../cart/cart-core.js'),
    [
        'toggleCartDropdown',
        'openCart',
        'addToCartById',
        'addToCartWithAnimation',
        'addToCartFromModal',
        'removeFromCart',
        'syncCartToServer'
    ]
);

let _cartModuleReady = false;
/** @returns {Promise<any>} */
function ensureCartModule() {
    return loadCartModule().then((mod) => {
        _cartModuleReady = true;
        return mod;
    });
}

/** @returns {any[]} */
function getStartupCartLite() {
    const win = /** @type {any} */ (typeof window !== 'undefined' ? window : null);
    if (!win) return [];
    if (win.store && typeof win.store.get === 'function') {
        const fromStore = win.store.get('cart');
        if (Array.isArray(fromStore)) return fromStore;
    }
    return Array.isArray(win.cart) ? win.cart : [];
}

/**
 * Пока корзина пуста и её модуль не загружен, перерисовывать нечего: шторка скрыта.
 * Так обновление языка или бейджа на старте не качает app-cart.
 * @param {string} fnName
 */
function registerCartRenderStub(fnName) {
    /**
     * @this {any}
     * @param {...any} args
     */
    const stub = async function (...args) {
        if (!_cartModuleReady && getStartupCartLite().length === 0) {
            if (fnName === 'updateCartUI') {
                const analyticsApi = typeof window !== 'undefined' ? /** @type {any} */ (window).analytics : null;
                if (analyticsApi && typeof analyticsApi.syncFreeShippingUI === 'function') {
                    analyticsApi.syncFreeShippingUI(0);
                }
            }
            return undefined;
        }
        const mod = await trackBusy(ensureCartModule());
        const realFn = mod && typeof mod[fnName] === 'function' ? mod[fnName] : resolveAction(fnName);
        if (typeof realFn === 'function' && realFn !== stub) {
            return Reflect.apply(realFn, this, args);
        }
        return undefined;
    };
    stub._isNishaLazyStub = true;
    registerAction(fnName, stub, { compatName: fnName, isLazyStub: true });
    if (typeof window !== 'undefined' && typeof window[fnName] !== 'function') {
        window[fnName] = stub;
    }
}

['updateCartUI', 'renderCartItems', 'closeCartDropdown', 'checkCartItemsAvailability'].forEach(registerCartRenderStub);

// Синхронная проверка «корзину меняли без сети» (нужна профилю до загрузки app-cart).
// Тот же ключ, что CART_DIRTY_KEY в cart-operations.js; настоящая функция заменит эту после загрузки.
const isCartSyncPendingLite = () => {
    const storage = getRuntimeStorage();
    return Boolean(storage && typeof storage.getJSON === 'function' && storage.getJSON('nisha_cart_dirty', false));
};
registerAction('isCartSyncPending', isCartSyncPendingLite, { compatName: 'isCartSyncPending', isLazyStub: true });

const loadProfileCoreModule = registerLazyModuleBridge(
    () => import('../profile/profile-core.js'),
    [
        'checkSession',
        'initAuthListener',
        ['openProfileModal', 'open-profile'],
        'toggleRegMode',
        ['handleAuth', 'handle-auth'],
        'handleForgotPassword',
        'logout',
        ['loginWithGoogle', 'login-with-google'],
        'togglePasswordVisibility',
        'showPasswordRecoveryModal',
        ['toggleFav', 'toggle-fav'],
        ['filterFavorites', 'filter-favorites'],
        'loadFavorites',
        'updateFavBadge',
        'flushPendingFavorites'
    ]
);

function isSoundEnabledLite() {
    try {
        if (typeof localStorage !== 'undefined') {
            return localStorage.getItem('nisha_sfx_enabled') !== '0';
        }
    } catch {}
    return true;
}

function syncSoundToggleUILite() {
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
    const enabled = isSoundEnabledLite();
    const i18nKey = enabled ? 'profile.sound_on' : 'profile.sound_off';
    const fallbackLabel = enabled ? 'УВІМК' : 'ВИМК';
    const labelText = (typeof window !== 'undefined' && window.i18next && typeof window.i18next.t === 'function')
        ? window.i18next.t(i18nKey, { defaultValue: fallbackLabel })
        : fallbackLabel;

    ['profileSoundToggleBtn', 'modalProfileSoundToggleBtn'].forEach((btnId) => {
        const btn = document.getElementById(btnId);
        if (!btn) return;
        if (btn.classList) {
            btn.classList.toggle('is-on', enabled);
            btn.classList.toggle('is-off', !enabled);
        }
        if (typeof btn.setAttribute === 'function') {
            btn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
        }
        const stateEl = typeof btn.querySelector === 'function' ? btn.querySelector('.profile-sfx-state') : null;
        if (stateEl) {
            stateEl.textContent = labelText;
            if (typeof stateEl.setAttribute === 'function') {
                stateEl.setAttribute('data-i18n', i18nKey);
            }
        }
    });
}

// Register lightweight toggle sync as a lazy stub so i18n startup updates buttons
// without downloading app-sound; sound-effects.js replaces it once loaded.
registerAction('syncSoundToggleUI', syncSoundToggleUILite, { compatName: 'syncSoundToggleUI', isLazyStub: true });
if (typeof window !== 'undefined' && typeof window.syncSoundToggleUI !== 'function') {
    window.syncSoundToggleUI = syncSoundToggleUILite;
}

const loadSoundModule = registerLazyModuleBridge(
    () => import('./sound-effects.js'),
    [
        'playSound',
        'playNotifySound',
        ['toggleSoundEnabled', 'toggle-sound'],
        'isSoundEnabled',
        'setSoundEnabled'
    ]
);

// Lightweight no-op stubs so mobile taps/scrolls never trigger downloading app-measurements
const isMeasurementsTooltipVisibleLite = () => false;
const noopMeasurementsTooltip = () => {};
registerAction('isItemMeasurementsTooltipVisible', isMeasurementsTooltipVisibleLite, { compatName: 'isItemMeasurementsTooltipVisible', isLazyStub: true });
registerAction('hideItemMeasurementsTooltip', noopMeasurementsTooltip, { compatName: 'hideItemMeasurementsTooltip', isLazyStub: true });
registerAction('moveItemMeasurementsTooltip', noopMeasurementsTooltip, { compatName: 'moveItemMeasurementsTooltip', isLazyStub: true });
if (typeof window !== 'undefined') {
    if (typeof window.isItemMeasurementsTooltipVisible !== 'function') {
        window.isItemMeasurementsTooltipVisible = isMeasurementsTooltipVisibleLite;
    }
    if (typeof window.hideItemMeasurementsTooltip !== 'function') {
        window.hideItemMeasurementsTooltip = noopMeasurementsTooltip;
    }
}

const loadMeasurementsModule = registerLazyModuleBridge(
    () => import('../catalog/measurements.js'),
    [
        'showItemMeasurementsTooltip',
        'extractItemMeasurements',
        'normalizeMeasurementUnits'
    ]
);

// Desktop-only idle pre-warm so first mouse hover over a card has 0ms tooltip latency
// while coarse-pointer mobile devices never download app-measurements on the catalog page.
if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    const warmDesktopMeasurements = () => {
        try {
            if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
                loadMeasurementsModule();
            }
        } catch {}
    };
    if ('requestIdleCallback' in window) {
        window.requestIdleCallback(warmDesktopMeasurements, { timeout: 2200 });
    } else {
        setTimeout(warmDesktopMeasurements, 1400);
    }
}

const loadLiveSearchModule = registerLazyModuleBridge(
    () => import('../catalog/live-search.js'),
    [
        'saveRecentSearch',
        'showSearchHistory',
        'handleLiveSearch',
        'closeSearch',
        'invalidateLiveSearchFuse',
        'openSearchDropdown',
        'positionLiveSearchDropdown'
    ]
);

// Warm live-search chunk on first interaction with #mainSearch so search opens seamlessly
if (typeof document !== 'undefined') {
    const bindSearchWarmup = () => {
        const searchEl = /** @type {any} */ (document.getElementById('mainSearch'));
        if (!searchEl || searchEl._lazySearchBound) return;
        searchEl._lazySearchBound = true;
        const warmSearch = () => { loadLiveSearchModule(); };
        searchEl.addEventListener('focus', warmSearch, { passive: true, once: true });
        searchEl.addEventListener('pointerdown', warmSearch, { passive: true, once: true });
        searchEl.addEventListener('input', warmSearch, { passive: true, once: true });
    };
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bindSearchWarmup, { once: true });
    } else {
        bindSearchWarmup();
    }
}

// Warm sound-effects chunk passively on first real user gesture (when sound is ON)
// so UI click/toast sounds respond immediately without delaying initial load.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    const warmSoundOnFirstGesture = () => {
        window.removeEventListener('pointerdown', warmSoundOnFirstGesture, true);
        window.removeEventListener('keydown', warmSoundOnFirstGesture, true);
        if (isSoundEnabledLite()) {
            loadSoundModule();
        }
    };
    window.addEventListener('pointerdown', warmSoundOnFirstGesture, { capture: true, passive: true, once: true });
    window.addEventListener('keydown', warmSoundOnFirstGesture, { capture: true, passive: true, once: true });
}

// Intent pre-warm для ключевых модалок (Мои заказы и Предложка):
// при первом наведении/касании/фокусе на кнопку чанки JS + CSS уже прогреваются заранее (0ms cold open),
// а после прогрева обоих модулей все capture-слушатели снимаются, чтобы не нагружать каждый pointerenter.
let _ordersWarmed = false;
let _dropWarmed = false;
/** @type {(() => void) | null} */
let _detachIntentWarmers = null;

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    const cleanupIntentWarmers = () => {
        if (!_ordersWarmed || !_dropWarmed) return;
        document.removeEventListener('pointerenter', warmModalOnIntent, true);
        document.removeEventListener('touchstart', warmModalOnIntent, true);
        document.removeEventListener('focusin', warmModalOnIntent, true);
        _detachIntentWarmers = null;
    };
    _detachIntentWarmers = cleanupIntentWarmers;

    /** @param {Event} e */
    function warmModalOnIntent(e) {
        const target = /** @type {Element | null} */ (e.target);
        if (!target || typeof target.closest !== 'function') return;
        if (!_ordersWarmed && target.closest('[data-action="open-orders"]')) {
            _ordersWarmed = true;
            loadOrdersModule();
            cleanupIntentWarmers();
        } else if (!_dropWarmed && target.closest('[data-action="open-propose-modal"], .fab-propose')) {
            _dropWarmed = true;
            loadDropModule();
            cleanupIntentWarmers();
        }
    }
    document.addEventListener('pointerenter', warmModalOnIntent, { capture: true, passive: true });
    document.addEventListener('touchstart', warmModalOnIntent, { capture: true, passive: true });
    document.addEventListener('focusin', warmModalOnIntent, { capture: true, passive: true });
}

// Intent-прогрев корзины, оформления заказа и профиля: при наведении, касании или фокусе
// на кнопке чанк начинает качаться заранее, поэтому к моменту клика он уже готов.
// Слушатели снимаются, когда прогреты все три группы.
const CART_INTENT_SELECTOR = '[data-action="add-to-cart"], [data-action="add-to-cart-from-modal"], #cartPanel, #cartInfoWrapper';
const CHECKOUT_INTENT_SELECTOR = '[data-action="open-checkout"]';
const PROFILE_INTENT_SELECTOR = '[data-action="open-profile"], [data-action="login-with-google"], [data-action="handle-auth"], [data-action="toggle-fav"]';
let _cartIntentWarmed = false;
let _checkoutIntentWarmed = false;
let _profileIntentWarmed = false;

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    /** @param {Event} e */
    const warmCommerceOnIntent = (e) => {
        const target = /** @type {Element | null} */ (e.target);
        if (!target || typeof target.closest !== 'function') return;
        if (!_cartIntentWarmed && target.closest(CART_INTENT_SELECTOR)) {
            _cartIntentWarmed = true;
            ensureCartModule().catch(() => {});
        }
        if (!_checkoutIntentWarmed && target.closest(CHECKOUT_INTENT_SELECTOR)) {
            _checkoutIntentWarmed = true;
            loadCheckoutModule().catch(() => {});
        }
        if (!_profileIntentWarmed && target.closest(PROFILE_INTENT_SELECTOR)) {
            _profileIntentWarmed = true;
            loadProfileCoreModule().catch(() => {});
        }
        if (_cartIntentWarmed && _checkoutIntentWarmed && _profileIntentWarmed) {
            document.removeEventListener('pointerenter', warmCommerceOnIntent, true);
            document.removeEventListener('touchstart', warmCommerceOnIntent, true);
            document.removeEventListener('focusin', warmCommerceOnIntent, true);
        }
    };
    document.addEventListener('pointerenter', warmCommerceOnIntent, { capture: true, passive: true });
    document.addEventListener('touchstart', warmCommerceOnIntent, { capture: true, passive: true });
    document.addEventListener('focusin', warmCommerceOnIntent, { capture: true, passive: true });
}

// Умная двухволновая фоновая предзагрузка в простой браузера:
// - на Save-Data / медленном мобильном интернете (2G/3G) ничего лишнего не качаем (работает только intent-прогрев выше);
// - на быстром соединении:
//   Волна 1 (~500ms idle): карточка товара + живой поиск;
//   Волна 2 (~1600ms idle): Мои заказы (orders + CSS) и Предложка (drop + CSS), чтобы первое открытие было мгновенным.
const preloadSecondaryModules = () => {
    const nav = /** @type {any} */ (typeof navigator !== 'undefined' ? navigator : null);
    const conn = nav ? (nav.connection || nav.mozConnection || nav.webkitConnection) : null;
    const isConstrained = Boolean(conn && (conn.saveData || conn.effectiveType === 'slow-2g' || conn.effectiveType === '2g' || conn.effectiveType === '3g'));
    if (isConstrained) return;

    loadProductModule();
    loadLiveSearchModule();
    // Корзина маленькая и нужна почти всем: прогреваем её сразу в первой волне.
    ensureCartModule().catch(() => {});

    const preloadWave2 = () => {
        // Не грузим волну 2 прямо во время активного скролла ленты
        if (typeof window !== 'undefined' && (Date.now() - (/** @type {any} */ (window).__nishaLastScrollAt || 0)) < 400) {
            setTimeout(preloadWave2, 600);
            return;
        }
        _ordersWarmed = true;
        _dropWarmed = true;
        if (_detachIntentWarmers) _detachIntentWarmers();
        loadOrdersModule();
        loadDropModule();
        // Оформление заказа нужно только тому, у кого уже есть вещи в корзине.
        if (getStartupCartLite().length > 0) {
            loadCheckoutModule().catch(() => {});
        }
    };
    setTimeout(() => {
        if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
            window.requestIdleCallback(preloadWave2, { timeout: 2500 });
        } else {
            preloadWave2();
        }
    }, 1200);
};

const loadCatalogInfoModule = registerLazyModuleBridge(
    () => import('../catalog/catalog-ui-info.js'),
    [
        ['showBadgeInfo', 'show-badge-info'],
        'flushPendingBroadcast',
        'startOnboardingTour'
    ]
);

registerAction('prewarmProductModule', () => {
    loadProductModule();
});

if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
    window.requestIdleCallback(preloadSecondaryModules, { timeout: 900 });
} else {
    setTimeout(preloadSecondaryModules, 500);
}

export {
    loadProductModule,
    loadCheckoutModule,
    loadProfileModalModule,
    loadSoundModule,
    loadLiveSearchModule,
    loadCatalogInfoModule,
    loadDropModule,
    loadReviewsModule,
    loadChatModule,
    loadOrdersModule,
    preloadSecondaryModules
};
