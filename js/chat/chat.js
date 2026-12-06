// @ts-check

import { hasAction, invokeAction, onAppEvent, registerActions, resolveAction } from '../core/action-registry.js';
import { escapeHtmlSafe, getLenisInstance, getRuntimeSupabase, getRuntimeUser, getRuntimeCatalog, getRuntimeOpenedItem, getRuntimeFingerprint, getRuntimeSiteLang, tSafe } from '../core/runtime-env.js';
import { setAcceptedBargain, setBargainDeclined } from '../core/bargain-storage.js';
import {
    SUPPORT_MAX_LENGTH,
    selectSupportTopic,
    updateSupportCharCounter,
    collectSupportBugContext,
    openSupportModalWindow
} from './support-modal.js';

if (typeof document !== 'undefined') {
    import(/** @type {string} */ ('../../css/lazy-support-modal.css')).catch(() => {});
}

// --- СИСТЕМА ЗАПОМИНАНИЯ ПОКАЗАННЫХ ОФФЕРОВ (ЧТОБЫ НЕ НАДОЕДАТЬ ПОЛЬЗОВАТЕЛЮ) ---
const BARGAIN_SEEN_STORAGE_KEY = 'nisha_shown_bargain_popups';
const SUPPORT_REPLY_SEEN_STORAGE_KEY = 'nisha_seen_support_reply_ids';
const _shownSupportReplyIds = new Set();
/** @type {any} */
let _userSupportChannel = null;
let _supportRepliesInitialized = false;
let _supportInitRetries = 0;
const MAX_SUPPORT_INIT_RETRIES = 6;

/** @param {string} key @returns {string | null} */
function safeReadChatStorage(key) {
    try {
        const st = typeof window !== 'undefined' ? (window.storage || window.safeStorage) : null;
        if (st && typeof st.get === 'function') {
            const val = st.get(key);
            if (val !== null && val !== undefined) return String(val);
        }
        return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    } catch {
        return null;
    }
}

/** @param {string} key @param {string} val */
function safeWriteChatStorage(key, val) {
    try {
        const st = typeof window !== 'undefined' ? (window.storage || window.safeStorage) : null;
        if (st && typeof st.set === 'function') {
            st.set(key, val);
            return;
        }
        if (typeof localStorage !== 'undefined') localStorage.setItem(key, val);
    } catch {}
}

/** @param {string | number} key */
function hasSeenBargainPopup(key) {
    if (!key) return false;
    try {
        const raw = safeReadChatStorage(BARGAIN_SEEN_STORAGE_KEY);
        if (!raw) return false;
        const list = JSON.parse(raw);
        return Array.isArray(list) && list.includes(String(key));
    } catch {
        return false;
    }
}

/** @param {string | number} key */
function markBargainPopupAsSeen(key) {
    if (!key) return;
    try {
        const raw = safeReadChatStorage(BARGAIN_SEEN_STORAGE_KEY);
        const list = raw ? JSON.parse(raw) : [];
        if (!list.includes(String(key))) {
            list.push(String(key));
            if (list.length > 100) list.shift();
            safeWriteChatStorage(BARGAIN_SEEN_STORAGE_KEY, JSON.stringify(list));
        }
    } catch {}
}

/** @param {string | number} id */
function isSupportReplySeen(id) {
    if (!id) return false;
    if (_shownSupportReplyIds.has(String(id))) return true;
    try {
        const raw = safeReadChatStorage(SUPPORT_REPLY_SEEN_STORAGE_KEY);
        if (raw) {
            const list = JSON.parse(raw);
            if (Array.isArray(list) && list.includes(String(id))) return true;
        }
    } catch {}
    return false;
}

/** @param {string | number} id */
function markSupportReplyAsSeen(id) {
    if (!id) return;
    _shownSupportReplyIds.add(String(id));
    try {
        const raw = safeReadChatStorage(SUPPORT_REPLY_SEEN_STORAGE_KEY);
        const list = raw ? JSON.parse(raw) : [];
        if (!list.includes(String(id))) {
            list.push(String(id));
            if (list.length > 100) list.shift();
            safeWriteChatStorage(SUPPORT_REPLY_SEEN_STORAGE_KEY, JSON.stringify(list));
        }
    } catch {}
}


// --- МОДАЛЬНОЕ ОКНО ПРИНЯТОГО ТОРГА С ПРЯМЫМ ДОБАВЛЕНИЕМ В КОРЗИНУ ---
/** @param {import('../core/types.js').NishaBargainPayload} bargainData @param {(() => void) | undefined} [onDismiss] */
function showBargainAcceptedModal(bargainData, onDismiss) {
    if (!bargainData) return;

    const offerKey = String(bargainData.bargainId || ('accepted_' + bargainData.itemId + '_' + bargainData.acceptedPrice));
    if (hasSeenBargainPopup(offerKey)) {
        if (typeof onDismiss === 'function') onDismiss();
        return;
    }

    const checkFeed = () => {
        if (typeof globalThis.isUserInProductFeed === 'function') return globalThis.isUserInProductFeed();
        const feedFn = resolveAction('isUserInProductFeed'); if (feedFn) return feedFn();
        return true;
    };

    if (!checkFeed()) {
        if (typeof queueBargainNotification === 'function') {
            queueBargainNotification('BARGAIN_ACCEPTED', bargainData, onDismiss);
        } else {
            window.pendingBargainNotification = { type: 'BARGAIN_ACCEPTED', data: bargainData, markAsRead: onDismiss };
        }
        return;
    }

    markBargainPopupAsSeen(offerKey);
    syncBargainPopupSeenToServer(bargainData);

    document.querySelectorAll('.bargain-broadcast-overlay, .terminal-modal-overlay').forEach(el => el.remove());

    const t = (/** @type {string} */ k, /** @type {string | Record<string, any>} */ def) => tSafe(k, def);
    const escHtml = (/** @type {unknown} */ s) => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
    const safeUrl = (/** @type {unknown} */ u) => {
        const str = String(u || '').trim();
        return /^https?:\/\/|^\/(?!\/)/i.test(str) ? escHtml(str) : '';
    };

    const titleText = t('product.offer_accepted_title', 'ВАША ЦІНА ПРИЙНЯТА!');
    const descText = t('product.offer_accepted_text', 'Ваша пропозиція прийнята на суму');
    const buyBtnText = t('product.offer_buy_btn', 'В КОШИК');
    const currencyText = (typeof globalThis.getCurrency === 'function' ? globalThis.getCurrency() : tSafe('currency', 'грн')).trim();

    // 1. Сохраняем состояние принятого торга для текущего товара
    if (bargainData.itemId !== undefined && bargainData.itemId !== null) {
        setAcceptedBargain(bargainData.itemId, bargainData);
    }

    // 2. Обновляем кнопку предложения цены и цену на карточке товара, если открыт именно этот товар
    const activeItem = getRuntimeOpenedItem();
    if (activeItem && String(activeItem.id) === String(bargainData.itemId)) {
        const offerPriceBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('modalOfferPriceBtn'));
        if (offerPriceBtn) {
            const acceptedBtnText = t('product.offer_accepted_btn', 'ПРОПОЗИЦІЮ ПРИЙНЯТО ✓');
            offerPriceBtn.textContent = acceptedBtnText;
            offerPriceBtn.style.borderColor = 'var(--accent-yellow, #ffd700)';
            offerPriceBtn.style.color = 'var(--accent-yellow, #ffd700)';
            offerPriceBtn.style.boxShadow = 'none';
            offerPriceBtn.style.pointerEvents = 'none';
            offerPriceBtn.style.cursor = 'default';
            offerPriceBtn.disabled = true;
        }
        const priceEl = document.getElementById('modalItemPrice') || document.getElementById('modalPrice');
        if (priceEl) {
            const origFmt = (typeof globalThis.formatPrice === 'function')
                ? escHtml(globalThis.formatPrice(bargainData.originalPrice || activeItem.price))
                : `${escHtml(bargainData.originalPrice || activeItem.price)} ${escHtml(currencyText)}`;
            const accFmt = (typeof globalThis.formatPrice === 'function')
                ? escHtml(globalThis.formatPrice(bargainData.acceptedPrice))
                : `${escHtml(bargainData.acceptedPrice)} ${escHtml(currencyText)}`;
            priceEl.innerHTML = `<span style="text-decoration: line-through; color: #777; font-size: 0.75em; margin-right: 8px;">${origFmt}</span><span style="color: var(--accent-yellow, #ffd700); font-weight: bold;">${accFmt}</span>`;
        }
    }

    // Реактивно обновляем карточку товара прямо в ленте каталога
    const updateCardFn = resolveAction('updateCardDOM');
    if (updateCardFn) {
        const all = getRuntimeCatalog();
        const match = all.find(i => String(i.id) === String(bargainData.itemId));
        if (match) updateCardFn(match);
    }

    const overlay = document.createElement('div');
    overlay.className = 'bargain-broadcast-overlay terminal-modal-overlay';
    invokeAction('playNotifySound', { kind: 'broadcast' });
    // Прозрачный фон без затемнения сайта и запрет скролла страницы
    overlay.style.cssText = "position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: transparent !important; backdrop-filter: none !important; -webkit-backdrop-filter: none !important; z-index: 10001; display: flex; justify-content: center; align-items: center; padding: 15px; box-sizing: border-box; touch-action: none; overscroll-behavior: contain;";

    // Блокируем скролл ленты товаров, пока открыт броадкаст
    document.body.style.overflow = 'hidden';
    if (hasAction('stopLenis')) {
        invokeAction('stopLenis');
    } else {
        const activeLenisStop = getLenisInstance();
        if (activeLenisStop && typeof activeLenisStop.stop === 'function') {
            activeLenisStop.stop();
        }
    }

    const safeName = escHtml(bargainData.itemName || 'Товар');
    const safeImg = bargainData.itemImage ? safeUrl(bargainData.itemImage) : '';
    const formattedBargainPrice = (typeof globalThis.formatPrice === 'function' && bargainData.acceptedPrice)
        ? escHtml(globalThis.formatPrice(bargainData.acceptedPrice))
        : `${escHtml(bargainData.acceptedPrice || '')} ${escHtml(currencyText)}`;

    overlay.innerHTML = `
        <div class="success-terminal-box" style="max-width: 420px; width: 90%; background: #0a0a0a; border: 1px solid #333; box-shadow: 0 15px 50px rgba(0, 0, 0, 0.85); padding: 30px 24px; text-align: center;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px;">
                <div class="success-title" style="color: var(--accent-green, #00ff66); font-family: var(--font-mono); font-size: 16px; font-weight: 700; margin: 0; letter-spacing: 0.5px; text-transform: uppercase;">${escHtml(titleText)}</div>
                <button class="close-bargain-x-btn" aria-label="Close" style="background: none; border: none; color: var(--accent-red, #ff3333); font-family: var(--font-mono); font-size: 18px; font-weight: bold; cursor: pointer; padding: 2px 6px; line-height: 1; transition: transform 0.15s ease, opacity 0.15s ease;">✕</button>
            </div>
            <div class="success-divider" style="margin-bottom: 18px;"></div>

            ${safeImg ? `
            <div style="display: flex; justify-content: center; margin-bottom: 14px;">
                <img src="${safeImg}" alt="${safeName}" class="bargain-broadcast-img" style="width: 140px; height: 140px; aspect-ratio: 1/1; object-fit: cover; border: 1px solid #333; cursor: pointer; display: block; transition: transform 0.15s ease, border-color 0.15s ease;">
            </div>
            ` : ''}

            <div style="font-family: var(--font-mono); font-size: 14px; font-weight: 700; color: #fff; margin-bottom: 8px; text-transform: uppercase; letter-spacing: 0.5px;">${safeName}</div>
            <div style="font-family: var(--font-main); font-size: 14px; color: #ddd; line-height: 1.6; margin-bottom: 22px;">
                ${escHtml(descText)}: <b style="color: var(--accent-green, #00ff66); font-size: 16px; font-family: var(--font-mono);"><span class="bargain-price-val">${formattedBargainPrice}</span></b>
            </div>

            <button class="buy-tg-btn cart-add btn-target bargain-add-cart-btn" style="width: 100%; min-height: 52px; font-size: 16px; text-transform: uppercase; font-family: var(--font-main); font-weight: bold;">
                ${escHtml(buyBtnText)}
            </button>
        </div>
    `;

    document.body.appendChild(overlay);
    if (typeof globalThis.triggerHaptic === 'function') globalThis.triggerHaptic('success');

    const modalCtrl = new AbortController();
    const closeOverlay = () => {
        modalCtrl.abort();
        overlay.remove();

        // Разблокируем скролл страницы, если другие модальные окна не открыты
        const anyModalOpen = Boolean(
            document.querySelector('.modal-overlay.is-open, .modal-overlay[style*="display: flex"]:not(.closing), .modal-overlay[style*="display: block"]:not(.closing)') ||
            document.querySelector('.terminal-modal-overlay:not(.bargain-broadcast-overlay)') ||
            document.querySelector('.cart-panel.dropdown-open')
        );
        if (!anyModalOpen) {
            document.body.style.overflow = '';
            if (hasAction('startLenis')) {
                invokeAction('startLenis');
            } else {
                const activeLenisStart = getLenisInstance();
                if (activeLenisStart && typeof activeLenisStart.start === 'function') {
                    activeLenisStart.start();
                }
            }
        }

        if (typeof onDismiss === 'function') onDismiss();
        setTimeout(() => {
            if (typeof checkPendingBargainNotification === 'function') {
                checkPendingBargainNotification();
            }
        }, 150);
    };

    overlay.addEventListener('touchmove', (e) => {
        const target = /** @type {Element | null} */ (e.target);
        if (!target || !target.closest('.success-terminal-box')) e.preventDefault();
    }, { passive: false, signal: modalCtrl.signal });
    overlay.addEventListener('wheel', (e) => {
        const target = /** @type {Element | null} */ (e.target);
        if (!target || !target.closest('.success-terminal-box')) e.preventDefault();
    }, { passive: false, signal: modalCtrl.signal });

    const addBtn = overlay.querySelector('.bargain-add-cart-btn');
    const closeXBtn = /** @type {HTMLElement | null} */ (overlay.querySelector('.close-bargain-x-btn'));
    const imgEl = overlay.querySelector('.bargain-broadcast-img');

    if (imgEl) {
        imgEl.addEventListener('click', () => {
            closeOverlay();
            const openByIdFn = resolveAction('openProductModalById');
            const openModalFn = resolveAction('openProductModal');
            if (openByIdFn) {
                openByIdFn(bargainData.itemId);
            } else if (openModalFn) {
                const all = getRuntimeCatalog();
                const found = all.find(i => String(i.id) === String(bargainData.itemId));
                if (found) openModalFn(found);
            }
        }, { signal: modalCtrl.signal });
    }

    if (addBtn) {
        addBtn.addEventListener('click', async () => {
            const addToCartFn = resolveAction('addToCartById');
            let added = true;
            if (addToCartFn) {
                added = await addToCartFn(bargainData.itemId, bargainData.acceptedPrice);
            }
            if (added !== false) {
                if (typeof globalThis.triggerHaptic === 'function') globalThis.triggerHaptic('success');
                invokeAction('openCart');
            }
            closeOverlay();
        }, { signal: modalCtrl.signal });
    }

    if (closeXBtn) {
        closeXBtn.addEventListener('mouseenter', () => { closeXBtn.style.opacity = '0.75'; closeXBtn.style.transform = 'scale(1.15)'; });
        closeXBtn.addEventListener('mouseleave', () => { closeXBtn.style.opacity = '1'; closeXBtn.style.transform = 'scale(1)'; });
        closeXBtn.addEventListener('click', closeOverlay, { signal: modalCtrl.signal });
    }
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closeOverlay();
    }, { signal: modalCtrl.signal });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeOverlay();
    }, { signal: modalCtrl.signal });
}

// Кросс-девайс синхронизация: помечаем попап как просмотренный на сервере, чтобы он больше не всплывал на других устройствах (ПК <-> Смартфон)
/** @param {any} bargainData */
async function syncBargainPopupSeenToServer(bargainData) {
    if (!bargainData) return;
    const offerKey = String(bargainData.bargainId || ('accepted_' + bargainData.itemId + '_' + bargainData.acceptedPrice));
    markBargainPopupAsSeen(offerKey);

    const escapeIlikeVal = (/** @type {any} */ v) => String(v || '').replace(/[\\%_"]/g, '');

    try {
        const globalGetSupabase = /** @type {any} */ (globalThis).getSupabase;
        const activeSb = (typeof globalGetSupabase === 'function' ? globalGetSupabase() : null) || window.supabaseClient;
        const activeFp = getRuntimeFingerprint();
        const currentUid = (window.currentUser && window.currentUser.id) ? String(window.currentUser.id) : null;
        const ownerIds = [activeFp, currentUid ? `user_${currentUid}` : null].filter(Boolean);
        if (activeSb && ownerIds.length > 0) {
            const safeBargainId = escapeIlikeVal(bargainData.bargainId);
            const safeItemId = escapeIlikeVal(bargainData.itemId);
            if (safeBargainId) {
                Promise.resolve(
                    activeSb.from('support_replies')
                        .update({ is_read: true })
                        .in('client_id', ownerIds)
                        .ilike('answer_text', `%"bargainId":"${safeBargainId}"%`)
                ).catch(() => {});
            }
            if (safeItemId) {
                Promise.resolve(
                    activeSb.from('support_replies')
                        .update({ is_read: true })
                        .in('client_id', ownerIds)
                        .ilike('answer_text', `%"itemId":"${safeItemId}"%`)
                ).catch(() => {});
            }
        }
    } catch {}

    try {
        const seenClientId = getRuntimeFingerprint() || '';
        const seenPayload = {
            ...(bargainData.bargainId ? { bargainId: bargainData.bargainId } : {}),
            ...(bargainData.itemId ? { itemId: bargainData.itemId } : {}),
            ...(seenClientId ? { clientId: seenClientId } : {})
        };
        if (window.apiClient && typeof window.apiClient.post === 'function') {
            window.apiClient.post('/api/bargains/seen', seenPayload, { retries: 1, timeout: 8000 }).catch(() => {});
        } else {
            const backendUrl = (window.apiClient && typeof window.apiClient.getBaseUrl === 'function')
                ? window.apiClient.getBaseUrl()
                : ((window.ENV && window.ENV.API_BASE_URL) || window.BACKEND_URL || 'https://nisha-api.onrender.com');
            fetch(`${backendUrl}/api/bargains/seen`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal: (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') ? AbortSignal.timeout(6000) : undefined,
                body: JSON.stringify(seenPayload)
            }).catch(() => {});
        }
    } catch {}
}

window.pendingBargainNotifications = window.pendingBargainNotifications || [];

/** @param {any} type @param {any} data @param {any} markAsRead */
function queueBargainNotification(type, data, markAsRead) {
    window.pendingBargainNotifications = window.pendingBargainNotifications || [];
    window.pendingBargainNotifications.push({ type, data, markAsRead });
    window.pendingBargainNotification = window.pendingBargainNotifications[0];
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
        window.dispatchEvent(new CustomEvent('nisha:pending-notification'));
    }
}
window.queueBargainNotification = queueBargainNotification;

function checkPendingBargainNotification() {
    if (!window.pendingBargainNotifications || window.pendingBargainNotifications.length === 0) {
        if (window.pendingBargainNotification) {
            window.pendingBargainNotifications = [window.pendingBargainNotification];
        } else {
            return;
        }
    }

    const checkFeed = () => {
        if (typeof globalThis.isUserInProductFeed === 'function') return globalThis.isUserInProductFeed();
        const feedFn = resolveAction('isUserInProductFeed'); if (feedFn) return feedFn();
        return true;
    };

    if (!checkFeed()) return;

    const notif = window.pendingBargainNotifications.shift();
    window.pendingBargainNotification = window.pendingBargainNotifications[0] || null;
    if (!notif) return;

    if (notif.type === 'BARGAIN_ACCEPTED') {
        const offerKey = String(notif.data.bargainId || ('accepted_' + notif.data.itemId + '_' + notif.data.acceptedPrice));
        if (hasSeenBargainPopup(offerKey) || notif.data.seen_popup) {
            if (typeof notif.markAsRead === 'function') notif.markAsRead();
            setTimeout(checkPendingBargainNotification, 100);
            return;
        }
        showBargainAcceptedModal(notif.data, () => {
            if (typeof notif.markAsRead === 'function') notif.markAsRead();
            setTimeout(checkPendingBargainNotification, 200);
        });
    } else if (notif.type === 'BARGAIN_DECLINED') {
        const t = (/** @type {string} */ k, /** @type {any} */ def) => tSafe(k, def);
        const declMsg = t('product.offer_declined_toast', 'Продавець відхилив пропозицію ціни на товар.');
        if (typeof globalThis.showToast === 'function') globalThis.showToast(declMsg, 'info');
        if (typeof notif.markAsRead === 'function') notif.markAsRead();
        if (window.pendingBargainNotifications.length > 0) {
            setTimeout(checkPendingBargainNotification, 200);
        }
    }
}
window.checkPendingBargainNotification = checkPendingBargainNotification;

/** @param {any} r @param {any} sbClient */
function handleIncomingSupportReply(r, sbClient) {
    if (!r) return;
    if (r.id && isSupportReplySeen(r.id)) return;
    if (r.id) markSupportReplyAsSeen(r.id);

    const markAsRead = () => {
        if (r.id && sbClient) {
            Promise.resolve(sbClient.from('support_replies').update({ is_read: true }).eq('id', r.id)).catch(() => {});
        }
    };

    let parsed = null;
    if (typeof r.answer_text === 'string' && r.answer_text.trim().startsWith('{')) {
        try {
            parsed = JSON.parse(r.answer_text);
        } catch {}
    }

    if (parsed && parsed.type === 'BARGAIN_ACCEPTED') {
        setAcceptedBargain(parsed.itemId, parsed);

        const t = (/** @type {string} */ k, /** @type {any} */ def) => tSafe(k, def);

        const activeItem = getRuntimeOpenedItem();
        if (activeItem && String(activeItem.id) === String(parsed.itemId)) {
            const offerPriceBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('modalOfferPriceBtn'));
            if (offerPriceBtn) {
                const acceptedBtnText = t('product.offer_accepted_btn', 'ПРОПОЗИЦІЮ ПРИЙНЯТО ✓');
                offerPriceBtn.textContent = acceptedBtnText;
                offerPriceBtn.style.borderColor = 'var(--accent-yellow, #ffd700)';
                offerPriceBtn.style.color = 'var(--accent-yellow, #ffd700)';
                offerPriceBtn.style.boxShadow = 'none';
                offerPriceBtn.style.pointerEvents = 'none';
                offerPriceBtn.style.cursor = 'default';
                offerPriceBtn.disabled = true;
            }
            const priceEl = document.getElementById('modalItemPrice') || document.getElementById('modalPrice');
            if (priceEl) {
                const curr = (typeof globalThis.getCurrency === 'function' ? globalThis.getCurrency() : tSafe('currency', 'грн')).trim();
                const origFmt = (typeof globalThis.formatPrice === 'function')
                    ? escapeHtmlSafe(globalThis.formatPrice(parsed.originalPrice || activeItem.price))
                    : `${escapeHtmlSafe(parsed.originalPrice || activeItem.price)} ${escapeHtmlSafe(curr)}`;
                const accFmt = (typeof globalThis.formatPrice === 'function')
                    ? escapeHtmlSafe(globalThis.formatPrice(parsed.acceptedPrice))
                    : `${escapeHtmlSafe(parsed.acceptedPrice)} ${escapeHtmlSafe(curr)}`;
                priceEl.innerHTML = `<span style="text-decoration: line-through; color: #777; font-size: 0.75em; margin-right: 8px;">${origFmt}</span><span style="color: var(--accent-yellow, #ffd700); font-weight: bold;">${accFmt}</span>`;
            }
        }

        const updateCardFn = resolveAction('updateCardDOM');
        if (updateCardFn) {
            const all = getRuntimeCatalog();
            const match = all.find(i => i && String(i.id) === String(parsed.itemId));
            if (match) updateCardFn(match);
        }

        try {
            const getCartFn = resolveAction('getActiveCart') || (typeof globalThis.getActiveCart === 'function' ? globalThis.getActiveCart : null);
            const activeCart = getCartFn ? getCartFn() : null;
            if (Array.isArray(activeCart)) {
                const cartItem = activeCart.find(ci => ci && String(ci.id) === String(parsed.itemId));
                if (cartItem && Number(cartItem.price) !== Number(parsed.acceptedPrice)) {
                    cartItem.originalPrice = Number(parsed.originalPrice || cartItem.originalPrice || cartItem.price);
                    cartItem.price = Number(parsed.acceptedPrice);
                    cartItem.bargainPrice = Number(parsed.acceptedPrice);
                    const globalSetCart = /** @type {any} */ (globalThis).setActiveCart;
                    const setCartFn = resolveAction('setActiveCart') || (typeof globalSetCart === 'function' ? globalSetCart : null);
                    if (setCartFn) setCartFn(activeCart);
                    const updCartFn = resolveAction('updateCartUI') || (typeof globalThis.updateCartUI === 'function' ? globalThis.updateCartUI : null);
                    if (updCartFn) updCartFn();
                }
            }
        } catch {}

        const offerKey = String(parsed.bargainId || ('accepted_' + parsed.itemId + '_' + parsed.acceptedPrice));
        if (hasSeenBargainPopup(offerKey) || parsed.seen_popup) {
            markAsRead();
            return;
        }

        const checkFeed = () => {
            if (typeof globalThis.isUserInProductFeed === 'function') return globalThis.isUserInProductFeed();
            const feedFn = resolveAction('isUserInProductFeed'); if (feedFn) return feedFn();
            return true;
        };

        if (checkFeed()) {
            showBargainAcceptedModal(parsed, markAsRead);
        } else {
            queueBargainNotification('BARGAIN_ACCEPTED', parsed, markAsRead);
        }
        return;
    }

    if (parsed && parsed.type === 'BARGAIN_DECLINED') {
        setBargainDeclined(parsed.itemId);

        const t = (/** @type {string} */ k, /** @type {any} */ def) => tSafe(k, def);

        const activeItem = getRuntimeOpenedItem();
        if (activeItem && String(activeItem.id) === String(parsed.itemId)) {
            const offerPriceBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('modalOfferPriceBtn'));
            if (offerPriceBtn) {
                const declinedBtnText = t('product.offer_declined_btn', 'ПРОПОЗИЦІЮ ВІДХИЛЕНО');
                offerPriceBtn.textContent = declinedBtnText;
                offerPriceBtn.style.borderColor = 'var(--accent-red, #ff3333)';
                offerPriceBtn.style.color = 'var(--accent-red, #ff3333)';
                offerPriceBtn.style.boxShadow = 'none';
                offerPriceBtn.style.pointerEvents = 'none';
                offerPriceBtn.style.cursor = 'default';
                offerPriceBtn.disabled = true;
            }
        }

        const checkFeed = () => {
            if (typeof globalThis.isUserInProductFeed === 'function') return globalThis.isUserInProductFeed();
            const feedFn = resolveAction('isUserInProductFeed'); if (feedFn) return feedFn();
            return true;
        };

        if (checkFeed()) {
            const declMsg = t('product.offer_declined_toast', 'Продавець відхилив пропозицію ціни на товар.');
            if (typeof globalThis.showToast === 'function') globalThis.showToast(declMsg, 'info');
            markAsRead();
        } else {
            queueBargainNotification('BARGAIN_DECLINED', parsed, markAsRead);
        }
        return;
    }

    const escFn = resolveAction('escapeHtml');
    const rawAns = String(r.answer_text ?? '');
    const safeAnswer = (typeof DOMPurify !== 'undefined' && typeof DOMPurify.sanitize === 'function')
        ? DOMPurify.sanitize(rawAns, { ALLOW_DATA_ATTR: false })
        : (escFn ? escFn(rawAns) : rawAns.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;'));
    const replyTitle = tSafe('support.reply_title', 'Ответ от Поддержки:');
    const replyReadBtn = tSafe('support.reply_btn_read', '[ ПРОЧИТАНО ]');
    invokeAction('playSound', 'balloon', { kind: 'broadcast' });
    globalThis.showTerminalModal('INCOMING_MESSAGE.SYS', `<b>${replyTitle}</b><br><br>${safeAnswer}`, replyReadBtn, markAsRead);
}

// ==========================================
// NISHA CHAT & SUPPORT MODULE (SUPPORT_TICKET.EXE & Realtime)
// ==========================================

// 2. Быстрая отправка тикета поддержки в фоне
async function submitSupportTicket() {
    const input = /** @type {HTMLTextAreaElement | HTMLInputElement | null} */ (document.getElementById('supportInput'));
    const btn = document.getElementById('btnSubmitSupport');
    if (!input || !btn) return;

    let message = input.value.trim();

    if (message.length < 5) {
        const minLenMsg = tSafe('support.min_len', 'Опиши проблему подробнее (минимум 5 символов)');
        globalThis.showToast(minLenMsg, 'error');
        if (typeof globalThis.triggerHaptic === 'function') globalThis.triggerHaptic('error');
        return;
    }
    if (message.length > SUPPORT_MAX_LENGTH) {
        const truncFn = resolveAction('safeTruncateText');
        message = truncFn ? truncFn(message, SUPPORT_MAX_LENGTH) : message.slice(0, SUPPORT_MAX_LENGTH);
    }

    btn.style.pointerEvents = 'none';
    btn.textContent = tSafe('support.sending', '[ ОТПРАВКА... ]');

    // Отправляем исходный текст: сервер сам экранирует его для Telegram (escapeHtml), а DOMPurify до отправки
    // портил символы < и & в обращениях, не добавляя защиты
    const safeText = message;

    const activeUser = getRuntimeUser();
    const userContact = activeUser ? (activeUser.email || activeUser.phone || 'Аноним') : 'Гость';
    const activeFingerprint = getRuntimeFingerprint() || ('guest_' + Date.now());
    const activeChip = document.querySelector('#supportTopicChips .support-topic-chip.active');
    const selectedTopic = activeChip ? (activeChip.getAttribute('data-topic') || '') : '';
    const bugMeta = selectedTopic === 'БАГ' ? collectSupportBugContext() : null;

    // Отправляем запрос на сервер в фоне с авто-повтором при сбое сети
    window.apiClient.post('/api/support', {
        contact: userContact,
        message: safeText,
        clientId: activeFingerprint,
        topic: selectedTopic,
        lang: getRuntimeSiteLang(),
        ...(bugMeta ? { meta: bugMeta } : {})
    }, { timeout: 10000, retries: 2 }).catch((/** @type {any} */ e) => console.warn('[SUPPORT] Фоновая отправка не удалась:', e));

    // Моментальный отклик интерфейса
    if (typeof globalThis.triggerHaptic === 'function') globalThis.triggerHaptic('success');
    const successMsg = tSafe('support.success_sent', 'Сообщение успешно доставлено админу!');
    globalThis.showToast(successMsg, 'success');
    
    if (typeof globalThis.closeModal === 'function') {
        globalThis.closeModal('supportModal');
    } else if (typeof globalThis.executeCloseModal === 'function') {
        globalThis.executeCloseModal('supportModal');
    }

    // Возвращаем кнопку в исходное состояние
    setTimeout(() => {
        btn.style.pointerEvents = 'auto';
        btn.textContent = tSafe('support.submit', 'ОТПРАВИТЬ СИГНАЛ');
        input.value = '';
        updateSupportCharCounter();
    }, 500);
}

// 3. Система личных ответов от поддержки (Realtime + Offline)
/** @param {...any} args */
function debugChatLog(...args) {
    if (typeof window !== 'undefined' && window.__NISHA_DEBUG__) {
        /* eslint-disable-next-line no-console */
        console.log(...args);
    }
}

let _lastSupportRepliesCheckAt = 0;

function checkUnreadSupportReplies(force = false) {
    const activeSb = getRuntimeSupabase();
    const activeFp = getRuntimeFingerprint();
    const currentUid = (window.currentUser && window.currentUser.id) ? String(window.currentUser.id) : null;
    if (!activeSb || (!activeFp && !currentUid)) return;

    const now = Date.now();
    if (!force && (now - _lastSupportRepliesCheckAt < 5000)) return;
    _lastSupportRepliesCheckAt = now;


    /** @param {import('../core/types.js').NishaSupportReply[] | null} replies */
    const processReplies = (replies) => {
        if (replies && replies.length > 0) {
            debugChatLog(`[СИСТЕМА ОТВЕТОВ] Найдено ${replies.length} новых сообщений!`);
            replies.forEach((r) => handleIncomingSupportReply(r, activeSb));
        }
    };

    if (activeFp) {
        Promise.resolve(
            activeSb.from('support_replies')
                .select('id, answer_text')
                .eq('client_id', activeFp)
                .eq('is_read', false)
        ).then((/** @type {any} */ { data: replies, error: replErr }) => {
            if (!replErr) processReplies(replies);
        }).catch(() => {});
    }

    if (currentUid) {
        Promise.resolve(
            activeSb.from('support_replies')
                .select('id, answer_text')
                .eq('client_id', `user_${currentUid}`)
                .eq('is_read', false)
        ).then((/** @type {any} */ { data: userReplies, error: uErr }) => {
            if (!uErr) processReplies(userReplies);
        }).catch(() => {});
    }
}

/** @type {string | null} */
let _userSupportChannelUserId = null;

function unsubscribeUserRealtime() {
    const activeSb = getRuntimeSupabase();
    if (_userSupportChannel && activeSb && typeof activeSb.removeChannel === 'function') {
        try { activeSb.removeChannel(_userSupportChannel); } catch {}
    }
    _userSupportChannel = null;
    _userSupportChannelUserId = null;
}
window.unsubscribeUserRealtime = unsubscribeUserRealtime;

/** @param {string | number} userId */
function subscribeUserRealtime(userId) {
    const activeSb = getRuntimeSupabase();
    const uid = String(userId || '');
    if (!uid || !activeSb) return;
    if (_userSupportChannel && _userSupportChannelUserId === uid) {
        const st = _userSupportChannel.state;
        if (!st || st === 'joined' || st === 'joining') return;
    }
    const channelName = `support-replies-user-${uid}`;
    if (_userSupportChannel) {
        try { activeSb.removeChannel(_userSupportChannel); } catch {}
    }
    _userSupportChannelUserId = uid;
    _userSupportChannel = activeSb.channel(channelName)
        .on('postgres_changes', {
            event: 'INSERT',
            schema: 'public',
            table: 'support_replies',
            filter: `client_id=eq.user_${uid}`
        }, (/** @type {any} */ payload) => {
            debugChatLog('[СИСТЕМА ОТВЕТОВ] Пришло новое сообщение (user) Online:', payload.new);
            handleIncomingSupportReply(payload.new, activeSb);
        })
        .subscribe();
}
window.subscribeUserRealtime = subscribeUserRealtime;

function initSupportRepliesSystem() {
    if (_supportRepliesInitialized) return;
    const sb = getRuntimeSupabase();
    const fingerprint = getRuntimeFingerprint();

    if (!sb || !fingerprint) {
        // Ожидаем событие готовности рантайма (с ограниченным резервным backoff при ленивой загрузке)
        if (_supportInitRetries < MAX_SUPPORT_INIT_RETRIES) {
            _supportInitRetries += 1;
            setTimeout(initSupportRepliesSystem, 500 * _supportInitRetries);
        }
        return;
    }
    _supportRepliesInitialized = true;
    _supportInitRetries = 0;

    debugChatLog('[СИСТЕМА ОТВЕТОВ] Инициализация... Мой ID:', fingerprint);

    try {
        // 1. Проверяем пропущенные сообщения (Offline)
        checkUnreadSupportReplies();

        // Проверяем при возвращении пользователя во вкладку
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) {
                checkUnreadSupportReplies();
                invokeAction('syncUserBargains');
            }
        });

        // 2. Слушаем новые сообщения в реальном времени (Realtime Online)
        debugChatLog('[СИСТЕМА ОТВЕТОВ] Подписка на Realtime включена.');
        sb.channel('support-replies-channel')
            .on('postgres_changes', { 
                event: 'INSERT', 
                schema: 'public', 
                table: 'support_replies', 
                filter: `client_id=eq.${fingerprint}` 
            }, (/** @type {any} */ payload) => {
                debugChatLog('[СИСТЕМА ОТВЕТОВ] Пришло новое сообщение Online:', payload.new);
                handleIncomingSupportReply(payload.new, sb);
            })
            .subscribe((/** @type {any} */ status) => {
                if (status === 'SUBSCRIBED') {
                    debugChatLog('[СИСТЕМА ОТВЕТОВ] Успешно подключен к каналу!');
                }
            });

        if (window.currentUser && window.currentUser.id) {
            subscribeUserRealtime(window.currentUser.id);
        }
    } catch(e) {
        console.error('[СИСТЕМА ОТВЕТОВ] Глобальная ошибка:', e);
    }
}

registerActions({
    showBargainAcceptedModal,
    syncBargainPopupSeenToServer,
    queueBargainNotification,
    checkPendingBargainNotification,
    openSupportModalWindow,
    selectSupportTopic,
    submitSupportTicket,
    checkUnreadSupportReplies,
    subscribeUserRealtime,
    initSupportRepliesSystem
});

onAppEvent('nisha:runtime-ready', () => {
    if (!_supportRepliesInitialized) {
        initSupportRepliesSystem();
    }
});

// Автозапуск системы ответов после старта (событийно или в idle-окне при ленивой подгрузке)
if (getRuntimeSupabase() && getRuntimeFingerprint()) {
    initSupportRepliesSystem();
} else if (document.readyState === 'complete') {
    if (typeof requestIdleCallback === 'function') {
        requestIdleCallback(() => initSupportRepliesSystem(), { timeout: 1500 });
    } else {
        setTimeout(initSupportRepliesSystem, 500);
    }
} else {
    window.addEventListener('load', () => {
        initSupportRepliesSystem();
    }, { once: true });
}
