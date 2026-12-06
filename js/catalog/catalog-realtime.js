// @ts-check
// ==========================================
// NISHA CATALOG — REALTIME, BROADCAST CHANNEL И КЭШ-ХЕЛПЕРЫ
// ==========================================

import { getCatalogStore, getSupabaseClient } from './catalog-state.js';
import { updateCardDOM, insertNewItemCardSmoothly } from './catalog-grid.js';
import { isItemBargainEnabled } from './catalog-card-markup.js';
import { applyFilters, updateSidebarCounters } from './catalog-filters.js';
import { hasAction, invokeAction } from '../core/action-registry.js';
import { getRuntimeOpenedItem, tSafe } from '../core/runtime-env.js';

/**
 * Уведомляет пользователя о смене статуса/цены/скидки товара.
 * @param {any} item
 * @param {string} oldStatus
 * @param {number} oldPrice
 * @param {boolean} oldIsSale
 */
export function notifyItemStatusTransition(item, oldStatus, oldPrice, oldIsSale) {
    if (hasAction('showSaleToast') || typeof globalThis.showToast === 'function') {
        const numOldPrice = Number(oldPrice) || 0;
        const numNewPrice = Number(item.price) || 0;
        if ((!oldIsSale && item.is_sale) || (numOldPrice > 0 && numNewPrice > 0 && numOldPrice > numNewPrice)) {
            if (item.status === 'available') {
                if (hasAction('showSaleToast')) {
                    invokeAction('showSaleToast', item);
                } else {
                    const salePref = tSafe('messages.sale_prefix', '🔥 СКИДКА: ');
                    globalThis.showToast(`${salePref}${item.name}`, 'success');
                }
            }
        }
        if (oldStatus !== 'sold' && item.status === 'sold') {
            removeSoldItemFromCart(item.id, item.name);
        } else if (oldStatus === 'reserved' && item.status === 'available') {
            const expPref = tSafe('messages.reservation_expired', 'Снова в продаже: ');
            const backInStock = tSafe('messages.back_in_stock', ' снова в наличии!');
            globalThis.showToast(`${expPref}${item.name}${backInStock}`, 'info');
        }
    }
}

/**
 * Безопасное сохранение каталога в IndexedDB с fallback в localStorage.
 * @param {any[]} items
 * @returns {Promise<void>}
 */
export async function safelySaveCatalogToStorage(items) {
    if (!items || !Array.isArray(items) || items.length === 0) return;

    // 1. Первичное и надежное сохранение в IndexedDB
    if (hasAction('idbSet')) {
        try {
            const saved = await invokeAction('idbSet', 'nisha_cached_db', items);
            if (saved) {
                if (window.storage) window.storage.remove('nisha_cached_db');
                return;
            }
        } catch (idbErr) {
            console.warn('[КАТАЛОГ] Ошибка сохранения в IndexedDB, используем storage:', idbErr);
        }
    }

    // 2. Fallback для приватного режима или неподдерживающих браузеров
    try {
        if (window.storage) window.storage.setJSON('nisha_cached_db', items);
    } catch (e) {
        console.warn('[КАТАЛОГ] Лимит storage превышен, пробуем компактное сохранение:', e);
        try {
            const slim = items.map(item => {
                if (!item.description || item.description.length <= 200) return item;
                const truncated = hasAction('safeTruncateText')
                    ? invokeAction('safeTruncateText', item.description, 200)
                    : item.description.slice(0, 200);
                return { ...item, description: truncated };
            });
            if (window.storage) window.storage.setJSON('nisha_cached_db', slim);
        } catch (slimErr) {
            console.warn('[КАТАЛОГ] Не удалось закэшировать каталог в storage:', slimErr);
        }
    }
}

/**
 * Удаляет проданный/удалённый товар из корзины пользователя и показывает уведомление.
 * @param {string|number} itemId
 * @param {string} [itemName]
 */
export function removeSoldItemFromCart(itemId, itemName) {
    const currentCart = hasAction('getActiveCart')
        ? invokeAction('getActiveCart')
        : ((typeof globalThis.getActiveCart === 'function') ? globalThis.getActiveCart() : (window.cart || []));
    const cartIdx = currentCart.findIndex((/** @type {any} */ c) => c && String(c.id) === String(itemId));
    if (cartIdx !== -1) {
        currentCart.splice(cartIdx, 1);
        const globalSetActiveCart = /** @type {any} */ (globalThis).setActiveCart;
        if (hasAction('setActiveCart')) {
            invokeAction('setActiveCart', currentCart);
        } else if (typeof globalSetActiveCart === 'function') {
            globalSetActiveCart(currentCart);
        } else {
            const store = getCatalogStore();
            if (store) store.setJSON('nisha_cart', currentCart);
            window.cart = currentCart;
        }
        if (typeof globalThis.syncCartToServer === 'function') globalThis.syncCartToServer();
        if (typeof globalThis.updateCartUI === 'function') globalThis.updateCartUI();
        if (typeof globalThis.showToast === 'function') {
            const itemSoldRemovedMsg = tSafe(
                'messages.item_sold_removed',
                `Товар ${itemName || ''} уже купили, он удален из корзины.`,
                { name: itemName || '' }
            );
            globalThis.showToast(itemSoldRemovedMsg, 'error');
        }
    }
}

// КРОСС-ВКЛАДОЧНЫЙ BROADCAST CHANNEL (МГНОВЕННАЯ СИНХРОНИЗАЦИЯ МЕЖДУ ВКЛАДКАМИ БРАУЗЕРА)
/** @type {BroadcastChannel | null} */
let _catalogBroadcastChannel = null;
let _nishaCatalogBcInit = false;
if (typeof BroadcastChannel !== 'undefined' && typeof window !== 'undefined' && !_nishaCatalogBcInit) {
    _nishaCatalogBcInit = true;
    try {
        _catalogBroadcastChannel = new BroadcastChannel('nisha_catalog_sync');
        _catalogBroadcastChannel.onmessage = (event) => {
            const msg = event && event.data;
            if (!msg || !msg.type) return;
            if (msg.type === 'ITEM_UPSERT' && msg.item && typeof msg.item === 'object' && msg.item.id) {
                handleRealtimeCatalogEvent({ eventType: 'UPDATE', new: msg.item }, true);
            } else if (msg.type === 'ITEM_DELETE' && (typeof msg.id === 'string' || typeof msg.id === 'number') && String(msg.id).trim()) {
                handleRealtimeCatalogEvent({ eventType: 'DELETE', old: { id: msg.id } }, true);
            }
        };
    } catch {
        _catalogBroadcastChannel = null;
    }
}

/**
 * Удаляет карточки товаров без перерисовки всей сетки и без резкого скачка скролла.
 * Сохраняет позицию первого видимого surviving-элемента вьюпорта через scrollBy-компенсацию
 * и при наличии View Transitions API плавно перестраивает соседние карточки.
 * @param {Array<string|number>} deletedIds
 */
export function removeCatalogCardsWithoutJerk(deletedIds) {
    if (!Array.isArray(deletedIds) || deletedIds.length === 0 || typeof document === 'undefined') return;

    const deletedIdSet = new Set(deletedIds.map(id => String(id)));
    const grid = document.getElementById('itemsGrid');
    let anchorCard = null;
    let anchorTopBefore = 0;
    let removedPrimaryCount = 0;

    if (grid && typeof grid.querySelectorAll === 'function') {
        const viewportH = typeof window !== 'undefined' && typeof window.innerHeight === 'number' ? window.innerHeight : 900;
        const gridCards = Array.from(grid.querySelectorAll('.item-card'));
        for (let i = 0; i < gridCards.length; i++) {
            const card = /** @type {HTMLElement} */ (gridCards[i]);
            const cardId = String(card?.dataset?.id ?? card?.getAttribute?.('data-id') ?? '');
            if (deletedIdSet.has(cardId)) {
                removedPrimaryCount++;
                continue;
            }
            if (!anchorCard && typeof card.getBoundingClientRect === 'function') {
                const rect = card.getBoundingClientRect();
                if (rect && rect.bottom > 0 && rect.top < viewportH) {
                    anchorCard = card;
                    anchorTopBefore = rect.top;
                }
            }
        }
    }

    const performDomRemoval = () => {
        deletedIds.forEach(delId => {
            document.querySelectorAll(`.item-card[data-id="${delId}"]`).forEach(card => {
                if (typeof card.remove === 'function') card.remove();
            });
        });

        if (typeof window !== 'undefined') {
            if (typeof window.renderedCount === 'number' && removedPrimaryCount > 0) {
                window.renderedCount = Math.max(0, window.renderedCount - removedPrimaryCount);
            }
            if (anchorCard && anchorCard.isConnected !== false && typeof anchorCard.getBoundingClientRect === 'function' && typeof window.scrollBy === 'function') {
                const afterRect = anchorCard.getBoundingClientRect();
                if (afterRect && typeof afterRect.top === 'number') {
                    const deltaY = afterRect.top - anchorTopBefore;
                    if (Math.abs(deltaY) >= 1) {
                        window.scrollBy(0, deltaY);
                    }
                }
            }
        }
    };

    const globalSafeVT = /** @type {any} */ (globalThis).safeViewTransition;
    if (typeof globalSafeVT === 'function') {
        globalSafeVT(performDomRemoval);
    } else if (hasAction('safeViewTransition')) {
        invokeAction('safeViewTransition', performDomRemoval);
    } else {
        performDomRemoval();
    }
}

/** @type {ReturnType<typeof setTimeout> | null} */
let _realtimePostSyncTimer = null;
const _realtimePendingFlags = {
    counters: false,
    history: false,
    fuse: false,
    storage: false
};

/**
 * Коалесцирует тяжёлые фоновые пересчёты (счётчики, история, Fuse-индекс, запись полного каталога в IDB)
 * при потоке Realtime-событий, чтобы не забивать главный поток и IndexedDB на каждое обновление строки.
 * @param {{ counters?: boolean, history?: boolean, fuse?: boolean, storage?: boolean, fromBroadcast?: boolean }} flags
 */
function scheduleRealtimePostSync(flags) {
    if (flags.counters) _realtimePendingFlags.counters = true;
    if (flags.history) _realtimePendingFlags.history = true;
    if (flags.fuse) _realtimePendingFlags.fuse = true;
    if (flags.storage && !flags.fromBroadcast) _realtimePendingFlags.storage = true;

    if (_realtimePostSyncTimer !== null) clearTimeout(_realtimePostSyncTimer);
    _realtimePostSyncTimer = setTimeout(() => {
        _realtimePostSyncTimer = null;
        const runCounters = _realtimePendingFlags.counters;
        const runHistory = _realtimePendingFlags.history;
        const runFuse = _realtimePendingFlags.fuse;
        const runStorage = _realtimePendingFlags.storage;
        _realtimePendingFlags.counters = false;
        _realtimePendingFlags.history = false;
        _realtimePendingFlags.fuse = false;
        _realtimePendingFlags.storage = false;

        const flushWork = () => {
            if (runCounters) updateSidebarCounters();
            if (runHistory && typeof globalThis.renderHistory === 'function') globalThis.renderHistory();
            if (runFuse && hasAction('invalidateFuseCache')) invokeAction('invalidateFuseCache');
            if (runStorage && Array.isArray(window.allItems)) {
                safelySaveCatalogToStorage(window.allItems);
            }
        };

        const msSinceScroll = typeof window !== 'undefined'
            ? (Date.now() - (/** @type {any} */ (window).__nishaLastScrollAt || 0))
            : 9999;
        if (msSinceScroll < 300 && typeof setTimeout === 'function') {
            setTimeout(flushWork, 350);
        } else {
            flushWork();
        }
    }, 600);
}

/**
 * Обрабатывает Realtime-события Supabase (INSERT / UPDATE / DELETE) без перезагрузки страницы.
 * @param {any} payload
 * @param {boolean} [fromBroadcast=false]
 */
export function handleRealtimeCatalogEvent(payload, fromBroadcast = false) {
    if (!payload) return;
    const eventType = payload.eventType || payload.type;
    if (!Array.isArray(window.allItems)) window.allItems = [];

    if (eventType === 'DELETE') {
        const delId = payload.old && payload.old.id;
        if (!delId) return;
        const existed = window.allItems.some(i => String(i.id) === String(delId));
        if (!existed) return;

        window.allItems = window.allItems.filter(i => String(i.id) !== String(delId));
        if (Array.isArray(window.filteredItems)) {
            window.filteredItems = window.filteredItems.filter(i => String(i.id) !== String(delId));
        }

        removeCatalogCardsWithoutJerk([delId]);
        removeSoldItemFromCart(delId);

        const countEl = document.getElementById('itemCount');
        if (countEl && Array.isArray(window.filteredItems)) {
            countEl.textContent = String(window.filteredItems.length);
        }

        const activeModal = getRuntimeOpenedItem();
        if (activeModal && String(activeModal.id) === String(delId) && typeof globalThis.closeModal === 'function') {
            globalThis.closeModal('productModal');
        }

        scheduleRealtimePostSync({ counters: true, history: true, fuse: true, storage: true, fromBroadcast });
        if (Array.isArray(window.filteredItems) && window.filteredItems.length === 0) {
            applyFilters(true, true);
        }

        if (!fromBroadcast && _catalogBroadcastChannel) {
            try { _catalogBroadcastChannel.postMessage({ type: 'ITEM_DELETE', id: delId }); } catch {}
        }
        return;
    }

    const fresh = payload.new;
    if (!fresh || !fresh.id) return;

    const existingIdx = window.allItems.findIndex(i => i && String(i.id) === String(fresh.id));

    if (eventType === 'INSERT' || existingIdx === -1) {
        window._notifiedItemIds = window._notifiedItemIds || new Set();
        const isNewUnseen = !window._notifiedItemIds.has(fresh.id);
        if (isNewUnseen) {
            window._notifiedItemIds.add(fresh.id);
        }

        if (existingIdx !== -1) {
            window.allItems[existingIdx] = fresh;
        } else {
            window.allItems.unshift(fresh);
        }
        const sortDateDesc = (/** @type {any} */ a, /** @type {any} */ b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0);
        window.allItems = hasAction('toSorted')
            ? invokeAction('toSorted', window.allItems, sortDateDesc)
            : (window.allItems.toSorted ? window.allItems.toSorted(sortDateDesc) : [...window.allItems].sort(sortDateDesc));

        if (!fromBroadcast && isNewUnseen) {
            if (typeof globalThis.enqueueNewItemToast === 'function') {
                globalThis.enqueueNewItemToast(fresh);
            } else if (typeof globalThis.showToast === 'function') {
                globalThis.showToast(tSafe('messages.new_items_toast', 'Новые Вещи!!!'), 'success');
            }
        }

        insertNewItemCardSmoothly(fresh);
        scheduleRealtimePostSync({ counters: true, fuse: true, storage: true, fromBroadcast });

        if (!fromBroadcast && _catalogBroadcastChannel) {
            try { _catalogBroadcastChannel.postMessage({ type: 'ITEM_UPSERT', item: fresh }); } catch {}
        }
        return;
    }

    // UPDATE существующего товара
    const item = window.allItems[existingIdx];
    const nowTs = Date.now();
    const wasTop = item.is_top === true && item.top_until && Date.parse(item.top_until) > nowTs;
    const nowTop = fresh.is_top === true && fresh.top_until && Date.parse(fresh.top_until) > nowTs;
    const topChanged = wasTop !== nowTop || item.top_until !== fresh.top_until || !!item.is_top !== !!fresh.is_top;

    const oldStatus = item.status;
    const oldPrice = item.price;
    const oldIsSale = item.is_sale;

    const statusChanged = fresh.status !== undefined && item.status !== fresh.status;
    const priceChanged = fresh.price !== undefined && item.price !== fresh.price;
    const saleChanged = (fresh.is_sale !== undefined && !!item.is_sale !== !!fresh.is_sale) ||
        (fresh.old_price !== undefined && item.old_price !== fresh.old_price);
    const bargainChanged = (fresh.is_bargain !== undefined || fresh.min_bargain_price !== undefined)
        ? (isItemBargainEnabled(item) !== isItemBargainEnabled({ ...item, ...fresh }))
        : false;
    const categoryChanged = fresh.category !== undefined && item.category !== fresh.category;
    const sizeChanged = fresh.size !== undefined && item.size !== fresh.size;
    const wasHot = (item.views_count || 0) >= 25;
    const nowHot = fresh.views_count !== undefined ? (fresh.views_count || 0) >= 25 : wasHot;
    const hotChanged = wasHot !== nowHot;
    const metaChanged = (fresh.name !== undefined && item.name !== fresh.name) ||
        (fresh.brand !== undefined && item.brand !== fresh.brand) ||
        (fresh.condition !== undefined && item.condition !== fresh.condition) ||
        (fresh.description !== undefined && fresh.description !== null && item.description !== fresh.description);
    const mediaChanged = (Array.isArray(fresh.images) && fresh.images.length > 0 && fresh.images[0] !== item.images?.[0]) ||
        (Array.isArray(fresh.thumbnails) && fresh.thumbnails.length > 0 && fresh.thumbnails[0] !== item.thumbnails?.[0]);

    const hasMeaningfulChange = topChanged || statusChanged || priceChanged || saleChanged ||
        bargainChanged || categoryChanged || sizeChanged || hotChanged || metaChanged || mediaChanged;

    // Если изменился ТОЛЬКО views_count без перехода порога HOT (>=25) — обновляем в памяти
    // без шторма DOM/Fuse/IndexedDB/BroadcastChannel при каждом просмотре чужих посетителей!
    if (!hasMeaningfulChange) {
        if (fresh.views_count !== undefined) {
            item.views_count = fresh.views_count;
            const activeModal = getRuntimeOpenedItem();
            if (activeModal && String(activeModal.id) === String(item.id)) {
                activeModal.views_count = fresh.views_count;
                const viewsEl = typeof document !== 'undefined' ? document.getElementById('modalItemViews') : null;
                if (viewsEl) viewsEl.textContent = String(fresh.views_count || 0);
            }
        }
        return;
    }

    // Бережно мержим поля (сохраняя массив фото и описание, если в сжатом payload их нет)
    const preservedImages = (Array.isArray(fresh.images) && fresh.images.length > 0) ? fresh.images : item.images;
    const preservedThumbs = (Array.isArray(fresh.thumbnails) && fresh.thumbnails.length > 0) ? fresh.thumbnails : item.thumbnails;
    const preservedDesc = (fresh.description !== undefined && fresh.description !== null) ? fresh.description : item.description;

    Object.assign(item, fresh, {
        images: preservedImages,
        thumbnails: preservedThumbs,
        description: preservedDesc
    });

    updateCardDOM(item);

    if (!fromBroadcast) {
        notifyItemStatusTransition(item, oldStatus, oldPrice, oldIsSale);
    }

    scheduleRealtimePostSync({
        counters: statusChanged || saleChanged || bargainChanged || categoryChanged || sizeChanged,
        history: statusChanged || priceChanged || saleChanged || topChanged || hotChanged || metaChanged,
        fuse: statusChanged || priceChanged || categoryChanged || sizeChanged || metaChanged,
        storage: true,
        fromBroadcast
    });

    const hideUnavailable = /** @type {HTMLInputElement | null} */ (document.getElementById('hideUnavailableCb'))?.checked || false;
    const onlySale = /** @type {HTMLInputElement | null} */ (document.getElementById('onlySaleCb'))?.checked || false;
    const onlyBargain = /** @type {HTMLInputElement | null} */ (document.getElementById('onlyBargainCb'))?.checked || false;
    const needsGridResortOrRefilter = topChanged || categoryChanged || sizeChanged ||
                                      (hideUnavailable && statusChanged) ||
                                      (onlySale && saleChanged) ||
                                      (onlyBargain && bargainChanged);

    if (needsGridResortOrRefilter) {
        applyFilters(true, true);
    }

    if (!fromBroadcast && _catalogBroadcastChannel) {
        try { _catalogBroadcastChannel.postMessage({ type: 'ITEM_UPSERT', item }); } catch {}
    }
}

/** @type {any} */
let _catalogRealtimeChannel = null;
/** @type {ReturnType<typeof setTimeout> | null} */
let _realtimeReconnectTimer = null;
let _realtimeReconnectAttempt = 0;
let _realtimeHadDisconnect = false;

/**
 * Подключает Realtime-канал Supabase `public-items-live-feed` с авто-переподключением.
 */
export function initCatalogRealtimeSubscription() {
    const sb = getSupabaseClient();
    if (!sb || typeof sb.channel !== 'function') return;

    if (_catalogRealtimeChannel) {
        const state = _catalogRealtimeChannel.state;
        if (state === 'joined' || state === 'joining') return;
        const staleChannel = _catalogRealtimeChannel;
        _catalogRealtimeChannel = null;
        try { sb.removeChannel(staleChannel); } catch {}
    }

    if (_realtimeReconnectTimer) {
        clearTimeout(_realtimeReconnectTimer);
        _realtimeReconnectTimer = null;
    }

    try {
        let isTearingDown = false;
        const channel = sb.channel('public-items-live-feed')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'items' }, (/** @type {any} */ payload) => {
                handleRealtimeCatalogEvent(payload, false);
            })
            .subscribe((/** @type {any} */ status) => {
                if (status === 'SUBSCRIBED') {
                    _realtimeReconnectAttempt = 0;
                    if (_realtimeHadDisconnect) {
                        _realtimeHadDisconnect = false;
                        if (hasAction('syncCriticalStatuses')) invokeAction('syncCriticalStatuses');
                    }
                } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
                    if (isTearingDown) return;
                    isTearingDown = true;
                    _realtimeHadDisconnect = true;
                    if (_catalogRealtimeChannel === channel) {
                        _catalogRealtimeChannel = null;
                    }
                    if (status !== 'CLOSED') {
                        try { sb.removeChannel(channel); } catch {}
                    }
                    if (!_realtimeReconnectTimer && (typeof document === 'undefined' || document.visibilityState === 'visible')) {
                        const delay = Math.min(1500 * (2 ** _realtimeReconnectAttempt), 12000);
                        _realtimeReconnectAttempt = Math.min(_realtimeReconnectAttempt + 1, 4);
                        _realtimeReconnectTimer = setTimeout(() => {
                            _realtimeReconnectTimer = null;
                            if (typeof navigator === 'undefined' || navigator.onLine !== false) {
                                initCatalogRealtimeSubscription();
                            }
                        }, delay);
                    }
                }
            });
        if (!isTearingDown) {
            _catalogRealtimeChannel = channel;
        }
    } catch {
        _catalogRealtimeChannel = null;
    }
}

/** @returns {boolean} */
export function isCatalogRealtimeHealthy() {
    return Boolean(_catalogRealtimeChannel && _catalogRealtimeChannel.state === 'joined');
}
