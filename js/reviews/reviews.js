// @ts-check
// ==========================================
// NISHA REVIEWS MODULE (REVIEWS.TXT / EXE)
// ==========================================

import { hasAction, invokeAction, registerActions, resolveAction } from '../core/action-registry.js';
import {
    escapeAttrSafe,
    escapeHtmlSafe,
    getRuntimeProfile,
    getRuntimeStorage,
    getRuntimeSupabase,
    getRuntimeUser,
    tSafe
} from '../core/runtime-env.js';
import { bindPhotoSwipeBackGesture } from '../ui/back-gesture.js';
import { formatReviewAuthor } from './review-author.js';
import { closeReviewDetail, openReviewDetail } from './review-detail.js';

const _failedReviewImages = new Set();

/** Отзывы в том порядке, в каком они нарисованы (для окна полного отзыва). @type {any[]} */
let _renderedReviews = [];

/**
 * Окно полного отзыва для карточки.
 * @param {HTMLElement} card
 */
function openReviewCardDetail(card) {
    const rev = _renderedReviews[Number(card.getAttribute('data-review-idx'))];
    if (!rev) return;
    const sanitizeFn = resolveAction('sanitizeText');
    const escAttrFn = resolveAction('escapeAttr');
    /** @param {any} v */
    const escText = (v) => (sanitizeFn ? sanitizeFn(v) : escapeHtmlSafe(v));
    /** @param {any} v */
    const escAttr = (v) => (escAttrFn ? escAttrFn(v) : escapeAttrSafe(v));

    const revDateMs = Date.parse(rev.created_at);
    const author = formatReviewAuthor(rev.user_name) || tSafe('reviews_modal.author_fallback', 'Покупатель');
    const revImg = rev.item_image ? sanitizeSafeReviewMediaUrl(toCDN(rev.item_image)) : '';
    openReviewDetail({
        authorHtml: escText(author),
        dateText: escText(Number.isFinite(revDateMs) ? reviewDateFormatter.format(revDateMs) : ''),
        textHtml: escText(String(rev.text || '').trim()),
        imgSrc: revImg && !_failedReviewImages.has(revImg) ? escAttr(revImg) : '',
        zoomTitle: escAttr(tSafe('reviews_modal.zoom_photo_title', 'Увеличить фото')),
        closeLabel: escAttr(tSafe('common.close', 'Закрыть'))
    }, card, /** @type {HTMLElement | null} */ (card.closest('.modal-overlay')));
}

/**
 * Клик (или Enter/пробел) по карточке открывает отзыв целиком.
 * Имя-ссылка на товар и миниатюра работают как раньше.
 * @param {HTMLElement} container
 */
function bindReviewCardDetail(container) {
    if (container.dataset.reviewDetailBound === '1') return;
    container.dataset.reviewDetailBound = '1';
    // Окно отзывов закрылось (кнопкой «назад», жестом и т.п.) — убираем и окно отзыва
    const modal = container.closest('.modal-overlay');
    if (modal && typeof MutationObserver === 'function') {
        new MutationObserver(() => {
            if (!modal.classList.contains('is-open')) closeReviewDetail();
        }).observe(modal, { attributes: true, attributeFilter: ['class'] });
    }
    container.addEventListener('click', (e) => {
        const target = /** @type {Element | null} */ (e.target);
        if (!target || typeof target.closest !== 'function') return;
        if (target.closest('[data-action]')) return;
        const card = /** @type {HTMLElement | null} */ (target.closest('.review-card-ui[data-review-idx]'));
        if (!card) return;
        // Человек выделял текст мышью — окно не открываем
        const sel = typeof window.getSelection === 'function' ? window.getSelection() : null;
        if (sel && !sel.isCollapsed && sel.anchorNode && card.contains(sel.anchorNode)) return;
        openReviewCardDetail(card);
    });
    container.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const target = /** @type {Element | null} */ (e.target);
        if (!target || typeof target.matches !== 'function' || !target.matches('.review-card-ui[data-review-idx]')) return;
        e.preventDefault();
        openReviewCardDetail(/** @type {HTMLElement} */ (target));
    });
}

/** @param {any} u */
const toCDN = (u) => {
    const fn = resolveAction('toCDN');
    return fn ? fn(u) : (u || '');
};

/** @param {any} rawUrl @returns {string} */
function sanitizeSafeReviewMediaUrl(rawUrl) {
    const str = String(rawUrl || '').trim();
    if (!str) return '';
    const fn = resolveAction('sanitizeHtmlMediaUrl');
    if (fn) return fn(str) || '';
    if (/^https?:\/\//i.test(str)) return str;
    if (str.startsWith('/') && !str.startsWith('//')) return str;
    return '';
}

/** @type {any} */
let _activeReviewLightbox = null;

// Глобальная функция для открытия 1 картинки в PhotoSwipe
/** @param {any} url */
async function openReviewImage(url) {
    const cdnUrl = sanitizeSafeReviewMediaUrl(toCDN(url));
    if (!cdnUrl) return;
    if (typeof globalThis.ensurePhotoSwipe === 'function') {
        await globalThis.ensurePhotoSwipe();
    }
    if (!window.PhotoSwipeLightbox) return;
    if (_activeReviewLightbox && typeof _activeReviewLightbox.destroy === 'function') {
        try { _activeReviewLightbox.destroy(); } catch {}
        _activeReviewLightbox = null;
    }
    const lightbox = new window.PhotoSwipeLightbox({
        dataSource: [{ src: cdnUrl, width: 1000, height: 1000 }],
        showHideAnimationType: 'fade',
        showAnimationDuration: 200,
        hideAnimationDuration: 200,
        pswpModule: window.PhotoSwipe || (() => import('photoswipe'))
    });
    _activeReviewLightbox = lightbox;
    bindPhotoSwipeBackGesture(lightbox);
    lightbox.init();
    lightbox.loadAndOpen(0);
}

// Оперативный кэш отзывов (TTL: 3 минуты) для мгновенного повторного открытия
/** @type {{ data: any[] | null, timestamp: number }} */
let reviewsCache = {
    data: null,
    timestamp: 0
};
const REVIEWS_CACHE_TTL = 3 * 60 * 1000;
const reviewDateFormatter = new Intl.DateTimeFormat('ru-RU');
let _isSubmittingAutoReview = false;
/** @type {string | null} */
let _myLastReviewText = null;
const _notifiedReviewIds = new Set();

let _reviewsLoadSeq = 0;

// Открытие модального окна со списком отзывов
async function openReviewsModal() {
    const loadSeq = ++_reviewsLoadSeq;
    if (typeof globalThis.openModal === 'function') {
        globalThis.openModal('reviewsModal');
    } else {
        const modal = document.getElementById('reviewsModal');
        if (modal) {
            modal.inert = false;
            modal.removeAttribute('inert');
            modal.setAttribute('aria-hidden', 'false');
            modal.style.display = 'flex';
        }
        document.body.style.overflow = 'hidden';
        if (typeof globalThis.triggerModalTypewriter === 'function') {
            globalThis.triggerModalTypewriter('reviewsModal');
        }
    }
    
    const container = document.getElementById('reviewsContainerList');
    if (!container) return;

    /** @param {any[]} data */
    const renderReviewsData = (data) => {
        container.classList.remove('is-loading');
        if (!data || data.length === 0) {
            container.classList.add('is-empty');
            const emptyMsg = tSafe('reviews_modal.empty_reviews', { defaultValue: 'В ДАННЫЙ МОМЕНТ ОТЗЫВЫ ОТСУТСТВУЮТ' });
            container.innerHTML = `<div class="reviews-empty-box">[ ${emptyMsg} ]</div>`;
            return;
        }
        container.classList.remove('is-empty');
        
        const sanitizeFn = resolveAction('sanitizeText');
        const escHtmlFn = resolveAction('escapeHtml');
        const escAttrFn = resolveAction('escapeAttr');
        let html = ''; 
        _renderedReviews = data;
        const openReviewTitle = tSafe('reviews_modal.open_review_title', 'Читать отзыв полностью');
        const safeOpenReviewTitle = escAttrFn ? escAttrFn(openReviewTitle) : escapeAttrSafe(openReviewTitle);
        data.forEach((/** @type {any} */ rev, /** @type {number} */ revIdx) => {
            const revDateMs = Date.parse(rev.created_at);
            const date = Number.isFinite(revDateMs) ? reviewDateFormatter.format(revDateMs) : '';
            const safeText = sanitizeFn ? sanitizeFn(rev.text) : escapeHtmlSafe(rev.text);
            const authorLabel = formatReviewAuthor(rev.user_name) || tSafe('reviews_modal.author_fallback', 'Покупатель');
            const safeName = sanitizeFn ? sanitizeFn(authorLabel) : escapeHtmlSafe(authorLabel);
            
            const revImg = rev.item_image ? sanitizeSafeReviewMediaUrl(toCDN(rev.item_image)) : '';
            const safeRevImg = escHtmlFn ? escHtmlFn(revImg) : escapeAttrSafe(revImg);
            const validImg = revImg && !_failedReviewImages.has(revImg) ? safeRevImg : '';
            const clickAction = validImg ? `data-action="open-review-image" data-img="${validImg}"` : '';
            const zoomPhotoTitle = tSafe('reviews_modal.zoom_photo_title', 'Увеличить фото');
            const openItemTitle = tSafe('reviews_modal.open_item_title', 'Открыть товар');
            const safeZoomTitle = escAttrFn ? escAttrFn(zoomPhotoTitle) : escapeAttrSafe(zoomPhotoTitle);
            const safeOpenItemTitle = escAttrFn ? escAttrFn(openItemTitle) : escapeAttrSafe(openItemTitle);
            const imgHtml = validImg ? `<img class="review-item-thumb" src="${validImg}" alt="" loading="lazy" decoding="async" ${clickAction} title="${safeZoomTitle}">` : '';
            
            const nameClass = rev.item_id ? 'review-name review-name--linked' : 'review-name';
            const safeItemIdAttr = escAttrFn ? escAttrFn(rev.item_id) : escapeAttrSafe(rev.item_id);
            const productLinkAction = rev.item_id ? `data-action="open-product" data-id="${safeItemIdAttr}" title="${safeOpenItemTitle}"` : '';

            html += `
            <div class="review-card-ui review-card-ui--openable" data-review-idx="${revIdx}" tabindex="0" aria-haspopup="dialog" aria-label="${safeOpenReviewTitle}: ${safeName}">
                <div class="review-head">
                    <div class="review-head-meta">
                        <span class="${nameClass}" ${productLinkAction}>${safeName}</span>
                        <div class="review-date">${date}</div>
                    </div>
                    ${imgHtml}
                </div>
                <div class="review-text-body">${safeText}</div>
            </div>`;
        });
        container.innerHTML = html;
        bindReviewCardDetail(container);
        if (typeof container.querySelectorAll === 'function') {
            container.querySelectorAll('.review-item-thumb').forEach((thumbImg) => {
                thumbImg.addEventListener('error', () => {
                    const failedSrc = thumbImg.getAttribute('data-img') || thumbImg.getAttribute('src');
                    if (failedSrc) _failedReviewImages.add(failedSrc);
                    thumbImg.remove();
                    equalizeReviewCardHeights();
                }, { once: true });
            });
        }
        equalizeReviewCardHeights();
    };

    // Если кэш свежий — рендерим мгновенно с нулевой задержкой
    if (reviewsCache.data && (Date.now() - reviewsCache.timestamp < REVIEWS_CACHE_TTL)) {
        renderReviewsData(reviewsCache.data);
        return;
    }
    
    container.classList.add('is-loading');
    container.classList.remove('is-empty');

    const loadingText = tSafe('reviews_modal.loading', { defaultValue: 'ЗАГРУЗКА ОТЗЫВОВ' });

    container.innerHTML = `
        <div class="reviews-loading-box">
            [ <span class="reviews-loading-text">${loadingText}</span><span class="loading-dots-seq"><span class="dot d1">.</span><span class="dot d2">.</span><span class="dot d3">.</span></span> ]
        </div>
    `;
    
    const sb = getRuntimeSupabase();
    let data = null;
    let error = null;

    if (sb) {
        try {
            const sbRes = await sb.from('reviews').select('created_at, text, user_name, item_image, item_id').eq('is_published', true).order('created_at', { ascending: false });
            data = sbRes.data;
            error = sbRes.error;
        } catch (e) {
            error = e;
        }
    }

    // Если прямого Supabase нет или запрос вернул ошибку, фолбэчим на бэкенд
    if ((error || !data) && window.apiClient && typeof window.apiClient.get === 'function') {
        try {
            const apiRes = await window.apiClient.get('/api/reviews', { timeout: 8000 });
            if (apiRes && apiRes.success && Array.isArray(apiRes.reviews)) {
                data = apiRes.reviews;
                error = null;
            }
        } catch (apiErr) {
            console.warn('[REVIEWS] Backend reviews fallback error:', apiErr instanceof Error ? apiErr.message : String(apiErr));
        }
    }

    if (loadSeq !== _reviewsLoadSeq) return;
    const revModalNow = document.getElementById('reviewsModal');
    const isRevModalStillOpen = !revModalNow || (
        !revModalNow.classList?.contains('closing') &&
        (revModalNow.classList?.contains('is-open') || revModalNow.style?.display === 'flex' || revModalNow.style?.display === 'block')
    );
    if (!isRevModalStillOpen) return;

    if (error || !data) {
        if (!sb && (!window.apiClient || typeof window.apiClient.get !== 'function')) {
            container.classList.remove('is-loading');
            container.classList.add('is-empty');
            const dbErr = tSafe('reviews_modal.db_error', { defaultValue: 'ОШИБКА ПОДКЛЮЧЕНИЯ К БАЗЕ' });
            container.innerHTML = `<div class="reviews-empty-box reviews-empty-box--error">[ ${dbErr} ]</div>`;
            return;
        }
        renderReviewsData([]);
        return;
    }

    reviewsCache.data = data;
    reviewsCache.timestamp = Date.now();
    renderReviewsData(data);
}

// Прокрутка слайдера отзывов стрелками
/** @param {number} direction */
function scrollReviews(direction) {
    const slider = document.getElementById('reviewsContainerList');
    if (!slider) return;
    const card = /** @type {HTMLElement | null} */ (slider.querySelector('.review-card-ui'));
    if (!card) return;
    const colWidth = card.offsetWidth + 15;
    const scrollAmount = window.innerWidth > 900 ? (colWidth * 2) : colWidth;
    slider.scrollBy({ left: scrollAmount * direction, behavior: 'smooth' });
}

// Автоматическое выравнивание высоты всех отзывов пиксель-в-пиксель (пропускаем, если модалка скрыта)
function equalizeReviewCardHeights() {
    requestAnimationFrame(() => {
        const revModal = document.getElementById('reviewsModal');
        if (revModal && (revModal.classList?.contains('closing') || revModal.style?.display === 'none')) return;
        const slider = document.getElementById('reviewsContainerList');
        if (!slider) return;
        const cards = /** @type {NodeListOf<HTMLElement>} */ (slider.querySelectorAll('.review-card-ui'));
        if (!cards.length) return;

        // 1. Сбрасываем фиксированную высоту
        cards.forEach(c => {
            c.style.height = 'auto';
        });

        // 2. Находим максимальную естественную высоту среди всех отзывов
        let maxHeight = 0;
        cards.forEach(c => {
            const h = c.offsetHeight;
            if (h > maxHeight) maxHeight = h;
        });

        if (maxHeight === 0) return;

        // Базовый аккуратный минимум для коротких текстов
        if (maxHeight < 140) maxHeight = 140;

        // 3. Задаем ВСЕМ карточкам единую одинаковую высоту пиксель в пиксель
        cards.forEach(c => {
            c.style.height = `${maxHeight}px`;
        });
    });
}

/** @type {number | null} */
let resizeReviewCardRaf = null;
window.addEventListener('resize', () => {
    if (resizeReviewCardRaf) return;
    resizeReviewCardRaf = window.requestAnimationFrame(() => {
        resizeReviewCardRaf = null;
        const modal = document.getElementById('reviewsModal');
        const visFn = resolveAction('isElementVisible');
        if (modal && (visFn ? visFn(modal) : window.getComputedStyle(modal).display === 'flex')) {
            equalizeReviewCardHeights();
        }
    });
}, { passive: true });

// Умный сбор отзывов за полученные посылки
/** @param {any} orderId @param {any} itemName @param {any} itemImage @param {any} itemId */
function promptOrderReview(orderId, itemName, itemImage, itemId) {
    if (orderId) {
        const store = getRuntimeStorage();
        const reviewedOrders = store ? store.getJSON('nisha_reviewed_orders', []) : [];
        if (Array.isArray(reviewedOrders) && reviewedOrders.includes(orderId)) {
            globalThis.showToast(tSafe('reviews_modal.already_left', 'Отзыв по этому заказу уже оставлен.'), 'info');
            return;
        }
    }

    const orderInput = /** @type {HTMLInputElement | null} */ (document.getElementById('autoReviewOrderId'));
    if (orderInput) orderInput.value = orderId;

    let resolvedImg = itemImage || '';
    if (!resolvedImg && itemId && typeof globalThis.getOrderItemImage === 'function') {
        resolvedImg = globalThis.getOrderItemImage({ id: itemId }) || '';
    }

    const itemImgInput = /** @type {HTMLInputElement | null} */ (document.getElementById('autoReviewItemImage'));
    if (itemImgInput) itemImgInput.value = resolvedImg;

    const itemIdInput = /** @type {HTMLInputElement | null} */ (document.getElementById('autoReviewItemId'));
    if (itemIdInput) itemIdInput.value = itemId || '';

    const nameEl = document.getElementById('autoReviewName');
    if (nameEl) nameEl.textContent = itemName;

    const previewEl = document.getElementById('autoReviewImg');
    if (previewEl) {
        const safePreviewUrl = hasAction('sanitizeCssMediaUrl')
            ? invokeAction('sanitizeCssMediaUrl', resolvedImg)
            : (/^https?:\/\//i.test(String(resolvedImg || '').trim()) ? String(resolvedImg).trim().replaceAll("'", '%27').replaceAll('"', '%22').replaceAll('(', '%28').replaceAll(')', '%29') : '');
        previewEl.style.backgroundImage = safePreviewUrl ? `url('${safePreviewUrl}')` : 'none';
    }

    const inputEl = /** @type {HTMLInputElement | HTMLTextAreaElement | null} */ (document.getElementById('autoReviewInput'));
    if (inputEl) inputEl.value = ''; 

    if (typeof globalThis.openModal === 'function') {
        globalThis.openModal('autoReviewModal');
        if (typeof globalThis.triggerModalTypewriter === 'function') globalThis.triggerModalTypewriter('autoReviewModal');
    } else {
        const autoModal = document.getElementById('autoReviewModal');
        if (autoModal) {
            autoModal.inert = false;
            autoModal.removeAttribute('inert');
            autoModal.setAttribute('aria-hidden', 'false');
            autoModal.style.display = 'flex';
        }
        document.body.style.overflow = 'hidden';
    }
}
window.promptOrderReview = promptOrderReview;

// Защищенная отправка отзыва строго через бэкенд API (service_role, валидация, rate-limit, Telegram-уведомление)
/**
 * @param {any} payload
 * @returns {Promise<{ success: boolean, data?: any, error?: any }>}
 */
async function sendReviewPayload(payload) {
    if (!window.apiClient || typeof window.apiClient.post !== 'function') {
        return { success: false, error: new Error('Сервер отзывов временно недоступен') };
    }

    try {
        const apiRes = await window.apiClient.post('/api/reviews', payload, { timeout: 12000, retries: 1 });
        if (apiRes && apiRes.success) {
            return { success: true, data: apiRes.data };
        }
        return { success: false, error: new Error((apiRes && apiRes.message) || 'Не удалось сохранить отзыв') };
    } catch (apiErr) {
        return { success: false, error: apiErr };
    }
}
window.sendReviewPayload = sendReviewPayload;

// Отправка авто-отзыва по заказу
async function submitAutoReview() {
    if (_isSubmittingAutoReview) return;
    const inputEl = /** @type {HTMLInputElement | HTMLTextAreaElement | null} */ (document.getElementById('autoReviewInput'));
    const text = inputEl ? inputEl.value.trim() : '';
    const orderId = (/** @type {HTMLInputElement | null} */ (document.getElementById('autoReviewOrderId')))?.value;
    const itemImage = (/** @type {HTMLInputElement | null} */ (document.getElementById('autoReviewItemImage')))?.value;
    const itemId = (/** @type {HTMLInputElement | null} */ (document.getElementById('autoReviewItemId')))?.value;

    if (orderId) {
        const store = getRuntimeStorage();
        const reviewedOrders = store ? store.getJSON('nisha_reviewed_orders', []) : [];
        if (Array.isArray(reviewedOrders) && reviewedOrders.includes(orderId)) {
            globalThis.showToast(tSafe('reviews_modal.already_left', 'Отзыв по этому заказу уже оставлен.'), 'info');
            globalThis.closeModal('autoReviewModal');
            return;
        }
    }

    if (text.length < 3) {
        globalThis.showToast(tSafe('reviews_modal.text_short', 'Текст слишком короткий!'), 'error');
        return;
    }

    const profile = getRuntimeProfile();
    const activeUser = getRuntimeUser();
    let uName = typeof globalThis.getUserDisplayName === 'function'
        ? globalThis.getUserDisplayName(activeUser, profile)
        : (profile?.username || activeUser?.user_metadata?.display_name || activeUser?.user_metadata?.username || activeUser?.user_metadata?.full_name || activeUser?.user_metadata?.name || activeUser?.email?.split('@')?.at(0) || 'User');

    _isSubmittingAutoReview = true;
    const runAutoReviewSubmit = async () => {
        const payload = {
            user_name: uName,
            text: text,
            rating: 5,
            order_id: orderId || null,
            item_image: (itemImage && itemImage !== '') ? itemImage : null,
            item_id: (itemId && itemId !== '') ? itemId : null,
            user_id: activeUser?.id || null
        };

        const result = await sendReviewPayload(payload);

        if (result.success) {
            _myLastReviewText = text;
            reviewsCache.data = null;
            reviewsCache.timestamp = 0;
            const reviewPublishedMsg = tSafe('reviews_modal.success', 'Отзыв опубликован! Спасибо.');
            const revToastFn = resolveAction('showReviewToast');
            if (revToastFn) {
                revToastFn('⭐', reviewPublishedMsg);
            } else {
                globalThis.showToast(reviewPublishedMsg, 'success');
            }
            const store = getRuntimeStorage();
            let reviewedOrders = store ? store.getJSON('nisha_reviewed_orders', []) : [];
            if (!Array.isArray(reviewedOrders)) reviewedOrders = [];
            if (orderId && !reviewedOrders.includes(orderId)) {
                reviewedOrders.push(orderId);
            }
            if (store) store.setJSON('nisha_reviewed_orders', reviewedOrders);
            globalThis.closeModal('autoReviewModal');
            invokeAction('renderFilteredOrders');
        } else {
            const errDetail = result.error ? (result.error.message || String(result.error)) : 'Не удалось сохранить отзыв';
            const sendErrMsg = tSafe('reviews_modal.err_send', 'Ошибка при отправке: ');
            globalThis.showToast(sendErrMsg + errDetail, 'error');
        }
    };
    try {
        const busyFn = resolveAction('withButtonBusy');
        if (busyFn) {
            await busyFn('[data-action="submit-auto-review"]', runAutoReviewSubmit);
        } else {
            await runAutoReviewSubmit();
        }
    } finally {
        _isSubmittingAutoReview = false;
    }
}

// Пропуск авто-отзыва ("Позже")
function skipAutoReview() {
    const orderId = (/** @type {HTMLInputElement | null} */ (document.getElementById('autoReviewOrderId')))?.value;
    if (orderId) {
        try {
            const store = getRuntimeStorage();
            let dismissedOrders = store ? store.getJSON('nisha_dismissed_reviews', []) : [];
            if (!Array.isArray(dismissedOrders)) dismissedOrders = [];
            if (!dismissedOrders.includes(orderId)) dismissedOrders.push(orderId);
            if (store) store.setJSON('nisha_dismissed_reviews', dismissedOrders);
        } catch {}
    }
    globalThis.closeModal('autoReviewModal');
}

// Логика написания отзыва на сайте (кнопка из списка)
function writeReviewOnSite() {
    const activeUser = getRuntimeUser();
    if (!activeUser) {
        const authMsg = tSafe('messages.cart_error_auth', { defaultValue: 'Сначала войдите в систему!' });
        globalThis.showToast(authMsg, 'error');
        globalThis.closeModal('reviewsModal');
        if (typeof globalThis.openProfileModal === 'function') {
            globalThis.openProfileModal();
        }
        return;
    }

    const inputEl = /** @type {HTMLInputElement | HTMLTextAreaElement | null} */ (document.getElementById('manualReviewInput'));
    if (inputEl) inputEl.value = '';
    globalThis.closeModal('reviewsModal');
    
    setTimeout(() => {
        if (typeof globalThis.openModal === 'function') {
            globalThis.openModal('writeReviewModal');
            if (typeof globalThis.triggerModalTypewriter === 'function') globalThis.triggerModalTypewriter('writeReviewModal');
        } else {
            const writeModal = document.getElementById('writeReviewModal');
            if (writeModal) {
                writeModal.inert = false;
                writeModal.removeAttribute('inert');
                writeModal.setAttribute('aria-hidden', 'false');
                writeModal.style.display = 'flex';
            }
            document.body.style.overflow = 'hidden';
        }
    }, 300);
}

// Отправка ручного отзыва
async function submitManualReview() {
    const inputEl = /** @type {HTMLInputElement | HTMLTextAreaElement | null} */ (document.getElementById('manualReviewInput'));
    const text = inputEl ? inputEl.value.trim() : '';
    
    if (text.length < 3) {
        globalThis.showToast(tSafe('reviews_modal.text_short', 'Текст слишком короткий!'), 'error');
        return;
    }

    const profile = getRuntimeProfile();
    const activeUser = getRuntimeUser();
    const uName = typeof globalThis.getUserDisplayName === 'function'
        ? globalThis.getUserDisplayName(activeUser, profile)
        : (profile?.username || activeUser?.user_metadata?.display_name || activeUser?.user_metadata?.username || activeUser?.user_metadata?.full_name || activeUser?.user_metadata?.name || activeUser?.email?.split('@')?.at(0) || 'User');

    const runManualReviewSubmit = async () => {
        const payload = {
            user_name: uName,
            text: text,
            rating: 5,
            user_id: activeUser?.id || null
        };

        const result = await sendReviewPayload(payload);

        if (result.success) {
            _myLastReviewText = text;
            reviewsCache.data = null;
            reviewsCache.timestamp = 0;
            const reviewSuccessMsg = tSafe('reviews_modal.success', 'Отзыв успешно опубликован!');
            const revToastFn = resolveAction('showReviewToast');
            if (revToastFn) {
                revToastFn('⭐', reviewSuccessMsg);
            } else {
                globalThis.showToast(reviewSuccessMsg, 'success');
            }
            globalThis.closeModal('writeReviewModal');
            
            // Переоткрываем список отзывов, чтобы отобразился свежий отзыв
            setTimeout(() => {
                openReviewsModal();
            }, 400);
        } else {
            const errDetail = result.error ? (result.error.message || String(result.error)) : 'Не удалось сохранить отзыв';
            const sendErrMsg = tSafe('reviews_modal.err_send', 'Ошибка при отправке: ');
            globalThis.showToast(sendErrMsg + errDetail, 'error');
        }
    };

    const busyFn = resolveAction('withButtonBusy');
    if (busyFn) {
        await busyFn('#writeReviewModal .cart-checkout-btn', runManualReviewSubmit);
    } else {
        await runManualReviewSubmit();
    }
}

// ==========================================
// REALTIME ПУШ-УВЕДОМЛЕНИЯ О НОВЫХ ОТЗЫВАХ
// ==========================================
/** @type {any} */
let _reviewsRealtimeChannel = null;

/** @param {any} [sb] */
function initReviewsRealtime(sb) {
    if (!sb) sb = getRuntimeSupabase();
    if (!sb) return;
    if (_reviewsRealtimeChannel) return;

    try {
        _reviewsRealtimeChannel = sb.channel('public:reviews')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'reviews' }, (/** @type {any} */ payload) => {
                if (payload.eventType !== 'INSERT' && payload.eventType !== 'UPDATE') return;
                const rev = payload.new;
                if (!rev) return;

                // Проверяем статус публикации: если явно false, не показываем
                if (rev.is_published === false) return;
                if (payload.eventType === 'UPDATE' && payload.old && payload.old.is_published === true) {
                    return; // Не спамим при редактировании уже опубликованного отзыва
                }

                // Инвалидируем оперативный кэш
                reviewsCache.data = null;
                reviewsCache.timestamp = 0;

                // Если модальное окно отзывов сейчас открыто — мгновенно обновляем список
                const modal = document.getElementById('reviewsModal');
                const visFn = resolveAction('isElementVisible');
                if (modal && (visFn ? visFn(modal) : window.getComputedStyle(modal).display === 'flex')) {
                    openReviewsModal();
                }

                // Защита от дублей уведомлений
                if (rev.id && _notifiedReviewIds.has(rev.id)) return;
                if (rev.id) _notifiedReviewIds.add(rev.id);

                // Если отзыв только что отправил текущий пользователь — он уже видел тост об успехе
                if (_myLastReviewText && rev.text && _myLastReviewText.trim() === rev.text.trim()) {
                    _myLastReviewText = null;
                    return;
                }

                // Форматируем имя и текст (с экранированием от XSS для DOM-тоста)
                const author = formatReviewAuthor(rev.user_name) || tSafe('reviews_modal.author_fallback', 'Покупатель');
                const cleanText = (rev.text || '').replace(/\s+/g, ' ').trim();
                const truncFn = resolveAction('safeTruncateText');
                const snippet = truncFn
                    ? truncFn(cleanText, 52, '...')
                    : (cleanText.length > 55 ? cleanText.slice(0, 52) + '...' : cleanText);
                const esc = resolveAction('escapeHtml') || ((/** @type {any} */ s) => String(s || '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;'));
                const toastMsg = tSafe('reviews_modal.new_review_from', {
                    author: esc(author),
                    snippet: esc(snippet),
                    defaultValue: `⭐ Новый отзыв от ${esc(author)}: "${esc(snippet)}"`
                });

                // 1. Интерактивный пуш-тост на сайте с кликом для открытия модалки
                const revImgCdn = rev.item_image ? toCDN(rev.item_image) : null;
                const revToastFn = resolveAction('showReviewToast');
                if (revToastFn) {
                    revToastFn(`⭐ ${author}`, snippet, revImgCdn, () => {
                        openReviewsModal();
                    });
                } else if (typeof globalThis.showToast === 'function') {
                    globalThis.showToast(toastMsg, 'success', revImgCdn, () => {
                        openReviewsModal();
                    });
                }

                if (typeof globalThis.triggerHaptic === 'function') {
                    globalThis.triggerHaptic('light');
                }

                // 2. Системный Web Push / Notification через Service Worker (для фона/блокировки экрана)
                const isStandaloneFn = resolveAction('isPwaStandalone');
                const isInstalledFn = resolveAction('checkIsPwaInstalled');
                const isPwa = isStandaloneFn ? isStandaloneFn() : false;
                const pwaInstalled = isPwa || (isInstalledFn ? isInstalledFn() : false);
                const canShowSysNotification = isPwa || !pwaInstalled;

                if (canShowSysNotification && 'serviceWorker' in navigator && 'Notification' in window && Notification.permission === 'granted') {
                    navigator.serviceWorker.ready.then(reg => {
                        const origin = (typeof window !== 'undefined' && window.location && window.location.origin)
                            ? window.location.origin
                            : 'https://www.nisha-store.shop';
                        const notifBadge = `${origin}/badge.png?v=12`;
                        const notifIcon = (rev.item_image && rev.item_image.trim())
                            ? toCDN(rev.item_image)
                            : `${origin}/icon-192.png?v=12`;

                        const notifTitle = tSafe('reviews_modal.new_review_notif', { defaultValue: 'NISHA STORE | Новый отзыв ⭐' });
                        reg.showNotification(notifTitle, /** @type {NotificationOptions} */ ({
                            body: `${author}: "${snippet}"`,
                            icon: notifIcon,
                            badge: notifBadge,
                            tag: 'nisha-review-' + (rev.id || Date.now()),
                            renotify: true,
                            data: { url: 'https://www.nisha-store.shop/?action=reviews' }
                        }));
                    }).catch(() => {});
                }
            })
            .subscribe();
    } catch(e) {
        console.warn('Realtime reviews init error:', e);
    }
}

registerActions({
    openReviewImage,
    openReviewsModal,
    scrollReviews,
    equalizeReviewCardHeights,
    promptOrderReview,
    sendReviewPayload,
    submitAutoReview,
    skipAutoReview,
    writeReviewOnSite,
    submitManualReview,
    initReviewsRealtime
});

if (typeof window !== 'undefined' && window._supabase) {
    initReviewsRealtime(window._supabase);
}
