// @ts-check
// ==========================================
// NISHA CATALOG — клавиши ленты (ПК): ← и → вместе — зум фото, F — в избранное
// ==========================================
// Товар — строка, выбранная стрелками в «Таблице», или карточка/строка под мышью.
// Открывается тот же зум, что и в окне товара (PhotoSwipe), с того фото, что сейчас видно в карточке.
// Esc закрывает зум — сразу обратно в ленту (окно товара не открывается).

import { toCDN } from './media-prefetch.js';

const isVideoUrl = (/** @type {string} */ u) => /\.(?:mp4|webm)(?:$|[?#])/i.test(u);

/** @type {Set<string>} */
const held = new Set();
let fired = false;

function reset() {
    held.clear();
    fired = false;
}

function isDesktopPointer() {
    try {
        return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    } catch {
        return false;
    }
}

/** Клавиши не трогаем, если человек печатает или открыто окно/панель/зум. */
function isBusy() {
    const el = /** @type {HTMLElement | null} */ (document.activeElement);
    if (el && (el.isContentEditable || /^(?:INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return true;
    if (document.body && document.body.style.overflow === 'hidden') return true;
    return Boolean(document.querySelector('.modal-overlay.is-open, .modal-overlay.closing, dialog[open], .pswp--open'));
}

/** Карточка, к которой относится сочетание: выбранная стрелками, иначе под мышью. */
export function findFeedZoomCard() {
    const grid = document.getElementById('itemsGrid');
    if (!grid) return null;
    return /** @type {HTMLElement | null} */ (
        grid.querySelector(':scope > .item-card.is-kbd-active[data-id]')
        || grid.querySelector(':scope > .item-card[data-id]:hover')
    );
}

/**
 * Список фото товара для зума и номер фото, видимого сейчас в карточке.
 * @param {any} item
 * @param {HTMLElement | null} card
 * @returns {{ items: Array<{src:string, msrc?:string, width:number, height:number}>, start: number }}
 */
export function buildFeedZoomItems(item, card) {
    const images = Array.isArray(item && item.images) ? item.images : [];
    const thumbs = Array.isArray(item && item.thumbnails) ? item.thumbnails : [];
    const media = images.length ? images : thumbs;

    // Какое фото показано в карточке (лента листается горизонтальным скроллом)
    let visibleMediaIdx = 0;
    const container = card && /** @type {HTMLElement | null} */ (card.querySelector('.card-slider-container'));
    if (container && container.clientWidth > 0) {
        visibleMediaIdx = Math.max(0, Math.min(media.length - 1, Math.round(container.scrollLeft / container.clientWidth)));
    }
    // Слайды карточки идут в том же порядке, что и медиа товара (видео — без картинки)
    const cardSlides = card ? [...card.querySelectorAll('.card-slider-container > .card-slide')] : [];

    /** @type {Array<{src:string, msrc?:string, width:number, height:number}>} */
    const items = [];
    let start = 0;
    media.forEach((/** @type {any} */ raw, /** @type {number} */ idx) => {
        if (typeof raw !== 'string' || !raw || isVideoUrl(raw)) return;
        const src = toCDN(raw);
        if (!src) return;
        if (idx <= visibleMediaIdx) start = items.length;
        // Пропорции — по уже загруженной миниатюре карточки; точный размер подставится после загрузки
        const thumbImg = /** @type {HTMLImageElement | null} */ (cardSlides[idx] ? cardSlides[idx].querySelector('img.card-slide-img') : null);
        const tw = thumbImg && thumbImg.naturalWidth;
        const th = thumbImg && thumbImg.naturalHeight;
        const width = tw && th ? 1600 : 1200;
        const height = tw && th ? Math.round(1600 * (th / tw)) : 1200;
        const thumbRaw = thumbs[idx] || raw;
        items.push({ src, msrc: toCDN(thumbRaw, { isThumb: true, width: 480, quality: 82 }), width, height });
    });
    return { items, start };
}

async function openFeedZoom() {
    const card = findFeedZoomCard();
    if (!card) return false;
    const id = card.getAttribute('data-id');
    const all = /** @type {any[]} */ ((/** @type {any} */ (window)).allItems || []);
    const item = all.find((i) => String(i.id) === String(id));
    if (!item) return false;
    const { items, start } = buildFeedZoomItems(item, card);
    if (!items.length) return false;
    // Подсказку «ЗАМЕРЫ» под мышью прячем, чтобы не висела поверх зума
    const g = /** @type {any} */ (window);
    if (typeof g.hideItemMeasurementsTooltip === 'function') {
        try { g.hideItemMeasurementsTooltip(); } catch {}
    }
    const gallery = await import('../product/product-gallery.js');
    await gallery.openPhotoSwipeGallery(items, start);
    return true;
}

/** @param {KeyboardEvent} e */
export function handleFeedZoomKeydown(e) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    // Пока сочетание ещё зажато, автоповтор не должен листать только что открытый зум
    if (fired) {
        if (document.querySelector('.pswp--open') && (e.repeat || held.has(e.key))) {
            e.preventDefault();
            e.stopImmediatePropagation();
        }
        held.add(e.key);
        return;
    }
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !isDesktopPointer() || isBusy()) return;
    const other = e.key === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft';
    held.add(e.key);
    if (!held.has(other)) return;
    if (!findFeedZoomCard()) return;
    e.preventDefault();
    fired = true;
    openFeedZoom().catch(() => {});
}

/** @param {KeyboardEvent} e */
export function handleFeedZoomKeyup(e) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    held.delete(e.key);
    if (held.size === 0) fired = false;
}

/**
 * F — в избранное / из избранного у выбранного товара (строка стрелками или карточка под мышью).
 * По физической клавише (e.code), поэтому работает и в русской раскладке («А»).
 * Нажимаем ту же звезду, что и мышью: вход, звук, анимация и счётчик — как обычно.
 * @param {KeyboardEvent} e
 */
export function handleFeedFavKeydown(e) {
    if (e.code !== 'KeyF' || e.repeat) return;
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !isDesktopPointer() || isBusy()) return;
    const card = findFeedZoomCard();
    const star = card && /** @type {HTMLElement | null} */ (card.querySelector('.fav-star[data-action="toggle-fav"]'));
    if (!star) return;
    e.preventDefault();
    star.click();
}

let bound = false;
export function initFeedZoom() {
    if (bound || typeof window === 'undefined') return;
    bound = true;
    document.addEventListener('keydown', handleFeedFavKeydown);
    // Фаза захвата: keyup не потеряется, а автоповтор перехватим раньше зума
    window.addEventListener('keydown', handleFeedZoomKeydown, true);
    window.addEventListener('keyup', handleFeedZoomKeyup, true);
    window.addEventListener('blur', reset);
    document.addEventListener('visibilitychange', reset);
}
