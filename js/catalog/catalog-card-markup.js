// @ts-check
// ==========================================
// NISHA CATALOG — ЧИСТАЯ РАЗМЕТКА И DOM-СБОРКА КАРТОЧЕК ТОВАРОВ
// ==========================================

import { getCatalogStore } from './catalog-state.js';
import { toCDN } from './media-prefetch.js';
import { decodeThumbHashToDataUrl } from './thumbhash-preview.js';
import { hasAction, invokeAction, resolveAction } from '../core/action-registry.js';
import { getRuntimeFavorites } from '../core/runtime-env.js';
import { getAcceptedBargain } from '../core/bargain-storage.js';
import { registerCardHover } from './card-hover.js';

/** @param {any} str */
function fallbackEscHtml(str) {
    return String(str ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

/** @param {any} v */
export function escCardHtml(v) {
    return hasAction('escapeHtml') ? invokeAction('escapeHtml', v) : fallbackEscHtml(v);
}

/** @param {any} v */
function escCardAttr(v) {
    return hasAction('escapeAttr') ? invokeAction('escapeAttr', v) : fallbackEscHtml(v);
}

/**
 * Читает сохранённую персональную цену по принятому торгу (sessionStorage / localStorage).
 * @param {any} item
 * @returns {any}
 */
export function readAcceptedBargain(item) {
    if (!item || item.id === undefined || item.id === null) return null;
    return getAcceptedBargain(item.id);
}

/**
 * Проверяет, включён ли торг на товаре (по флагам БД или тегу [ТОРГ] в описании).
 * @param {any} item
 * @returns {boolean}
 */
export function isItemBargainEnabled(item) {
    if (!item) return false;
    if (item.is_bargain || item.min_bargain_price) return true;
    return typeof item.description === 'string' && /\[ТОРГ(?:\b|:)/i.test(item.description);
}

/**
 * Генерирует HTML-разметку статус-бейджей карточки товара (SOLD, RESERVED, TOP, SALE, HOT, BID).
 * @param {any} item
 * @returns {string}
 */
export function buildStatusBadgeHtml(item) {
    if (!item) return '';
    if (item.status === 'sold') {
        return '<div class="sold-badge">SOLD</div>';
    }
    if (item.status === 'reserved') {
        return '<div class="reserved-badge">RESERVED</div>';
    }

    const hasSale = !!item.is_sale;
    const hasHot = (item.views_count || 0) >= 25;
    const isTop = item.is_top === true && item.top_until && Date.parse(item.top_until) > Date.now();
    const hasBargain = isItemBargainEnabled(item);
    if (!hasSale && !hasHot && !isTop && !hasBargain) return '';

    const parts = [];
    if (isTop) {
        parts.push('<span class="status-item status-top"><svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg> TOP</span>');
    }
    if (hasSale) {
        parts.push('<span class="status-item status-sale">% SALE</span>');
    }
    if (hasHot) {
        const chartSvg = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"></polyline><polyline points="17 6 23 6 23 12"></polyline></svg>';
        parts.push(`<span class="status-item status-hot">${chartSvg} HOT</span>`);
    }
    if (hasBargain) {
        const gavelSvg = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m14.5 12.5-8 8a2.119 2.119 0 1 1-3-3l8-8"/><path d="m16 16 6-6"/><path d="m8 8 6-6"/><path d="m9 7 8 8"/><path d="m21 11-8-8"/></svg>';
        parts.push(`<span class="status-item status-bid">${gavelSvg} BID</span>`);
    }
    return `<div class="system-status-bar">${parts.join('<div class="status-divider"></div>')}</div>`;
}

/**
 * Генерирует HTML-разметку цены карточки с учётом принятого торга или скидки.
 * @param {any} item
 * @param {string} [curr='грн']
 * @returns {string}
 */
export function buildCardPriceHtml(item, curr = 'грн') {
    const formatPriceFn = resolveAction('formatPrice') || ((/** @type {any} */ val) => `${val} ${curr}`);

    const savedBargain = readAcceptedBargain(item);
    if (savedBargain && savedBargain.acceptedPrice) {
        const fOldB = formatPriceFn(savedBargain.originalPrice || item.price);
        const fAccB = formatPriceFn(savedBargain.acceptedPrice);
        return `<span class="card-old-price card-old-price--bargain">${fOldB}</span><span class="card-current-price card-current-price--bargain">${fAccB}</span>`;
    }
    if (item.is_sale && item.old_price) {
        const fOld = formatPriceFn(item.old_price);
        const fPrice = formatPriceFn(item.price);
        return `<span class="card-old-price card-old-price--sale">${fOld}</span><span class="card-current-price card-current-price--sale">${fPrice}</span>`;
    }
    const fPrice = formatPriceFn(item.price);
    return `<span class="card-current-price">${fPrice}</span>`;
}

/**
 * Ленивый кэш просмотренных товаров (`nisha_seen_items`) на `window._seenItemsSet`.
 * @returns {Set<string>}
 */
export function getSeenItemsSet() {
    if (!window._seenItemsSet) {
        try {
            const store = getCatalogStore();
            const parsedSeen = store ? store.getJSON('nisha_seen_items', []) : [];
            window._seenItemsSet = new Set(Array.isArray(parsedSeen) ? parsedSeen.map(String) : []);
        } catch {
            window._seenItemsSet = new Set();
        }
    }
    return window._seenItemsSet;
}

/**
 * Создаёт DOM-элемент карточки товара для сетки каталога.
 * @param {any} item
 * @param {number} [idx=0]
 * @returns {HTMLElement|null}
 */
export function buildCardDOM(item, idx = 0) {
    if (!item || !item.id || typeof document === 'undefined') return null;
    const itemIdStr = String(item.id);
    const curr = (typeof globalThis.getCurrency === 'function') ? globalThis.getCurrency() : 'грн';
    const sizePrefix = (typeof i18next !== 'undefined') ? i18next.t('grid.size_prefix', { defaultValue: 'Размер: ' }) : 'Размер: ';
    const addToCartText = (typeof i18next !== 'undefined') ? i18next.t('product.add_to_cart', { defaultValue: 'В КОРЗИНУ' }) : 'В КОРЗИНУ';

    const seenSet = getSeenItemsSet();
    const userFavs = getRuntimeFavorites();
    const favSet = new Set(Array.isArray(userFavs) ? userFavs.map(String) : []);

    const badgeHTML = buildStatusBadgeHtml(item);
    const thumbsArray = (item.thumbnails && item.thumbnails.length > 0) ? item.thumbnails : (item.images && item.images.length > 0 ? item.images : []);
    let slidesStr = '';
    let dotsStr = '';

    const safeBrand = (item.brand || '').trim();
    const safeName = (item.name || '').trim();
    const baseAlt = [safeBrand, safeName].filter(Boolean).join(' ') || 'Винтажная одежда NISHA';
    const cleanAlt = fallbackEscHtml(baseAlt);

    const buildCardSrcSet = (/** @type {any} */ rawUrl) => {
        if (!rawUrl || typeof rawUrl !== 'string' || rawUrl.endsWith('.mp4') || rawUrl.endsWith('.webm') || rawUrl.endsWith('.svg')) return '';
        return [320, 480, 640]
            .map(w => `${toCDN(rawUrl, { isThumb: true, width: w, quality: 82 })} ${w}w`)
            .join(', ');
    };

    const thumbBlurDataUrl = item && item.thumbhash ? decodeThumbHashToDataUrl(item.thumbhash) : '';
    const thumbBlurStyleAttr = thumbBlurDataUrl
        ? ` style="background-image:url('${escCardAttr(thumbBlurDataUrl)}');background-size:cover;background-position:center;"`
        : '';
    const thumbBlurClass = thumbBlurDataUrl ? ' has-thumbhash' : '';

    thumbsArray.forEach((/** @type {any} */ thumbUrl, /** @type {number} */ thumbIdx) => {
        const rawVidUrl = (item.images && item.images[thumbIdx]) ? item.images[thumbIdx] : thumbUrl;
        const isVid = typeof rawVidUrl === 'string' && rawVidUrl.endsWith('.mp4');
        const cdnThumb = toCDN(thumbUrl, { isThumb: true, width: 480, quality: 82 });
        const cardSrcSet = isVid ? '' : buildCardSrcSet(thumbUrl);
        const srcsetAttr = cardSrcSet ? ` srcset="${escCardAttr(cardSrcSet)}" sizes="(max-width: 900px) 46vw, 260px"` : '';
        const dataSrcsetAttr = cardSrcSet ? ` data-srcset="${escCardAttr(cardSrcSet)}" sizes="(max-width: 900px) 46vw, 260px"` : '';
        const cdnVidUrl = toCDN(rawVidUrl);
        const slideAlt = cleanAlt + (thumbIdx > 0 ? ` - фото ${thumbIdx + 1}` : '');

        if (isVid) {
            slidesStr += `
                <div class="card-slide card-slide--video ${thumbIdx === 0 ? 'img-8bit-loading' : ''}">
                    <video class="grid-lazy-video" src="${escCardAttr(cdnVidUrl)}#t=0.001" muted loop playsinline preload="none"></video>
                </div>`;
        } else if (thumbIdx === 0) {
            const firstLoadAttr = (idx < 4) ? 'fetchpriority="high"' : 'loading="lazy"';
            slidesStr += `
                <div class="card-slide img-8bit-loading${thumbBlurClass}"${thumbBlurStyleAttr}>
                   <img class="card-slide-img" src="${escCardAttr(cdnThumb)}"${srcsetAttr} data-fallback-src="${escCardAttr(cdnVidUrl || '')}" ${firstLoadAttr} decoding="async" alt="${slideAlt}">
                </div>`;
        } else {
            slidesStr += `
                <div class="card-slide">
                   <img class="card-slide-img" data-src="${escCardAttr(cdnThumb)}"${dataSrcsetAttr} data-fallback-src="${escCardAttr(cdnVidUrl || '')}" loading="lazy" decoding="async" alt="${slideAlt}">
                </div>`;
        }
        dotsStr += `<div class="card-dot ${thumbIdx === 0 ? 'active' : ''}"></div>`;
    });

    const starClass = favSet.has(itemIdStr) ? 'fav-star active' : 'fav-star';
    const isUnseen = !seenSet.has(itemIdStr) && item.status === 'available';
    const pulseClass = isUnseen ? 'unseen-pulse' : '';
    const statusClass = item.status === 'sold' ? 'sold-out' : (item.status === 'reserved' ? 'reserved-item' : '');

    const card = document.createElement('div');
    card.className = ['item-card', statusClass, pulseClass].filter(Boolean).join(' ');
    card.setAttribute('data-id', item.id);
    if (item && item.id && card.style && typeof card.style.setProperty === 'function') {
        const safeId = String(item.id).replace(/[^a-zA-Z0-9_-]/g, '_');
        card.style.setProperty('view-transition-name', 'item-' + safeId);
    }

    const priceHTML = buildCardPriceHtml(item, curr);
    const safeItemIdAttr = escCardAttr(item.id);

    // Второе фото при наведении (только ПК: CSS показывает его при hover + pointer:fine).
    // Грузится заранее (js/catalog/card-hover.js) через data-hover-src: не data-src, его забирает activateCardSlides.
    let hoverImgHTML = '';
    const secondThumb = thumbsArray.length > 1 ? thumbsArray[1] : null;
    const secondRaw = (item.images && item.images[1]) ? item.images[1] : secondThumb;
    const secondIsVideo = typeof secondRaw === 'string' && (secondRaw.endsWith('.mp4') || secondRaw.endsWith('.webm'));
    if (typeof secondThumb === 'string' && secondThumb && !secondIsVideo) {
        const hoverSrc = toCDN(secondThumb, { isThumb: true, width: 480, quality: 82 });
        const hoverSrcSet = buildCardSrcSet(secondThumb);
        const hoverSrcSetAttr = hoverSrcSet ? ` data-hover-srcset="${escCardAttr(hoverSrcSet)}" sizes="(max-width: 900px) 46vw, 260px"` : '';
        hoverImgHTML = `<img class="card-hover-img" data-hover-src="${escCardAttr(hoverSrc)}"${hoverSrcSetAttr} alt="" aria-hidden="true" decoding="async">`;
    }

    let controlsHTML = '';
    if (thumbsArray.length > 1) {
        controlsHTML = `
            <div class="grid-slider-btn prev" role="button" aria-label="Предыдущее фото" data-action="scroll-grid-slider" data-hover-action="preload-grid-slide" data-id="${safeItemIdAttr}" data-dir="-1">&#10094;</div>
            <div class="grid-slider-btn next" role="button" aria-label="Следующее фото" data-action="scroll-grid-slider" data-hover-action="preload-grid-slide" data-id="${safeItemIdAttr}" data-dir="1">&#10095;</div>
            <div class="card-dots-container" id="dots-${safeItemIdAttr}">${dotsStr}</div>
        `;
    }

    card.innerHTML = `
        ${badgeHTML}
        <div class="${starClass}" role="button" aria-label="В избранное" data-action="toggle-fav" data-id="${safeItemIdAttr}">★</div>
        <div class="card-slider-wrapper">
            <div class="card-slider-container" id="slider-${safeItemIdAttr}" data-item-id="${safeItemIdAttr}">
                ${slidesStr}
            </div>
            ${hoverImgHTML}
            ${controlsHTML}
        </div>
        <div class="item-info">
            <h3 class="item-title">${escCardHtml(item.name || '')}</h3>
            <div class="item-price">${priceHTML}</div>
            <div class="item-size"><span data-i18n="grid.size_prefix">${escCardHtml(sizePrefix)}</span>${escCardHtml(item.size || '')}</div>
            <div class="item-footer"><span class="item-footer-brand" title="${escCardAttr(item.brand || '')}">${escCardHtml(item.brand || '')}</span><span class="item-footer-cond">${escCardHtml(item.condition || '')}</span></div>
        </div>
        <button class="grid-cart-btn${item.status === 'sold' ? ' grid-cart-btn--hidden' : ''}" data-i18n="product.add_to_cart" data-action="add-to-cart" data-id="${safeItemIdAttr}">${escCardHtml(addToCartText)}</button>
    `;

    if (hoverImgHTML) registerCardHover(card);
    return card;
}
