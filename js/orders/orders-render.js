// @ts-check
// ==========================================
// NISHA ORDERS RENDER, TABS & SWIPE UI MODULE
// ==========================================

import { resolveAction } from '../core/action-registry.js';
import { getLenisInstance, getRuntimeProfile, getRuntimeUser, tSafe } from '../core/runtime-env.js';
import {
    clearOrderSelection,
    escAttr,
    escHtml,
    fmtPrice,
    formatOrderDate,
    formatOrderStatus,
    getCurrentOrderTab,
    getNovaPoshtaTrackingUrl,
    getOrderTabBucket,
    getOrdersData,
    getStorage,
    isOrderSelected,
    setCurrentOrderTab
} from './orders-state.js';
import { ensureOrderImagesLoaded, fetchMyOrders, getOrderItemImage } from './orders-fetch.js';
import { buildOrderTrackingBarHtml, hydrateVisibleOrderTracking, resolveTrackingDisplayState } from './orders-tracking.js';
import {
    bindOrdersLongPressSelection,
    deleteSelectedOrders,
    syncOrdersSelectionToolbar
} from './orders-selection.js';

export { bindOrdersLongPressSelection, deleteSelectedOrders, syncOrdersSelectionToolbar };

const ORDER_TAB_ORDER = ['accepted', 'shipped', 'cancelled'];

export function updateOrderTabCounters() {
    const ordersList = getOrdersData();
    const grouped = (typeof Object.groupBy === 'function')
        ? Object.groupBy(ordersList, getOrderTabBucket)
        : ordersList.reduce((acc, o) => {
            const b = getOrderTabBucket(o);
            (acc[b] = acc[b] || []).push(o);
            return acc;
        }, {});

    const acceptedCount = grouped.accepted ? grouped.accepted.length : 0;
    const shippedCount = grouped.shipped ? grouped.shipped.length : 0;
    const cancelledCount = grouped.cancelled ? grouped.cancelled.length : 0;

    const tabYellow = document.querySelector('.order-tab.tab-yellow');
    const tabBlue = document.querySelector('.order-tab.tab-blue');
    const tabRed = document.querySelector('.order-tab.tab-red');

    const txtAccepted = tSafe('orders_modal.tab_accepted', 'ПРИНЯТЫЕ');
    const txtShipped = tSafe('orders_modal.tab_shipped', 'ОТПРАВЛЕННЫЕ');
    const txtCancelled = tSafe('orders_modal.tab_cancelled', 'ОТМЕНЕННЫЕ');

    if (tabYellow) {
        tabYellow.removeAttribute('data-i18n');
        tabYellow.innerHTML = `<span data-i18n="orders_modal.tab_accepted">${txtAccepted}</span> <span id="orderTabCountAccepted">(${acceptedCount})</span>`;
    }
    if (tabBlue) {
        tabBlue.removeAttribute('data-i18n');
        tabBlue.innerHTML = `<span data-i18n="orders_modal.tab_shipped">${txtShipped}</span> <span id="orderTabCountShipped">(${shippedCount})</span>`;
    }
    if (tabRed) {
        tabRed.removeAttribute('data-i18n');
        tabRed.innerHTML = `<span data-i18n="orders_modal.tab_cancelled">${txtCancelled}</span> <span id="orderTabCountCancelled">(${cancelledCount})</span>`;
    }

    let currentTab = getCurrentOrderTab();
    if (acceptedCount === 0 && shippedCount > 0 && currentTab === 'accepted') {
        currentTab = 'shipped';
        setCurrentOrderTab(currentTab);
    } else if (!currentTab || (currentTab !== 'shipped' && currentTab !== 'cancelled')) {
        currentTab = 'accepted';
        setCurrentOrderTab(currentTab);
    }

    if (tabYellow) tabYellow.classList.toggle('active', currentTab === 'accepted');
    if (tabBlue) tabBlue.classList.toggle('active', currentTab === 'shipped');
    if (tabRed) tabRed.classList.toggle('active', currentTab === 'cancelled');
}

let _orderTabSwitchSeq = 0;
/** @type {Array<{ card: HTMLElement, vt: string, prio: string }> | null} */
let _pendingRestoreCards = null;
/** @type {string} */
let _pendingRestoreGridVt = '';

/** @param {string} tabName */
export function switchOrderTab(tabName) {
    if (getCurrentOrderTab() === tabName) return;
    const switchSeq = ++_orderTabSwitchSeq;

    const bgGrid = document.getElementById('itemsGrid');
    if (_pendingRestoreCards === null) {
        _pendingRestoreGridVt = bgGrid ? bgGrid.style.viewTransitionName : '';
        if (bgGrid) bgGrid.style.setProperty('view-transition-name', 'none', 'important');

        const bgCards = /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('#itemsGrid .item-card'));
        /** @type {Array<{ card: HTMLElement, vt: string, prio: string }>} */
        const cardsToRestore = [];
        if (bgCards && bgCards.length > 0) {
            bgCards.forEach(card => {
                const vt = card.style.getPropertyValue('view-transition-name');
                const prio = card.style.getPropertyPriority('view-transition-name');
                if (vt && vt !== 'none') {
                    cardsToRestore.push({ card, vt, prio });
                    card.style.setProperty('view-transition-name', 'none', 'important');
                }
            });
        }
        _pendingRestoreCards = cardsToRestore;
    }

    const restoreBgTransitions = () => {
        if (switchSeq !== _orderTabSwitchSeq) return;
        const cards = _pendingRestoreCards || [];
        const prevGridVt = _pendingRestoreGridVt;
        _pendingRestoreCards = null;
        _pendingRestoreGridVt = '';
        if (bgGrid) {
            if (prevGridVt) bgGrid.style.setProperty('view-transition-name', prevGridVt);
            else bgGrid.style.removeProperty('view-transition-name');
        }
        cards.forEach(({ card, vt, prio }) => {
            card.style.setProperty('view-transition-name', vt, prio);
        });
    };

    const updateDom = () => {
        if (typeof window !== 'undefined') window.currentOrderTab = tabName;
        else setCurrentOrderTab(tabName);

        const tabYellow = document.querySelector('.order-tab.tab-yellow');
        const tabBlue = document.querySelector('.order-tab.tab-blue');
        const tabRed = document.querySelector('.order-tab.tab-red');
        if (tabYellow) tabYellow.classList.toggle('active', tabName === 'accepted');
        if (tabBlue) tabBlue.classList.toggle('active', tabName === 'shipped');
        if (tabRed) tabRed.classList.toggle('active', tabName === 'cancelled');

        const listArea = document.getElementById('ordersListArea');
        if (listArea) listArea.scrollTop = 0;

        renderFilteredOrders();
    };

    const globalVt = /** @type {any} */ (globalThis).safeViewTransition;
    const viewTransitionFn = resolveAction('safeViewTransition') || (typeof globalVt === 'function' ? globalVt : null);
    let transitionResult;
    if (viewTransitionFn) {
        transitionResult = viewTransitionFn(updateDom);
    } else {
        transitionResult = updateDom();
    }

    if (transitionResult && typeof transitionResult.finished?.finally === 'function') {
        transitionResult.finished.finally(restoreBgTransitions);
    } else if (transitionResult && typeof transitionResult.then === 'function') {
        transitionResult.finally(restoreBgTransitions);
    } else {
        restoreBgTransitions();
    }

    return transitionResult;
}

/**
 * Подключает плавный мобильный свайп влево/вправо для переключения вкладок
 * («Принятые» ↔ «Отправлены» ↔ «Отменены») с жёсткой блокировкой оси и защитой от случайных свайпов.
 */
export function bindOrdersTabSwipe() {
    const listArea = document.getElementById('ordersListArea');
    if (!listArea || listArea.dataset.swipeBound === '1') return;
    listArea.dataset.swipeBound = '1';

    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let lastDx = 0;
    /** @type {'x' | 'y' | null} */
    let axis = null; // null | 'x' | 'y'
    let active = false;

    /** @type {ReturnType<typeof setTimeout> | null} */
    let swipeCleanupTimer = null;
    /** @type {number | null} */
    let swipeRafId = null;
    let pendingShift = 0;

    const cancelSwipeCleanup = () => {
        if (swipeCleanupTimer !== null) {
            clearTimeout(swipeCleanupTimer);
            swipeCleanupTimer = null;
        }
        if (swipeRafId !== null && typeof cancelAnimationFrame === 'function') {
            cancelAnimationFrame(swipeRafId);
            swipeRafId = null;
        }
    };

    const resetVisual = (animate = true) => {
        cancelSwipeCleanup();
        if (!animate) {
            listArea.style.transition = 'none';
            listArea.style.transform = '';
            return;
        }
        listArea.style.transition = 'transform 0.2s cubic-bezier(0.22, 1, 0.36, 1)';
        listArea.style.transform = 'translate3d(0, 0, 0)';
        const cleanup = () => {
            cancelSwipeCleanup();
            listArea.style.transition = '';
            listArea.style.transform = '';
        };
        listArea.addEventListener('transitionend', cleanup, { once: true });
        swipeCleanupTimer = setTimeout(cleanup, 220);
    };

    listArea.addEventListener('touchstart', (e) => {
        cancelSwipeCleanup();
        active = false;
        axis = null;
        lastDx = 0;

        if (!e.touches || e.touches.length !== 1) return;
        const tabsEl = document.getElementById('ordersTabs');
        if (!tabsEl || tabsEl.style.display === 'none') return;

        const target = /** @type {any} */ (e.target);
        if (target && typeof target.closest === 'function' && target.closest('input, textarea, select')) return;

        const touch = e.touches[0];
        const vw = (typeof window !== 'undefined' && window.innerWidth) || document.documentElement.clientWidth || 375;
        if (touch.clientX < 20 || touch.clientX > vw - 20) return;

        startX = touch.clientX;
        startY = touch.clientY;
        startTime = Date.now();
        active = true;
        listArea.style.transition = 'none';
    }, { passive: true });

    listArea.addEventListener('touchmove', (e) => {
        if (!active || !e.touches || e.touches.length !== 1) return;

        const touch = e.touches[0];
        const dx = touch.clientX - startX;
        const dy = touch.clientY - startY;
        const absDx = Math.abs(dx);
        const absDy = Math.abs(dy);

        if (axis === null) {
            if (Math.hypot(dx, dy) < 12) return;
            if (absDy >= absDx * 0.85) {
                axis = 'y';
                return;
            }
            if (absDx > absDy * 1.4 && absDx >= 14) {
                axis = 'x';
            } else {
                return;
            }
        }

        if (axis !== 'x') return;

        lastDx = dx;
        const currentIdx = ORDER_TAB_ORDER.indexOf(getCurrentOrderTab());
        const nextIdx = dx < 0 ? currentIdx + 1 : currentIdx - 1;
        const canSwitch = nextIdx >= 0 && nextIdx < ORDER_TAB_ORDER.length;

        const factor = canSwitch ? 0.22 : 0.08;
        const maxShift = canSwitch ? 28 : 10;
        pendingShift = Math.max(-maxShift, Math.min(maxShift, dx * factor));
        if (typeof requestAnimationFrame === 'function') {
            if (swipeRafId === null) {
                swipeRafId = requestAnimationFrame(() => {
                    swipeRafId = null;
                    if (active && axis === 'x') {
                        listArea.style.transform = `translate3d(${pendingShift.toFixed(1)}px, 0, 0)`;
                    }
                });
            }
        } else {
            listArea.style.transform = `translate3d(${pendingShift.toFixed(1)}px, 0, 0)`;
        }
    }, { passive: true });

    const finishSwipe = (cancelled = false) => {
        if (!active) return;
        const wasHorizontal = axis === 'x';
        const dx = lastDx;
        const elapsed = Math.max(1, Date.now() - startTime);
        active = false;
        axis = null;
        lastDx = 0;

        if (!wasHorizontal || cancelled) {
            if (listArea.style.transform) resetVisual(true);
            else listArea.style.transition = '';
            return;
        }

        const absDx = Math.abs(dx);
        const velocity = absDx / elapsed;
        const passed = absDx >= 56 || (absDx >= 34 && velocity >= 0.35 && elapsed < 320);

        if (passed) {
            const currentIdx = ORDER_TAB_ORDER.indexOf(getCurrentOrderTab());
            const targetIdx = dx < 0 ? currentIdx + 1 : currentIdx - 1;
            if (targetIdx >= 0 && targetIdx < ORDER_TAB_ORDER.length) {
                resetVisual(false);
                if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
                    try { navigator.vibrate(10); } catch {}
                }
                switchOrderTab(ORDER_TAB_ORDER[targetIdx]);
                return;
            }
        }

        resetVisual(true);
    };

    listArea.addEventListener('touchend', () => finishSwipe(false), { passive: true });
    listArea.addEventListener('touchcancel', () => finishSwipe(true), { passive: true });
}

/** @param {any} ttn @param {any} [el] */
export function copyTTN(ttn, el) {
    if (!ttn) return;
    const cleanTtn = String(ttn).trim();
    const ttnCopiedPrefix = tSafe('orders_modal.ttn_copied', 'ТТН скопирован: ');
    const successMsg = ttnCopiedPrefix + cleanTtn;

    const animateCopiedIcon = () => {
        if (typeof globalThis.triggerHaptic === 'function') globalThis.triggerHaptic('success');
        if (el) {
            const icon = el.querySelector('.ttn-copy-icon');
            if (icon) {
                icon.style.transform = 'scale(1.25)';
                icon.style.stroke = '#fff';
                setTimeout(() => {
                    icon.style.transform = 'scale(1)';
                    icon.style.stroke = 'var(--accent-green)';
                }, 250);
            }
        }
    };

    const copyFn = resolveAction('copyToClipboard');
    if (copyFn) {
        copyFn(cleanTtn, successMsg).then((/** @type {any} */ ok) => {
            if (ok) animateCopiedIcon();
        });
    } else if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(cleanTtn).then(() => {
            if (typeof globalThis.showToast === 'function') globalThis.showToast(successMsg, 'success');
            animateCopiedIcon();
        }).catch(() => {});
    }
}

export function renderFilteredOrders() {
    const listArea = document.getElementById('ordersListArea');
    if (!listArea) return;
    if (typeof listArea.replaceChildren === 'function') listArea.replaceChildren();
    else listArea.innerHTML = '';

    const ordersList = getOrdersData();
    const activeTab = getCurrentOrderTab();

    const grouped = (typeof Object.groupBy === 'function')
        ? Object.groupBy(ordersList, getOrderTabBucket)
        : ordersList.reduce((acc, o) => {
            const b = getOrderTabBucket(o);
            (acc[b] = acc[b] || []).push(o);
            return acc;
        }, {});

    const filteredData = grouped[activeTab] || [];

    if (filteredData.length === 0) {
        const emptyAccepted = tSafe('orders_modal.empty_accepted', 'Нет активных заказов.');
        const emptyShipped = tSafe('orders_modal.empty_shipped', 'Нет отправленных посылок.');
        const emptyCancelled = tSafe('orders_modal.empty_cancelled', 'Нет отмененных заказов.');
        const emptyMsg = activeTab === 'accepted' ? emptyAccepted :
            (activeTab === 'shipped' ? emptyShipped : emptyCancelled);
        listArea.innerHTML = `<div class="orders-tab-empty">[ ${emptyMsg} ]</div>`;
        return;
    }

    const store = getStorage();
    let reviewedOrders = store ? store.getJSON('nisha_reviewed_orders', []) : [];
    if (!Array.isArray(reviewedOrders)) reviewedOrders = [];

    const cardsHtml = filteredData.map((/** @type {any} */ order) => {
        const orderDateMs = Date.parse(order.created_at);
        const date = formatOrderDate(orderDateMs);
        const itemsHtml = (Array.isArray(order.items) ? order.items : []).map((/** @type {any} */ item) => {
            const itemImg = getOrderItemImage(item);
            const sanitizeCssFn = resolveAction('sanitizeCssMediaUrl');
            const safeImgUrl = sanitizeCssFn
                ? sanitizeCssFn(itemImg)
                : (/^https?:\/\/|^\/(?!\/)/i.test(String(itemImg || '').trim())
                    ? escAttr(String(itemImg).trim().replaceAll('\\', '%5C').replaceAll("'", '%27').replaceAll('"', '%22').replaceAll('(', '%28').replaceAll(')', '%29'))
                    : '');
            const imgStyle = safeImgUrl ? `background-image: url('${safeImgUrl}');` : '';
            const itemPrice = item.currentPrice !== undefined ? item.currentPrice : (item.price || 0);
            const openItemTitle = tSafe('orders_modal.open_item_title', 'Открыть карточку товара');
            const sizePrefix = tSafe('orders_modal.size_prefix', 'Размер:');
            return `
                    <div class="order-item-row" data-action="open-product" data-id="${escAttr(item.id)}" title="${escAttr(openItemTitle)}">
                        <div class="order-item-img" data-item-id="${escAttr(item.id)}" style="${imgStyle}">${itemImg ? '' : 'NO IMG'}</div>
                        <div class="order-item-details">
                            <div class="order-item-name">${escHtml(item.name || 'Товар')}</div>
                            <div class="order-item-meta"><span>${escHtml(sizePrefix)} ${escHtml(item.size || '—')}</span><span class="order-item-price">${fmtPrice(itemPrice)}</span></div>
                        </div>
                    </div>`;
        }).join('');

        let ttnHtml = '';
        /** @type {string[]} */
        let rawTtns = [];
        if (getOrderTabBucket(order) !== 'cancelled') {
            rawTtns = String(order.tracking_number || '')
                .split(/[,;\n\r/]+/)
                .map(t => t.trim())
                .filter(Boolean);

            if (rawTtns.length > 0) {
                const trackingLang = (typeof i18next !== 'undefined' && i18next.language === 'ru') ? 'ru' : 'uk';
                ttnHtml = rawTtns.map((ttn, idx) => {
                    const labelPrefix = rawTtns.length > 1
                        ? `${tSafe('orders_modal.parcel_prefix', 'Посылка')} #${idx + 1} ТТН:`
                        : 'ТТН:';
                    const safeTtnAttr = escAttr(ttn);
                    const safeTtnHtml = escHtml(ttn);
                    const npTrackingUrl = getNovaPoshtaTrackingUrl(ttn, trackingLang);
                    const copyTtnTitle = tSafe('orders_modal.copy_ttn_title', 'Нажмите, чтобы скопировать номер ТТН');
                    const trackNpTitle = tSafe('orders_modal.track_np_title', 'Отследить на Новой Почте');
                    const trackBtnLabel = tSafe('orders_modal.track_btn', 'ТРЕК');

                    return `<div class="order-ttn">
                             <div class="order-ttn-header">
                                 <span class="order-ttn-label">${labelPrefix}</span>
                                 <div class="order-ttn-actions">
                                     <div class="ttn-copy-btn" data-action="copy-ttn" data-ttn="${safeTtnAttr}" title="${escAttr(copyTtnTitle)}">
                                         <svg class="ttn-copy-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--accent-green)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                                             <rect x="2" y="2" width="13" height="13" rx="3.5"></rect>
                                             <path d="M7.5 7.5h8.5a3.5 3.5 0 0 1 3.5 3.5v8.5a3.5 3.5 0 0 1-3.5 3.5H7.5a3.5 3.5 0 0 1-3.5-3.5"></path>
                                         </svg>
                                         <span class="ttn-number">${safeTtnHtml}</span>
                                     </div>
                                     <a href="${npTrackingUrl}" target="_blank" rel="noopener noreferrer" class="ttn-track-link" title="${escAttr(trackNpTitle)}">
                                         <span>${escHtml(trackBtnLabel)}</span>
                                         <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>
                                     </a>
                                 </div>
                             </div>
                             ${buildOrderTrackingBarHtml(ttn, order.status)}
                             <div class="order-ttn-barcode">
                                 <svg class="barcode-svg" data-ttn="${safeTtnAttr}"></svg>
                             </div>
                           </div>`;
                }).join('');
            } else {
                const pendingText = tSafe('orders_modal.ttn_pending', 'ТТН: Ожидается генерация...');
                ttnHtml = `<div class="order-ttn order-ttn-pending"><span class="order-ttn-pending-text">${escHtml(pendingText)}</span>${buildOrderTrackingBarHtml('', order.status)}</div>`;
            }
        }

        let reviewBtnHtml = '';
        if (getOrderTabBucket(order) !== 'cancelled' && order.items && order.items.length > 0) {
            const firstItem = order.items.at(0);
            const firstItemImg = getOrderItemImage(firstItem);
            const safeName = String(firstItem.name || '');
            const isDeliveredLive = rawTtns.some((t) => resolveTrackingDisplayState(t, order.status).stage === 'delivered');
            const isDeliveredOrder = (order.status || '').toLowerCase() === 'завершен' || isDeliveredLive;
            const commentIcon = `<svg class="order-review-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true"><path d="M3 4h18v13h-6.5L12 20l-2.5-3H3V4z"></path><line x1="7" y1="8.2" x2="17" y2="8.2"></line><line x1="7" y1="11.2" x2="17" y2="11.2"></line><line x1="7" y1="14.2" x2="13.5" y2="14.2"></line></svg>`;

            if (isDeliveredOrder) {
                if (!reviewedOrders.includes(order.id)) {
                    reviewBtnHtml = `
                        <div class="order-review-slot" data-order-review-slot="${escAttr(order.id)}">
                            <button type="button" class="order-review-cta"
                                data-action="prompt-order-review" data-hover-action="review-link-hover"
                                data-order-id="${escAttr(order.id)}" data-item-name="${escAttr(safeName)}" data-item-img="${escAttr(firstItemImg)}" data-item-id="${escAttr(firstItem.id)}">
                                ${commentIcon}
                                <span>${escHtml(tSafe('orders_modal.leave_review', 'Оставить отзыв'))}</span>
                            </button>
                        </div>
                    `;
                } else {
                    reviewBtnHtml = `
                        <div class="order-review-slot order-review-done" data-order-review-slot="${escAttr(order.id)}">
                            ${escHtml(tSafe('orders_modal.review_left', '[✔] ОТЗЫВ ОСТАВЛЕН'))}
                        </div>
                    `;
                }
            } else if (!reviewedOrders.includes(order.id)) {
                reviewBtnHtml = `
                    <div class="order-review-slot" data-order-review-slot="${escAttr(order.id)}" data-review-pending="1"
                         data-item-name="${escAttr(safeName)}" data-item-img="${escAttr(firstItemImg)}" data-item-id="${escAttr(firstItem.id)}" hidden></div>
                `;
            }
        }

        const statusSlug = (order.status || '').toLowerCase().replace(/[\s_]+/g, '-');
        const ttnBlock = ttnHtml ? `<div class="order-ttns-wrapper">${ttnHtml}</div>` : '';
        const totalPrefix = tSafe('orders_modal.total_prefix', 'ИТОГО:');
        const orderPrefix = tSafe('orders_modal.order_prefix', 'ЗАКАЗ #');
        const formattedTotal = fmtPrice(order.total_sum);
        const fmtStatus = formatOrderStatus(order.status);
        const isSelected = isOrderSelected(order.id);
        const selectedClass = isSelected ? ' is-selected' : '';

        return `
            <div class="order-card${selectedClass}" data-order-id="${escAttr(order.id)}" aria-selected="${isSelected ? 'true' : 'false'}">
                <span class="order-select-corner" aria-hidden="true"></span>
                <div class="order-header">
                    <div class="order-id-wrap">
                        <span class="order-id">${escHtml(orderPrefix)}${escHtml((String(order.id || '').split('-').at(0) || '').toUpperCase())}</span>
                        ${date ? `<span class="order-date">${date}</span>` : ''}
                    </div>
                    <span class="order-status status-${escAttr(statusSlug)}" data-raw-status="${escAttr(order.status || '')}">${escHtml(fmtStatus)}</span>
                </div>
                <div class="order-items-list">${itemsHtml}</div>
                ${reviewBtnHtml}
                <div class="order-footer">
                    ${ttnBlock}
                    <div class="order-total-row">
                        <div class="order-total">${totalPrefix} ${formattedTotal}</div>
                    </div>
                </div>
            </div>`;
    }).join('');

    listArea.innerHTML = cardsHtml;

    ensureOrderImagesLoaded();
    hydrateVisibleOrderTracking().catch(() => {});

    const drawBarcodes = () => {
        const barcodeFn = (typeof window !== 'undefined' && window.JsBarcode) || (typeof JsBarcode !== 'undefined' ? JsBarcode : null);
        if (!barcodeFn) return;
        document.querySelectorAll('.barcode-svg').forEach(svg => {
            const ttn = svg.getAttribute('data-ttn');
            if (ttn) {
                try {
                    barcodeFn(svg, ttn, { format: 'CODE128', lineColor: '#000', background: 'transparent', width: 1.5, height: 50, displayValue: false });
                } catch {}
            }
        });
    };

    if ((typeof window !== 'undefined' && typeof window.JsBarcode !== 'undefined') || typeof JsBarcode !== 'undefined') {
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(drawBarcodes);
        else drawBarcodes();
    } else if (document.querySelector('.barcode-svg')) {
        import('jsbarcode').then(mod => {
            if (typeof window !== 'undefined') window.JsBarcode = mod.default || mod;
            drawBarcodes();
        }).catch(err => {
            console.warn('[JsBarcode] Local load failed, falling back to CDN:', err);
            const extScriptFn = resolveAction('loadExternalScript') || (typeof globalThis.loadExternalScript === 'function' ? globalThis.loadExternalScript : null);
            if (extScriptFn) {
                extScriptFn('https://cdn.jsdelivr.net/npm/jsbarcode@3.12.3/dist/JsBarcode.all.min.js', {
                    integrity: 'sha384-vmcSy8TM1KhZWBIKMKTR8AxbrJQCuConAolGY+42odu9ZGIzw8L8xAT/u7ul4X2U',
                    crossOrigin: 'anonymous'
                }).then(drawBarcodes).catch(() => {});
            }
        });
    }
}

export function openOrdersModal() {
    if (typeof globalThis.openModal === 'function') {
        globalThis.openModal('ordersModal');
    } else {
        const modal = document.getElementById('ordersModal');
        if (modal) {
            modal.inert = false;
            modal.removeAttribute('inert');
            modal.setAttribute('aria-hidden', 'false');
            modal.classList.add('is-open');
            modal.style.display = 'flex';
        }
        document.body.style.overflow = 'hidden';
        if (typeof globalThis.triggerModalTypewriter === 'function') {
            globalThis.triggerModalTypewriter('ordersModal');
        }
    }

    const stopLenisFn = resolveAction('stopLenis');
    if (stopLenisFn) stopLenisFn();
    else {
        const activeLenis = getLenisInstance();
        if (activeLenis) activeLenis.stop();
    }

    const guestInputGroup = document.getElementById('guestOrderInputGroup');
    const guestText = document.getElementById('guestOrderText');
    const listArea = document.getElementById('ordersListArea');

    const activeUser = getRuntimeUser();
    const activeProfile = getRuntimeProfile();
    clearOrderSelection();
    bindOrdersTabSwipe();
    bindOrdersLongPressSelection();
    syncOrdersSelectionToolbar();

    if (activeUser) {
        if (guestInputGroup) guestInputGroup.style.display = 'none';

        const displayNameFn = resolveAction('getUserDisplayName');
        const dName = displayNameFn
            ? displayNameFn(activeUser, activeProfile)
            : (activeProfile?.username || activeUser.user_metadata?.display_name || activeUser.user_metadata?.username || activeUser.user_metadata?.full_name || activeUser.user_metadata?.name || (activeUser.email ? activeUser.email.split('@').at(0) : 'User'));

        const grantedMsg = tSafe('orders_modal.access_granted', 'Доступ разрешен');
        const safeDName = escHtml(dName);
        if (guestText) guestText.innerHTML = `${grantedMsg}: <span style="color:var(--accent-green); font-weight:bold;">@${safeDName}</span>`;
        updateOrderTabCounters();
        fetchMyOrders();
    } else {
        if (guestInputGroup) guestInputGroup.style.display = 'flex';
        const guestDescMsg = tSafe('orders_modal.guest_desc', 'Введите номер телефона, указанный при заказе, чтобы отследить статус:');
        const searchPlaceholderMsg = tSafe('orders_modal.search_placeholder', 'Введите номер телефона для поиска...');
        if (guestText) guestText.innerHTML = guestDescMsg;
        if (listArea) listArea.innerHTML = `<div style="text-align:center; color:#555; font-family: monospace; padding: 30px;">${searchPlaceholderMsg}</div>`;
        updateOrderTabCounters();

        const store = getStorage();
        const lastPhone = store ? store.get('nisha_last_phone') : null;
        const phoneInput = /** @type {HTMLInputElement | null} */ (document.getElementById('ordersSearchPhone'));
        if (lastPhone && phoneInput && !phoneInput.value) {
            phoneInput.value = lastPhone;
        }
        if (phoneInput && phoneInput.value) {
            fetchMyOrders();
        }
    }
}
