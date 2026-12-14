// @ts-check
// ==========================================
// NISHA: ШТОРКА «ПОДІЛИТИСЯ» (как в Pinterest, в стиле Win95)
// ==========================================
// Снизу выезжает окно SHARE с превью карточки товара и кнопками:
// Обране (звёздочка, в зимней теме снежинка), Telegram, Instagram, копировать ссылку, «Ще» (системное меню).

import { getEscAttr, getEscHtml, getFavs, toCDN } from './product-state.js';
import { hasAction, invokeAction } from '../core/action-registry.js';
import { isSiteHackedMode, tSafe } from '../core/runtime-env.js';

const SHEET_ID = 'shareSheet';
const SCRIM_ID = 'shareSheetScrim';

/** @type {any} */
let _sheetItem = null;
/** @type {{ url: string, title: string, text: string, successMsg: string } | null} */
let _sheetPayload = null;
/** @type {Element | null} */
let _returnFocus = null;

const ICONS = {
    telegram:
        '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#29a9eb"/><path d="M5.5 11.6l11.2-4.4c.5-.2 1 .1.8.9l-1.9 9c-.1.6-.5.8-1 .5l-2.9-2.1-1.4 1.4c-.2.2-.3.3-.6.3l.2-3 5.4-4.9c.2-.2 0-.3-.3-.1l-6.7 4.2-2.9-.9c-.6-.2-.6-.6.1-.9z" fill="#fff"/></svg>',
    instagram:
        '<svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="shareIgGrad" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#feda75"/><stop offset=".35" stop-color="#fa7e1e"/><stop offset=".6" stop-color="#d62976"/><stop offset="1" stop-color="#4f5bd5"/></linearGradient></defs><rect x="1.5" y="1.5" width="21" height="21" rx="6" fill="url(#shareIgGrad)"/><rect x="6" y="6" width="12" height="12" rx="3.5" fill="none" stroke="#fff" stroke-width="1.8"/><circle cx="12" cy="12" r="2.9" fill="none" stroke="#fff" stroke-width="1.8"/><circle cx="16.3" cy="7.7" r="1" fill="#fff"/></svg>',
    link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/></svg>',
    more: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="3" y="10.5" width="4" height="4"/><rect x="10" y="10.5" width="4" height="4"/><rect x="17" y="10.5" width="4" height="4"/></svg>',
};

/**
 * @param {number} amount
 * @returns {string}
 */
function fmtPrice(amount) {
    if (typeof globalThis.formatPrice === 'function') return globalThis.formatPrice(amount);
    const cur = typeof globalThis.getCurrency === 'function' ? globalThis.getCurrency() : 'грн';
    return `${amount} ${cur}`;
}

/**
 * @param {any} item
 * @returns {boolean}
 */
function isItemFav(item) {
    try {
        return getFavs().some(id => String(id) === String(item.id));
    } catch {
        return false;
    }
}

/**
 * Собирает разметку шторки для товара.
 * @param {any} item
 * @returns {string}
 */
export function buildShareSheetHtml(item) {
    const hacked = isSiteHackedMode();
    const price = hacked ? Math.floor(Number(item.price) * 0.9) : Number(item.price);
    const oldPrice = Number(item.old_price);
    const hasOld = Number.isFinite(oldPrice) && oldPrice > price;
    const discount = hasOld ? Math.round((1 - price / oldPrice) * 100) : 0;
    const rawImg = Array.isArray(item.images) && item.images[0] ? item.images[0] : '';
    const img = rawImg ? getEscAttr(toCDN(rawImg)) : '';
    const name = getEscHtml(
        [
            item.brand &&
            !String(item.name || '')
                .toLowerCase()
                .includes(String(item.brand).toLowerCase())
                ? item.brand
                : '',
            item.name,
        ]
            .filter(Boolean)
            .join(' ')
    );
    const size = item.size ? ` · ${getEscHtml(item.size)}` : '';
    const fav = isItemFav(item);

    const t = {
        title: tSafe('product.share_sheet_title', 'ПОДІЛИТИСЯ.EXE'),
        heading: tSafe('product.share_sheet_heading', 'ЗБЕРЕГТИ АБО НАДІСЛАТИ РІЧ'),
        close: tSafe('product.share_sheet_close', 'Закрити'),
        fav: tSafe('product.fav', 'Обране'),
        copy: tSafe('product.share_copy_link', 'Копіювати посилання'),
        more: tSafe('product.share_more', 'Ще'),
    };

    return `
<div class="share-sheet-grip" data-share-grip aria-hidden="true"><i></i></div>
<div class="share-sheet-header"><span class="share-sheet-title" id="shareSheetTitle">${getEscHtml(t.title)}</span><button type="button" class="close-btn share-sheet-close" data-share-act="close" aria-label="${getEscAttr(t.close)}">X</button></div>
<div class="share-sheet-body">
  <div class="share-sheet-card">
    <div class="share-sheet-photo">
      ${img ? `<img src="${img}" alt="" decoding="async">` : ''}
      <span class="share-sheet-logo">[ NISHA ]</span>
      ${hasOld && discount > 0 ? `<span class="share-sheet-sale">-${discount}%</span>` : ''}
      <span class="share-sheet-link">${ICONS.link}nisha-store.shop</span>
    </div>
    <div class="share-sheet-name">${name}${size}</div>
    <div class="share-sheet-price">${hasOld ? `<s>${getEscHtml(fmtPrice(oldPrice))}</s>` : ''}${getEscHtml(fmtPrice(price))}</div>
  </div>
  <div class="share-sheet-heading">&gt; ${getEscHtml(t.heading)}</div>
  <div class="share-sheet-actions">
    <button type="button" class="share-sheet-btn share-sheet-fav${fav ? ' active' : ''}" data-share-act="fav" aria-pressed="${fav}"><span class="share-sheet-ico"><span class="share-sheet-fav-icon">★</span></span><span class="share-sheet-label">${getEscHtml(t.fav)}</span></button>
    <button type="button" class="share-sheet-btn" data-share-act="telegram"><span class="share-sheet-ico">${ICONS.telegram}</span><span class="share-sheet-label">Telegram</span></button>
    <button type="button" class="share-sheet-btn" data-share-act="instagram"><span class="share-sheet-ico">${ICONS.instagram}</span><span class="share-sheet-label">Instagram</span></button>
    <button type="button" class="share-sheet-btn" data-share-act="copy"><span class="share-sheet-ico">${ICONS.link}</span><span class="share-sheet-label">${getEscHtml(t.copy)}</span></button>
    <button type="button" class="share-sheet-btn" data-share-act="more"><span class="share-sheet-ico">${ICONS.more}</span><span class="share-sheet-label">${getEscHtml(t.more)}</span></button>
  </div>
</div>`;
}

/**
 * @param {string} url
 * @param {string} msg
 */
function copyLink(url, msg) {
    if (hasAction('copyToClipboard')) return invokeAction('copyToClipboard', url, msg);
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
        return navigator.clipboard
            .writeText(url)
            .then(() => {
                if (typeof globalThis.showToast === 'function') globalThis.showToast(msg, 'success');
            })
            .catch(() => {});
    }
    return undefined;
}

/**
 * Instagram не принимает ссылки через веб: копируем ссылку и отдаём фото вещи в системное меню,
 * где можно выбрать Instagram (сторис/директ). Без поддержки файлов просто открываем Instagram.
 */
async function shareToInstagram() {
    if (!_sheetItem || !_sheetPayload) return;
    const hint = tSafe('product.share_instagram_hint', 'Посилання скопійовано — встав його в Instagram');
    await copyLink(_sheetPayload.url, hint);
    const rawImg = Array.isArray(_sheetItem.images) && _sheetItem.images[0] ? toCDN(_sheetItem.images[0]) : '';
    try {
        if (
            rawImg &&
            typeof navigator !== 'undefined' &&
            typeof navigator.share === 'function' &&
            typeof navigator.canShare === 'function'
        ) {
            const blob = await fetch(rawImg).then(r => (r.ok ? r.blob() : Promise.reject(new Error('img'))));
            const ext = (blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
            const file = new File([blob], `nisha-${_sheetItem.id}.${ext}`, { type: blob.type || 'image/jpeg' });
            if (navigator.canShare({ files: [file] })) {
                await navigator.share({ files: [file] });
                return;
            }
        }
    } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
    }
    window.open('https://www.instagram.com/', '_blank', 'noopener');
}

/** Синхронизирует кнопку «Обране» в шторке с текущим избранным. */
function syncFavButton() {
    const btn = document.querySelector(`#${SHEET_ID} [data-share-act="fav"]`);
    if (!btn || !_sheetItem) return;
    const fav = isItemFav(_sheetItem);
    btn.classList.toggle('active', fav);
    btn.setAttribute('aria-pressed', String(fav));
}

/**
 * @param {Event} event
 */
async function onSheetClick(event) {
    const rawTarget = /** @type {any} */ (event.target);
    const target = /** @type {HTMLElement | null} */ (
        rawTarget && typeof rawTarget.closest === 'function' ? rawTarget.closest('[data-share-act]') : null
    );
    if (!target || !_sheetPayload) return;
    const act = target.getAttribute('data-share-act');
    const { url, title, text, successMsg } = _sheetPayload;

    if (act === 'close') {
        closeShareSheet();
    } else if (act === 'fav') {
        if (hasAction('toggleFavFromModal')) await invokeAction('toggleFavFromModal', event);
        syncFavButton();
    } else if (act === 'telegram') {
        const tgUrl = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
        window.open(tgUrl, '_blank', 'noopener');
    } else if (act === 'instagram') {
        await shareToInstagram();
    } else if (act === 'copy') {
        await copyLink(url, successMsg);
        closeShareSheet();
    } else if (act === 'more') {
        if (hasAction('shareContent')) {
            await invokeAction('shareContent', { title, text, url, fallbackMsg: successMsg });
        } else {
            await copyLink(url, successMsg);
        }
    }
}

/** @param {KeyboardEvent} event */
function onKeyDown(event) {
    if (event.key === 'Escape') {
        event.stopPropagation();
        closeShareSheet();
    }
}

/**
 * Свайп вниз за «ручку» или заголовок закрывает шторку.
 * @param {HTMLElement} sheet
 */
function bindSwipeToClose(sheet) {
    let startY = 0;
    let dy = 0;
    let dragging = false;
    sheet.addEventListener(
        'touchstart',
        e => {
            const t = /** @type {Element} */ (e.target);
            if (
                !t ||
                typeof t.closest !== 'function' ||
                !t.closest('[data-share-grip], .share-sheet-header') ||
                t.closest('button')
            )
                return;
            dragging = true;
            startY = e.touches[0].clientY;
            dy = 0;
            sheet.style.transition = 'none';
        },
        { passive: true }
    );
    sheet.addEventListener(
        'touchmove',
        e => {
            if (!dragging) return;
            dy = Math.max(0, e.touches[0].clientY - startY);
            sheet.style.transform = `translateY(${dy}px)`;
        },
        { passive: true }
    );
    sheet.addEventListener('touchend', () => {
        if (!dragging) return;
        dragging = false;
        sheet.style.transition = '';
        sheet.style.transform = '';
        if (dy > 80) closeShareSheet();
    });
}

/**
 * Открывает шторку «Поділитися» для товара.
 * @param {any} item
 * @param {{ url: string, title: string, text: string, successMsg: string }} payload
 */
export function openShareSheet(item, payload) {
    if (typeof document === 'undefined' || !item) return;
    _sheetItem = item;
    _sheetPayload = payload;
    _returnFocus = document.activeElement;

    let scrim = document.getElementById(SCRIM_ID);
    let sheet = document.getElementById(SHEET_ID);
    if (!scrim) {
        scrim = document.createElement('div');
        scrim.id = SCRIM_ID;
        scrim.className = 'share-sheet-scrim';
        scrim.addEventListener('click', closeShareSheet);
        document.body.appendChild(scrim);
    }
    if (!sheet) {
        sheet = document.createElement('div');
        sheet.id = SHEET_ID;
        sheet.className = 'share-sheet';
        sheet.setAttribute('role', 'dialog');
        sheet.setAttribute('aria-modal', 'true');
        sheet.setAttribute('aria-labelledby', 'shareSheetTitle');
        sheet.addEventListener('click', onSheetClick);
        sheet.addEventListener('keydown', onKeyDown);
        bindSwipeToClose(sheet);
        document.body.appendChild(sheet);
    }
    sheet.innerHTML = buildShareSheetHtml(item);
    scrim.hidden = false;
    sheet.hidden = false;
    // Кадр между показом и классом open — чтобы сработала анимация выезда.
    requestAnimationFrame(() => {
        scrim?.classList.add('open');
        sheet?.classList.add('open');
        /** @type {HTMLElement | null} */ (sheet?.querySelector('[data-share-act="telegram"]') || null)?.focus({
            preventScroll: true,
        });
    });
}

/** Закрывает шторку и возвращает фокус на кнопку «Поділитися». */
export function closeShareSheet() {
    if (typeof document === 'undefined') return;
    const scrim = document.getElementById(SCRIM_ID);
    const sheet = document.getElementById(SHEET_ID);
    if (!sheet || sheet.hidden) return;
    scrim?.classList.remove('open');
    sheet.classList.remove('open');
    const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    setTimeout(
        () => {
            if (scrim) scrim.hidden = true;
            sheet.hidden = true;
        },
        reduce ? 0 : 220
    );
    const back = /** @type {any} */ (_returnFocus);
    if (back && typeof back.focus === 'function') back.focus({ preventScroll: true });
    _returnFocus = null;
}
