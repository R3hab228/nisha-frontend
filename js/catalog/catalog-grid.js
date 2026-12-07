// @ts-check
// ==========================================
// NISHA CATALOG — СЕТКА КАРТОЧЕК, ПАГИНАЦИЯ И ВЗАИМОДЕЙСТВИЯ
// ==========================================

import { saveCurrentFeedScrollState } from './scroll-restoration.js';
import {
    toCDN,
    sanitizeHtmlMediaUrl,
    prefetchItemImages,
    cancelPrefetchItemImages
} from './media-prefetch.js';
import {
    buildStatusBadgeHtml,
    buildCardPriceHtml,
    buildCardDOM,
    escCardHtml,
    readAcceptedBargain
} from './catalog-card-markup.js';
import {
    markCardImageLoaded,
    gridVideoObserver,
    changePage,
    getCatalogItemComparator,
    insertNewItemCardSmoothly,
    renderNextBatch
} from './catalog-pagination.js';
import { hasAction, invokeAction, registerActions } from '../core/action-registry.js';
import { getRuntimeOpenedItem, getRuntimeFavorites, isSiteHackedMode } from '../core/runtime-env.js';
import { markCardSliderUsed } from './card-hover.js';

export {
    buildStatusBadgeHtml,
    buildCardPriceHtml,
    buildCardDOM,
    markCardImageLoaded,
    gridVideoObserver,
    changePage,
    getCatalogItemComparator,
    insertNewItemCardSmoothly,
    renderNextBatch
};

// ==========================================
// ДИНАМИЧЕСКОЕ ОБНОВЛЕНИЕ КАРТОЧКИ В DOM (БЕЗ ПЕРЕРИСОВКИ ВСЕЙ СЕТКИ)
// ==========================================

/**
 * Точечно обновляет статус, цену, заголовок и модалку карточки товара в DOM.
 * @param {any} item
 */
export function updateCardDOM(item) {
    if (!item || !item.id || typeof document === 'undefined') return;

    if (Array.isArray(window.filteredItems)) {
        const fIdx = window.filteredItems.findIndex(fi => fi && String(fi.id) === String(item.id));
        if (fIdx !== -1 && window.filteredItems[fIdx] !== item) {
            Object.assign(window.filteredItems[fIdx], item);
        }
    }

    const cards = document.querySelectorAll(`.item-card[data-id="${item.id}"]`);
    const curr = (typeof globalThis.getCurrency === 'function') ? globalThis.getCurrency() : 'грн';
    const sizePrefix = (typeof i18next !== 'undefined') ? i18next.t('grid.size_prefix', { defaultValue: 'Размер: ' }) : 'Размер: ';

    if (cards && cards.length > 0) {
        cards.forEach(card => {
            // 1. Очищаем старые бейджи статуса
            const oldBadges = card.querySelectorAll('.sold-badge, .reserved-badge, .system-status-bar');
            oldBadges.forEach(b => b.remove());
            card.classList.remove('sold-out', 'reserved-item');

            const cartBtn = /** @type {HTMLElement | null} */ (card.querySelector('.grid-cart-btn'));

            // 2. Обрабатываем статус и бейджи (SOLD / RESERVED / TOP / SALE / HOT)
            if (item.status === 'sold') {
                card.classList.add('sold-out');
                card.classList.remove('unseen-pulse');
                if (cartBtn) {
                    cartBtn.classList.add('grid-cart-btn--hidden');
                    cartBtn.style.display = '';
                }
            } else if (item.status === 'reserved') {
                card.classList.add('reserved-item');
                card.classList.remove('unseen-pulse');
                if (cartBtn) {
                    cartBtn.classList.remove('grid-cart-btn--hidden');
                    cartBtn.style.display = '';
                }
            } else if (cartBtn) {
                cartBtn.classList.remove('grid-cart-btn--hidden');
                cartBtn.style.display = '';
            }

            const badgeHTML = buildStatusBadgeHtml(item);
            if (badgeHTML) {
                card.insertAdjacentHTML('afterbegin', badgeHTML);
            }

            // 3. Обновляем цену, название, размер, бренд и состояние в карточке
            const priceDiv = card.querySelector('.item-price');
            if (priceDiv) {
                priceDiv.innerHTML = buildCardPriceHtml(item, curr);
            }

            const titleEl = card.querySelector('.item-title');
            if (titleEl && item.name) {
                titleEl.textContent = item.name;
            }
            const sizeEl = card.querySelector('.item-size');
            if (sizeEl && item.size !== undefined) {
                const safeSize = escCardHtml(item.size || '');
                sizeEl.innerHTML = `<span data-i18n="grid.size_prefix">${escCardHtml(sizePrefix)}</span>${safeSize}`;
            }
            const footerEl = card.querySelector('.item-footer');
            if (footerEl && (item.brand !== undefined || item.condition !== undefined)) {
                const safeBrand = escCardHtml(item.brand || '');
                const safeCond = escCardHtml(item.condition || '');
                footerEl.innerHTML = `<span class="item-footer-brand">${safeBrand}</span><span class="item-footer-cond">${safeCond}</span>`;
                const brandEl = /** @type {HTMLElement | null} */ (footerEl.firstElementChild);
                if (brandEl) brandEl.title = String(item.brand || '');
            }
        });
    }

    // 4. Если этот товар открыт в детальной модалке (productModal)
    const activeModal = getRuntimeOpenedItem();
    if (activeModal && String(activeModal.id) === String(item.id)) {
        Object.assign(activeModal, item);
        const modalCartBtn = document.getElementById('modalCartBtn');
        const modalPriceEl = document.getElementById('modalItemPrice');
        const modalTitleEl = document.getElementById('modalItemTitle');
        const modalViewsEl = document.getElementById('modalItemViews');
        if (modalTitleEl && item.name) modalTitleEl.textContent = item.name;
        if (modalViewsEl && item.views_count !== undefined) modalViewsEl.textContent = String(item.views_count || 0);
        if (modalCartBtn) {
            if (item.status === 'sold') {
                modalCartBtn.style.display = 'none';
            } else {
                modalCartBtn.style.display = 'block';
                const userCart = (typeof globalThis.getActiveCart === 'function') ? globalThis.getActiveCart() : (window.cart || []);
                const isInCart = userCart.some(i => String(i.id) === String(item.id));
                const inCartText = (typeof i18next !== 'undefined') ? i18next.t('product.in_cart', { defaultValue: 'В КОРЗИНЕ' }) : 'В КОРЗИНЕ';
                const addToCartText = (typeof i18next !== 'undefined') ? i18next.t('product.add_to_cart', { defaultValue: 'В КОРЗИНУ' }) : 'В КОРЗИНУ';
                modalCartBtn.textContent = isInCart ? inCartText : addToCartText;
            }
        }
        if (modalPriceEl) {
            const acceptedBargain = readAcceptedBargain(item);
            const fmtPrice = (/** @type {any} */ val) => (hasAction('formatPrice') ? invokeAction('formatPrice', val) : `${val} ${curr}`);
            if (acceptedBargain && Number(acceptedBargain.acceptedPrice) > 0 && item.status !== 'sold') {
                const origFmt = escCardHtml(fmtPrice(item.price));
                const accFmt = escCardHtml(fmtPrice(Number(acceptedBargain.acceptedPrice)));
                modalPriceEl.innerHTML = `<span style="text-decoration:line-through;opacity:0.5;font-size:0.8em;margin-right:6px;">${origFmt}</span><span style="color:var(--accent-yellow);">${accFmt}</span>`;
            } else {
                const isHackedActive = isSiteHackedMode();
                const finalPrice = isHackedActive ? Math.floor(item.price * 0.9) : item.price;
                modalPriceEl.textContent = fmtPrice(finalPrice);
            }
        }
    }
}

/**
 * Мгновенно активирует ленивые слайды внутри карточки при первом взаимодействии.
 * @param {HTMLElement} target
 * @param {boolean} [prioritizeNext=false]
 */
export function activateCardSlides(target, prioritizeNext = false) {
    if (!target) return;
    const wrapper = /** @type {any} */ ((target.classList && target.classList.contains('card-slider-wrapper'))
        ? target
        : (target.closest && target.closest('.card-slider-wrapper')) || (target.querySelector && target.querySelector('.card-slider-wrapper')));
    if (!wrapper) return;
    if (prioritizeNext && !wrapper._secondSlidePrioritized) {
        wrapper._secondSlidePrioritized = true;
        const secondImg = /** @type {HTMLImageElement | null} */ (wrapper.querySelector('.card-slide:nth-child(2) img.card-slide-img'));
        if (secondImg && !secondImg.complete) {
            secondImg.fetchPriority = 'high';
            secondImg.loading = 'eager';
        }
    }
    if (wrapper._slidesActivated) return;
    wrapper._slidesActivated = true;
    const lazyImgs = wrapper.querySelectorAll('img[data-src]');
    for (let i = 0; i < lazyImgs.length; i++) {
        const img = /** @type {HTMLImageElement} */ (lazyImgs[i]);
        const rawSrc = img.getAttribute('data-src');
        const safeSrc = rawSrc ? sanitizeHtmlMediaUrl(rawSrc) : null;
        if (safeSrc) {
            if (prioritizeNext && i === 0) {
                img.fetchPriority = 'high';
                img.loading = 'eager';
            }
            if (img.parentElement && !img.parentElement.classList.contains('img-8bit-loaded')) {
                img.parentElement.classList.add('img-8bit-loading');
            }
            const rawSrcSet = img.getAttribute('data-srcset');
            if (rawSrcSet) {
                img.srcset = rawSrcSet;
                img.removeAttribute('data-srcset');
            }
            // Карточку уже активировали (наведение/тап) — грузим соседние фото сразу: в горизонтальном
            // слайдере с overflow:hidden loading="lazy" ждёт прокрутки, и фото появлялось с задержкой.
            img.loading = 'eager';
            img.src = safeSrc;
            img.removeAttribute('data-src');
            if (img.complete && img.naturalWidth > 0) {
                markCardImageLoaded(img);
            }
        }
    }
}

let _gridDelegationInitialized = false;

/**
 * Инициализирует единое делегирование событий на сетке `#itemsGrid`.
 */
export function initGridEventDelegation() {
    if (typeof document === 'undefined') return;
    const grid = document.getElementById('itemsGrid');
    if (!grid || _gridDelegationInitialized) return;
    _gridDelegationInitialized = true;

    // 1. Тултип замеров и предзагрузка картинок + lazy-чанка app-product на десктопе (с hover-intent 65ms)
    /** @type {HTMLElement | null} */
    let currentTooltipCard = null;
    /** @type {ReturnType<typeof setTimeout> | null} */
    let hoverIntentTimer = null;

    const triggerCardPrefetch = (/** @type {string | number} */ id, immediate = false) => {
        if (!id) return;
        // Во время быстрого скролла не спамим сетевыми предзагрузками пролетающих карточек
        if (!immediate && (Date.now() - (/** @type {any} */ (window).__nishaLastScrollAt || 0)) < 150) {
            return;
        }
        const nav = /** @type {any} */ (typeof navigator !== 'undefined' ? navigator : null);
        const conn = nav ? (nav.connection || nav.mozConnection || nav.webkitConnection) : null;
        if (!immediate && conn && (conn.saveData || conn.effectiveType === 'slow-2g' || conn.effectiveType === '2g')) {
            return;
        }
        prefetchItemImages(id);
        if (hasAction('prewarmProductModal')) {
            invokeAction('prewarmProductModal', id, immediate);
        }
    };

    const isFeedScrollingNow = () => (Date.now() - (/** @type {any} */ (window).__nishaLastScrollAt || 0)) < 180;
    const isAnyModalOpenOrClosing = () => Boolean(
        document.querySelector('.modal-overlay.is-open, .modal-overlay.closing')
    );

    grid.addEventListener('mouseover', (/** @type {any} */ e) => {
        // Во время скролла ленты или закрытия модалки не запускаем hover-карусели, prewarm и тултипы пролетающих карточек
        if (isFeedScrollingNow() || isAnyModalOpenOrClosing()) return;
        const card = e.target && typeof e.target.closest === 'function' ? e.target.closest('.item-card') : null;
        if (!card) return;
        if (hasAction('prewarmProductModule')) {
            invokeAction('prewarmProductModule');
        }

        if (card !== currentTooltipCard) {
            currentTooltipCard = card;
            if (hoverIntentTimer) clearTimeout(hoverIntentTimer);
            const id = card.getAttribute('data-id');
            hoverIntentTimer = setTimeout(() => {
                hoverIntentTimer = null;
                if (currentTooltipCard === card && !isFeedScrollingNow() && !isAnyModalOpenOrClosing()) {
                    activateCardSlides(card);
                    if (id) triggerCardPrefetch(id, false);
                }
            }, 65);
        }

        const isTooltipOpen = () => Boolean(
            hasAction('isItemMeasurementsTooltipVisible') && invokeAction('isItemMeasurementsTooltipVisible')
        );

        const isCartBtn = !!(e.target && typeof e.target.closest === 'function' && e.target.closest('.grid-cart-btn, [data-action="add-to-cart"], .card-slider-wrapper'));
        if (isCartBtn) {
            invokeAction('hideItemMeasurementsTooltip');
            return;
        }

        if (!isTooltipOpen()) {
            const id = card.getAttribute('data-id');
            const item = window.allItems && window.allItems.find(i => String(i.id) === String(id));
            if (item) {
                invokeAction('showItemMeasurementsTooltip', item, e);
            }
        }
    });

    /** @type {Element | null} */
    let noTooltipCard = null;

    grid.addEventListener('mousemove', (e) => {
        if (!currentTooltipCard || isFeedScrollingNow() || isAnyModalOpenOrClosing()) return;
        const isTooltipOpen = () => Boolean(
            hasAction('isItemMeasurementsTooltipVisible') && invokeAction('isItemMeasurementsTooltipVisible')
        );
        const targetEl = /** @type {Element | null} */ (e.target);
        const isCartBtn = !!(targetEl && typeof targetEl.closest === 'function' && targetEl.closest('.grid-cart-btn, [data-action="add-to-cart"], .card-slider-wrapper'));
        if (isCartBtn) {
            if (isTooltipOpen()) {
                invokeAction('hideItemMeasurementsTooltip');
            }
            return;
        }

        if (!isTooltipOpen()) {
            if (noTooltipCard === currentTooltipCard) return;
            const id = currentTooltipCard.getAttribute('data-id');
            const item = window.allItems && window.allItems.find(i => String(i.id) === String(id));
            if (item) {
                invokeAction('showItemMeasurementsTooltip', item, e);
            }
            if (!isTooltipOpen()) {
                noTooltipCard = currentTooltipCard;
                return;
            }
        }

        invokeAction('moveItemMeasurementsTooltip', e);
    });

    grid.addEventListener('mouseout', (e) => {
        if (!currentTooltipCard) return;
        if (!e.relatedTarget || !currentTooltipCard.contains(/** @type {Node} */ (e.relatedTarget))) {
            noTooltipCard = null;
            if (hoverIntentTimer) {
                clearTimeout(hoverIntentTimer);
                hoverIntentTimer = null;
            }
            const leavingId = currentTooltipCard.getAttribute('data-id');
            if (leavingId) {
                invokeAction('cancelPrewarmProductModal', leavingId);
                if (hasAction('cancelPrefetchItemImages')) invokeAction('cancelPrefetchItemImages', leavingId);
                else cancelPrefetchItemImages(leavingId);
            }
            currentTooltipCard = null;
            invokeAction('hideItemMeasurementsTooltip');
        }
    });

    grid.addEventListener('click', () => {
        invokeAction('hideItemMeasurementsTooltip');
    });

    // 2. Свайп и дабл-тап лайк по карточке товара
    let isDraggingSlider = false;
    let startX = 0;
    let startY = 0;
    /** @type {ReturnType<typeof setTimeout> | null} */
    let clickTimer = null;
    /** @type {HTMLElement | null} */
    let lastClickedCard = null;
    let lastPointerType = '';

    grid.addEventListener('pointerdown', (e) => {
        lastPointerType = e.pointerType || '';
        if (e.pointerType !== 'mouse') return;
        const targetEl = /** @type {Element | null} */ (e.target);
        const card = targetEl && targetEl.closest('.item-card');
        if (!card) return;
        if (hasAction('prewarmProductModule')) {
            invokeAction('prewarmProductModule');
        }
        const cardId = card.getAttribute('data-id');
        if (cardId) {
            if (hasAction('prewarmProductModal')) {
                invokeAction('prewarmProductModal', cardId, true);
            } else {
                prefetchItemImages(cardId, true);
            }
        }
    }, { passive: true });

    grid.addEventListener('touchstart', (e) => {
        lastPointerType = 'touch';
        const targetEl = /** @type {Element | null} */ (e.target);
        const card = targetEl && targetEl.closest('.item-card');
        if (!card) return;
        const scrollingNow = isFeedScrollingNow();
        if (!scrollingNow) {
            if (hasAction('prewarmProductModule')) {
                invokeAction('prewarmProductModule');
            }
            const cardId = card.getAttribute('data-id');
            if (cardId) {
                if (hasAction('prewarmProductModal')) {
                    invokeAction('prewarmProductModal', cardId, true);
                } else {
                    prefetchItemImages(cardId, true);
                }
            }
        }
        const wrapper = /** @type {HTMLElement | null} */ (targetEl && targetEl.closest('.card-slider-wrapper'));
        if (!wrapper) return;
        if (!scrollingNow) {
            activateCardSlides(wrapper, true);
        }
        isDraggingSlider = false;
        if (e.touches && e.touches[0]) {
            startX = e.touches[0].clientX;
            startY = e.touches[0].clientY;
        }
    }, { passive: true });

    grid.addEventListener('touchend', (e) => {
        const targetEl = /** @type {Element | null} */ (e.target);
        const wrapper = targetEl && targetEl.closest('.card-slider-wrapper');
        if (!wrapper) return;
        if (e.changedTouches && e.changedTouches[0]) {
            const dx = Math.abs(e.changedTouches[0].clientX - startX);
            const dy = Math.abs(e.changedTouches[0].clientY - startY);
            if (dx > 10 || dy > 10) isDraggingSlider = true;
        }
    }, { passive: true });

    grid.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse') {
            isDraggingSlider = false;
        }
    }, { passive: true });

    // 3. «Нажим» карточки (Win95: карточка вдавливается) — класс .is-pressed, а не голый :active:
    // на тач-экране показываем через 60 мс и снимаем при сдвиге пальца/прокрутке — при листании ленты не мигает;
    // быстрый тап (< 60 мс) всё равно коротко подсвечивается. Кнопки внутри карточки нажим не вызывают.
    const PRESS_DELAY_TOUCH_MS = 60;
    const PRESS_MOVE_TOLERANCE_PX = 8;
    const PRESS_MIN_VISIBLE_MS = 110;
    const PRESS_EXCLUDE = '.fav-star, .grid-cart-btn, .grid-slider-btn, .card-dots-container, [data-action], button, a, input';
    /** @type {HTMLElement | null} */
    let pressCard = null;
    /** @type {ReturnType<typeof setTimeout> | null} */
    let pressTimer = null;
    let pressX = 0;
    let pressY = 0;
    let pressShownAt = 0;
    const nowMs = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());
    /** @param {boolean} [flashIfQuick=false] */
    const releaseCardPress = (flashIfQuick = false) => {
        if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
        const card = pressCard;
        pressCard = null;
        if (!card) return;
        if (!card.classList.contains('is-pressed')) {
            if (!flashIfQuick) return;
            card.classList.add('is-pressed');
            pressShownAt = nowMs();
        }
        const wait = Math.max(0, PRESS_MIN_VISIBLE_MS - (nowMs() - pressShownAt));
        setTimeout(() => card.classList.remove('is-pressed'), wait);
    };
    grid.addEventListener('pointerdown', (e) => {
        if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
        releaseCardPress();
        const targetEl = /** @type {Element | null} */ (e.target);
        if (!targetEl || typeof targetEl.closest !== 'function') return;
        const card = /** @type {HTMLElement | null} */ (targetEl.closest('.item-card'));
        if (!card || card.classList.contains('skeleton-card') || targetEl.closest(PRESS_EXCLUDE)) return;
        pressCard = card;
        pressX = e.clientX;
        pressY = e.clientY;
        const show = () => {
            pressTimer = null;
            if (pressCard !== card) return;
            card.classList.add('is-pressed');
            pressShownAt = nowMs();
        };
        if (e.pointerType === 'mouse') show();
        else pressTimer = setTimeout(show, PRESS_DELAY_TOUCH_MS);
    }, { passive: true });
    grid.addEventListener('pointermove', (e) => {
        if (!pressCard) return;
        if (Math.abs(e.clientX - pressX) > PRESS_MOVE_TOLERANCE_PX || Math.abs(e.clientY - pressY) > PRESS_MOVE_TOLERANCE_PX) {
            releaseCardPress();
        }
    }, { passive: true });
    grid.addEventListener('pointerup', () => releaseCardPress(true), { passive: true });
    grid.addEventListener('pointercancel', () => releaseCardPress(), { passive: true });
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('scroll', () => { if (pressCard) releaseCardPress(); }, { passive: true });
    }

    grid.addEventListener('click', (/** @type {any} */ e) => {
        if (e.target.closest('#toastContainer, .toast') || (hasAction('isToastClickShielded') && invokeAction('isToastClickShielded'))) {
            e.preventDefault();
            e.stopPropagation();
            return;
        }
        const card = e.target.closest('.item-card');
        if (!card) return;
        if (e.target.closest('.fav-star, .grid-cart-btn, .grid-slider-btn, .card-dots-container, [data-action]')) return;
        if (isDraggingSlider && e.target.closest('.card-slider-wrapper')) {
            isDraggingSlider = false;
            e.preventDefault();
            e.stopPropagation();
            return;
        }

        const itemId = card.getAttribute('data-id');
        if (!itemId) return;

        const DOUBLE_TAP_DELAY_MS = 200;
        const tappedMedia = Boolean(e.target && typeof e.target.closest === 'function' && e.target.closest('.card-slider-wrapper'));
        // На ПК и при тапе по названию/цене карточки на мобильном открываем мгновенно (0ms),
        // а задержку дабл-тап лайка оставляем только на фото-слайдере (.card-slider-wrapper).
        if (lastPointerType === 'mouse' || !tappedMedia) {
            if (clickTimer) {
                clearTimeout(clickTimer);
                clickTimer = null;
            }
            lastClickedCard = null;
            saveCurrentFeedScrollState(itemId);
            if (typeof globalThis.openProductModalById === 'function') globalThis.openProductModalById(itemId);
            return;
        }
        if (clickTimer === null || lastClickedCard !== card) {
            if (clickTimer) clearTimeout(clickTimer);
            lastClickedCard = card;
            clickTimer = setTimeout(() => {
                clickTimer = null;
                lastClickedCard = null;
                saveCurrentFeedScrollState(itemId);
                if (typeof globalThis.openProductModalById === 'function') globalThis.openProductModalById(itemId);
            }, DOUBLE_TAP_DELAY_MS);
        } else {
            clearTimeout(clickTimer);
            clickTimer = null;
            lastClickedCard = null;
            const animContainer = /** @type {HTMLElement} */ (card.querySelector('.card-slider-wrapper') || card);
            handleDoubleTapLike(e, itemId, animContainer);
        }
    });
}

// Логика слайдера фото в карточке товара на ПК/моб
/** @type {number | null} */
let _dotsRaf = null;
/** @type {Record<string | number, number>} */
const _lastDotIndices = {};

/**
 * Обновляет активную точку-индикатор слайдера в карточке при горизонтальном скролле.
 * @param {HTMLElement} container
 * @param {string|number} itemId
 */
export function updateCardDots(container, itemId) {
    if (!container) return;
    if (_dotsRaf) return;
    _dotsRaf = requestAnimationFrame(() => {
        _dotsRaf = null;
        const width = container.clientWidth;
        if (!width) return;
        const index = Math.round(container.scrollLeft / width);
        if ((typeof globalThis.hasOwn === 'function' ? globalThis.hasOwn(_lastDotIndices, itemId) : Object.hasOwn(_lastDotIndices, itemId)) && _lastDotIndices[itemId] === index) return;
        _lastDotIndices[itemId] = index;
        // Пользователь листает слайдер вручную — прячем hover-фото, чтобы не перекрывало текущий слайд.
        if (index > 0) markCardSliderUsed(container.parentElement);

        const dotsContainer = document.getElementById(`dots-${itemId}`);
        if (dotsContainer) {
            const dots = dotsContainer.children;
            for (let i = 0; i < dots.length; i++) {
                dots[i].classList.toggle('active', i === index);
            }
        }
    });
}

/**
 * Прокручивает мини-слайдер внутри карточки товара в сетке.
 * @param {Event} event
 * @param {string|number} itemId
 * @param {number} direction
 */
export function scrollGridSlider(event, itemId, direction) {
    if (event) event.stopPropagation();
    const slider = document.getElementById(`slider-${itemId}`);
    if (!slider) return;
    markCardSliderUsed(slider.parentElement);
    activateCardSlides(slider);
    const slideWidth = slider.offsetWidth;
    slider.scrollBy({ left: slideWidth * direction, behavior: 'smooth' });
}

/**
 * Предзагружает соседний слайд карточки товара при наведении на стрелку слайдера.
 * @param {Event} event
 * @param {string|number} itemId
 * @param {number} direction
 */
export function preloadGridSlide(event, itemId, direction) {
    if (event) event.stopPropagation();
    const slider = document.getElementById(`slider-${itemId}`);
    if (slider) activateCardSlides(slider);
    const catalog = typeof globalThis.getCatalog === 'function' ? globalThis.getCatalog() : [];
    const item = catalog.find(i => i.id === itemId);
    if (!item) return;
    const mediaArray = (item.thumbnails && item.thumbnails.length > 0) ? item.thumbnails : (item.images || []);
    if (mediaArray.length <= 1) return;
    if (!slider) return;
    const slideWidth = slider.offsetWidth || 1;
    const currentIdx = Math.round(slider.scrollLeft / slideWidth);
    const targetIdx = typeof globalThis.clamp === 'function'
        ? globalThis.clamp(currentIdx + direction, 0, mediaArray.length - 1)
        : Math.max(0, Math.min(mediaArray.length - 1, currentIdx + direction));
    const url = toCDN(mediaArray.at(targetIdx), { isThumb: true });
    if (url && !url.endsWith('.mp4')) {
        const img = new Image();
        img.src = url;
    }
}

/**
 * Обрабатывает двойной тап по карточке для добавления в избранное с анимацией звезды.
 * @param {Event} event
 * @param {string|number} itemId
 * @param {HTMLElement} container
 */
export async function handleDoubleTapLike(event, itemId, container) {
    if (hasAction('triggerVibration')) invokeAction('triggerVibration', 150);
    if (event) { event.preventDefault(); event.stopPropagation(); }

    if (container) {
        const star = document.createElement('div');
        star.className = 'double-tap-star-anim';
        star.setAttribute('aria-hidden', 'true');
        // В зимней теме CSS прячет «★» и рисует снежинку избранного (public/themes/winter.css)
        star.textContent = '★';
        container.appendChild(star);
        setTimeout(() => star.remove(), 800);
    }

    if (hasAction('triggerHaptic')) invokeAction('triggerHaptic', 'heavy');

    const userFavs = getRuntimeFavorites();
    const isAlreadyFav = Array.isArray(userFavs) && userFavs.some(id => String(id) === String(itemId));
    if (!isAlreadyFav) {
        if (hasAction('toggleFav')) {
            await invokeAction('toggleFav', null, itemId);
        }
    }
}

/**
 * Точечно обновляет только цены на всех уже отрендеренных карточках каталога
 * без пересоздания DOM, без мигания изображений и без потери позиции скролла.
 */
export function refreshCatalogCardPrices() {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const grid = document.getElementById('itemsGrid');
    if (!grid) return;
    const items = Array.isArray(window.allItems) ? window.allItems : [];
    if (items.length === 0) return;

    const byId = new Map();
    for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (it && it.id !== undefined && it.id !== null) {
            byId.set(String(it.id), it);
        }
    }

    const curr = (typeof globalThis.getCurrency === 'function') ? globalThis.getCurrency() : 'грн';
    const cards = grid.querySelectorAll('.item-card[data-id]');
    cards.forEach((card) => {
        const id = card.getAttribute('data-id');
        if (!id) return;
        const item = byId.get(String(id));
        if (!item) return;
        const priceDiv = card.querySelector('.item-price');
        if (priceDiv) {
            priceDiv.innerHTML = buildCardPriceHtml(item, curr);
        }
    });
}

registerActions({
    updateCardDOM,
    refreshCatalogCardPrices,
    observeGridVideo: (/** @type {Element} */ v) => { if (gridVideoObserver && v) gridVideoObserver.observe(v); },
    initGridEventDelegation,
    changePage,
    activateCardSlides,
    buildCardDOM,
    getCatalogItemComparator,
    insertNewItemCardSmoothly,
    renderNextBatch,
    updateCardDots,
    scrollGridSlider,
    preloadGridSlide,
    handleDoubleTapLike
});

if (typeof window !== 'undefined') {
    window.updateCardDOM = updateCardDOM;
    window.changePage = changePage;
    window.getCatalogItemComparator = getCatalogItemComparator;
    window.insertNewItemCardSmoothly = insertNewItemCardSmoothly;
    window.updateCardDots = updateCardDots;
}
