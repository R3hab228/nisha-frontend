// @ts-check
// ==========================================
// NISHA SHARE SHEET — нижняя шторка «зберегти / відправити / сторіс» в карточке товара
// ==========================================

import { hasAction, invokeAction } from '../core/action-registry.js';
import { tSafe } from '../core/runtime-env.js';
import { pushBackLayer, removeBackLayerFromUI } from '../ui/back-gesture.js';
import { drawStory, loadStoryDecor, loadStoryPhoto, storyToBlob } from './product-story.js';

const SHEET_ID = 'nishaShareSheet';
const LAYER_KEY = 'share-sheet';
const CLOSE_MS = 200;

const FALLBACK = {
    title: 'Зберегти або відправити',
    story: 'Сторіс',
    story_hint: 'Картинка для Instagram і TikTok',
    save: 'Зберегти',
    saved: 'Збережено',
    copy: 'Копіювати',
    more: 'Ще',
    sms: 'SMS',
    close: 'Закрити',
    back: 'Назад',
    insta: 'Посилання скопійовано — встав його в Direct',
    story_title: 'Твоя сторіс',
    story_share: 'Поділитись',
    story_download: 'Зберегти картинку',
    story_loading: 'Малюємо сторіс…',
    story_error: 'Не вдалося зробити картинку. Перевір інтернет і спробуй ще раз.',
    story_link: 'Посилання на річ скопійовано — додай його стікером «Посилання»',
    story_downloaded: 'Картинку збережено',
    story_alt: 'Попередній перегляд сторіс',
    size: 'Розмір',
};

/** @param {keyof typeof FALLBACK} key */
const t = key => tSafe(`share_sheet.${key}`, FALLBACK[key]) || FALLBACK[key];

/** @param {string} body */
const svg = body =>
    `<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" focusable="false">${body}</svg>`;

const ICONS = {
    // Тот же значок избранного, что в карточке товара: серый, при сохранении красный; зимой — снежинка
    save: '<span class="fav-star-modal share-sheet-star" aria-hidden="true">★</span>',
    story: svg(
        '<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="6" y="2.5" width="12" height="19" rx="3"/><path d="M12 9v6M9 12h6"/></g>'
    ),
    telegram: svg(
        '<path fill="currentColor" d="M21.8 4.1 18.6 19.3c-.2 1.1-.9 1.3-1.8.8l-4.9-3.6-2.4 2.3c-.3.3-.5.5-1 .5l.4-5 9.1-8.2c.4-.4-.1-.6-.6-.2L6.1 13 1.3 11.5c-1-.3-1-1 .2-1.5L20.4 2.7c.9-.3 1.6.2 1.4 1.4z"/>'
    ),
    instagram: svg(
        '<g fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4.2"/></g><circle cx="17.3" cy="6.7" r="1.4" fill="currentColor"/>'
    ),
    sms: svg(
        '<path fill="currentColor" d="M4 3h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H8l-6 4V5a2 2 0 0 1 2-2zm3 5v2h10V8H7zm0 4v2h7v-2H7z"/>'
    ),
    copy: svg(
        '<g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M9.5 14.5l5-5"/><path d="M11 7l2.5-2.5a4.2 4.2 0 0 1 6 6L17 13"/><path d="M13 17l-2.5 2.5a4.2 4.2 0 0 1-6-6L7 11"/></g>'
    ),
    more: svg(
        '<g fill="currentColor"><rect x="3" y="10" width="4" height="4"/><rect x="10" y="10" width="4" height="4"/><rect x="17" y="10" width="4" height="4"/></g>'
    ),
};

/** @type {((e: KeyboardEvent) => void) | null} */
let keyHandler = null;
/** @type {HTMLElement | null} */
let returnFocus = null;

/** Звук интерфейса сайта (выключается общим переключателем звуков в профиле). */
const sound = (/** @type {string} */ name) => invokeAction('playSound', name, { kind: 'ui' });

/** Закрывает шторку той же анимацией, что и остальные окна сайта. */
export function closeShareSheet({ fromBack = false, instant = false } = {}) {
    const root = document.getElementById(SHEET_ID);
    if (!root) return;
    root.removeAttribute('id');
    if (keyHandler) document.removeEventListener('keydown', keyHandler, true);
    keyHandler = null;
    if (!fromBack) removeBackLayerFromUI(LAYER_KEY);
    returnFocus?.focus?.({ preventScroll: true });
    const reduced =
        typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (instant || reduced) {
        root.remove();
        return;
    }
    root.classList.add('is-closing');
    setTimeout(() => root.remove(), CLOSE_MS);
}

/** @param {string} url @param {string} msg */
async function copyLink(url, msg) {
    if (hasAction('copyToClipboard')) await invokeAction('copyToClipboard', url, msg);
    else await navigator.clipboard?.writeText(url);
}

const isFavActive = () => Boolean(document.getElementById('modalFavStar')?.classList.contains('active'));
/** @param {string} id */
const textOf = id => document.getElementById(id)?.textContent?.trim() || '';

/** Пункты меню из шапки сайта (на текущем языке) — для картинки сторис. */
function siteNav() {
    return Array.from(document.querySelectorAll('.top-nav a'), link => {
        const action = link.getAttribute('data-action') || '';
        /** @type {'text'|'reviews'|'orders'|'profile'} */
        const kind =
            action === 'open-reviews'
                ? 'reviews'
                : action === 'open-orders'
                  ? 'orders'
                  : action === 'open-profile'
                    ? 'profile'
                    : 'text';
        const label = link.querySelector('[data-i18n]') || link;
        return { kind, text: (label.textContent || '').trim().toUpperCase() };
    }).filter(item => item.text);
}

/** Фото, которое сейчас открыто в галерее товара. */
function currentPhotoSrc() {
    const slides = document.querySelectorAll('#sliderWrapper .slide');
    const index = (Number.parseInt(textOf('photoCounter') || '1', 10) || 1) - 1;
    const slide = slides[index] || slides[0];
    return slide?.querySelector('img')?.getAttribute('src') || '';
}

/** Свайп вниз: шторка едет за пальцем и закрывается, если утянули достаточно. */
/** @param {HTMLElement} panel */
function bindDrag(panel) {
    let startY = 0;
    let shift = 0;
    let armed = false;
    panel.addEventListener(
        'touchstart',
        /** @param {TouchEvent} e */
        e => {
            armed = panel.scrollTop <= 0;
            startY = e.touches[0].clientY;
            shift = 0;
        },
        { passive: true }
    );
    panel.addEventListener(
        'touchmove',
        /** @param {TouchEvent} e */
        e => {
            if (!armed) return;
            shift = Math.max(0, e.touches[0].clientY - startY);
            if (!shift) return;
            if (e.cancelable) e.preventDefault();
            panel.style.animation = 'none';
            panel.style.transition = 'none';
            panel.style.transform = `translateY(${shift}px)`;
        },
        { passive: false }
    );
    const release = () => {
        if (!armed) return;
        armed = false;
        panel.style.transition = '';
        if (shift <= 90) {
            panel.style.transform = '';
            return;
        }
        // Доезжает вниз с того места, где отпустили палец, а не прыгает обратно
        panel.style.transform = 'translateY(100%)';
        closeShareSheet();
    };
    panel.addEventListener('touchend', release, { passive: true });
    panel.addEventListener('touchcancel', release, { passive: true });
}

/**
 * Экран «Сторіс» внутри шторки. Картинка готовится заранее, чтобы «Поділитись»
 * открывало системное меню сразу по нажатию (iOS и Android требуют живой жест).
 */
async function showStory(/** @type {HTMLElement} */ root, /** @type {string} */ url) {
    const find = (/** @type {string} */ selector) => /** @type {HTMLElement} */ (root.querySelector(selector));
    const main = find('[data-view="main"]');
    const view = find('[data-view="story"]');
    main.hidden = true;
    view.hidden = false;
    find('.share-sheet-back').hidden = false;

    const status = find('.share-story-status');
    const stage = find('.share-story-stage');
    const shareBtn = /** @type {HTMLButtonElement} */ (find('[data-share="story-send"]'));
    const saveBtn = /** @type {HTMLButtonElement} */ (find('[data-share="story-download"]'));
    status.textContent = t('story_loading');
    status.hidden = false;
    stage.replaceChildren();
    shareBtn.disabled = true;
    saveBtn.disabled = true;

    try {
        const theme = document.documentElement.getAttribute('data-theme') === 'winter' ? 'winter' : 'classic';
        const [photo, decor] = await Promise.all([loadStoryPhoto(currentPhotoSrc()), loadStoryDecor(theme)]);
        const canvas = drawStory({
            photo,
            name: textOf('modalItemTitle'),
            price: textOf('modalItemPrice'),
            size: textOf('modalItemSizeDesc'),
            sizeLabel: t('size'),
            condition: textOf('modalItemCond'),
            brand: textOf('modalItemBrand'),
            ticker: document.querySelector('.marquee-content')?.textContent?.trim() || '',
            copyright: document.querySelector('[data-i18n="footer.copyright"]')?.textContent?.trim() || '',
            nav: siteNav(),
            theme,
            decor,
        });
        const blob = await storyToBlob(canvas);
        const file = new File([blob], 'nisha-story.jpg', { type: 'image/jpeg' });
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', t('story_alt'));
        stage.replaceChildren(canvas);
        status.hidden = true;

        const canSend = typeof navigator.share === 'function' && Boolean(navigator.canShare?.({ files: [file] }));
        shareBtn.hidden = !canSend;
        shareBtn.disabled = !canSend;
        saveBtn.disabled = false;

        shareBtn.onclick = () => {
            // Без await перед share(): иначе браузер потеряет «жест пользователя»
            copyLink(url, t('story_link')).catch(() => {});
            navigator.share({ files: [file] }).catch(() => {});
        };
        saveBtn.onclick = () => {
            const href = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = href;
            link.download = file.name;
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(href), 30000);
            if (hasAction('showToast')) invokeAction('showToast', t('story_downloaded'), 'success');
        };
    } catch (err) {
        console.warn('[Story] build failed:', err);
        status.textContent = t('story_error');
    }
}

function showMain(/** @type {HTMLElement} */ root) {
    const find = (/** @type {string} */ selector) => /** @type {HTMLElement} */ (root.querySelector(selector));
    find('[data-view="story"]').hidden = true;
    find('[data-view="main"]').hidden = false;
    find('.share-sheet-back').hidden = true;
    find('.share-sheet').focus({ preventScroll: true });
}

/**
 * @param {{ url: string, title: string, text: string, copiedMsg: string }} data
 * @returns {boolean} false, если показать шторку негде (тогда работает обычный «Поделиться»)
 */
export function openShareSheet({ url, title, text, copiedMsg }) {
    if (
        typeof document === 'undefined' ||
        !document.body ||
        !document.querySelector?.('#productModal #actionButtonsRow')
    )
        return false;
    closeShareSheet({ instant: true });

    const link = encodeURIComponent(url);
    const smsBody = encodeURIComponent(`${text} ${url}`);
    /**
     * @param {keyof typeof ICONS} key
     * @param {string} label
     */
    const button = (key, label) =>
        `<button type="button" class="accept-btn share-sheet-btn" data-share="${key}"><span class="share-sheet-icon">${ICONS[key]}</span><span class="share-sheet-label">${label}</span></button>`;

    const root = document.createElement('div');
    root.id = SHEET_ID;
    root.className = 'share-sheet-overlay';
    root.setAttribute('data-lenis-prevent', '');
    root.innerHTML = `
        <div class="modal-window share-sheet" role="dialog" aria-modal="true" aria-labelledby="shareSheetTitle" tabindex="-1">
            <div class="modal-header share-sheet-header">
                <span class="modal-title">SHARE.EXE</span>
                <div class="share-sheet-tools">
                    <button type="button" class="close-btn share-sheet-back" data-share="back" hidden>&lt;</button>
                    <button type="button" class="close-btn" data-share="close">X</button>
                </div>
            </div>
            <div class="share-sheet-body" data-view="main">
                <h3 id="shareSheetTitle" class="share-sheet-heading">[ ${t('title')} ]</h3>
                <figure class="share-sheet-preview">
                    <img alt="">
                    <figcaption><span class="share-sheet-name"></span><span class="share-sheet-price"></span><span class="share-sheet-domain">nisha-store.shop</span></figcaption>
                </figure>
                <button type="button" class="buy-tg-btn share-sheet-story" data-share="story">
                    <span class="share-sheet-icon">${ICONS.story}</span>
                    <span><b>${t('story')}</b><small>${t('story_hint')}</small></span>
                </button>
                <div class="share-sheet-grid">
                    ${button('save', t('save'))}${button('telegram', 'Telegram')}${button('instagram', 'Instagram')}
                    ${button('sms', t('sms'))}${button('copy', t('copy'))}${button('more', t('more'))}
                </div>
            </div>
            <div class="share-sheet-body" data-view="story" hidden>
                <h3 class="share-sheet-heading">[ ${t('story_title')} ]</h3>
                <p class="share-story-status" role="status"></p>
                <div class="share-story-stage"></div>
                <div class="share-story-actions">
                    <button type="button" class="buy-tg-btn share-story-btn is-primary" data-share="story-send">${t('story_share')}</button>
                    <button type="button" class="accept-btn share-story-btn" data-share="story-download">${t('story_download')}</button>
                </div>
            </div>
        </div>`;

    const find = (/** @type {string} */ selector) => /** @type {HTMLElement} */ (root.querySelector(selector));
    find('[data-share="close"]').setAttribute('aria-label', t('close'));
    find('[data-share="back"]').setAttribute('aria-label', t('back'));
    const img = /** @type {HTMLImageElement} */ (find('img'));
    const photo = currentPhotoSrc();
    if (photo) img.src = photo;
    else {
        img.remove();
        find('[data-share="story"]').hidden = true;
    }
    find('.share-sheet-name').textContent = textOf('modalItemTitle') || title;
    find('.share-sheet-price').textContent = textOf('modalItemPrice');

    const saveBtn = find('[data-share="save"]');
    const syncSave = () => {
        const active = isFavActive();
        find('.share-sheet-star').classList.toggle('active', active);
        saveBtn.setAttribute('aria-pressed', String(active));
        find('[data-share="save"] .share-sheet-label').textContent = active ? t('saved') : t('save');
    };
    syncSave();

    root.addEventListener('click', async event => {
        event.stopPropagation();
        const target = /** @type {HTMLElement} */ (event.target);
        if (target === root) return closeShareSheet();
        const key = target.closest('[data-share]')?.getAttribute('data-share');
        if (!key || key.startsWith('story-')) return;

        if (['save', 'story', 'back', 'telegram', 'sms'].includes(key)) sound('menu');
        if (key === 'save') {
            await invokeAction('toggleFavFromModal', event);
            syncSave();
            return;
        }
        if (key === 'story') return showStory(root, url);
        if (key === 'back') return showMain(root);

        closeShareSheet();
        if (key === 'telegram') {
            window.open(`https://t.me/share/url?url=${link}&text=${encodeURIComponent(text)}`, '_blank', 'noopener');
        } else if (key === 'instagram') {
            // Instagram не принимает ссылки с сайтов: копируем и открываем Direct
            await copyLink(url, t('insta'));
            window.open('https://www.instagram.com/direct/inbox/', '_blank', 'noopener');
        } else if (key === 'sms') {
            window.location.href = `sms:?&body=${smsBody}`;
        } else if (key === 'copy') {
            await copyLink(url, copiedMsg);
        } else if (key === 'more') {
            if (hasAction('shareContent'))
                await invokeAction('shareContent', { title, text, url, fallbackMsg: copiedMsg });
            else await copyLink(url, copiedMsg);
        }
    });

    bindDrag(find('.share-sheet'));

    keyHandler = e => {
        if (e.key === 'Escape') {
            e.stopPropagation();
            closeShareSheet();
            return;
        }
        if (e.key !== 'Tab') return;
        // Фокус не уходит за пределы шторки
        const items = Array.from(root.querySelectorAll('button:not([disabled])')).filter(
            el => /** @type {HTMLElement} */ (el).offsetParent !== null
        );
        if (!items.length) return;
        const index = items.indexOf(/** @type {Element} */ (document.activeElement));
        const next = e.shiftKey ? index - 1 : index + 1;
        if (index === -1 || next < 0 || next >= items.length) {
            e.preventDefault();
            /** @type {HTMLElement} */ (items[e.shiftKey ? items.length - 1 : 0]).focus();
        }
    };
    document.addEventListener('keydown', keyHandler, true);

    returnFocus = /** @type {HTMLElement | null} */ (document.activeElement);
    document.body.appendChild(root);
    pushBackLayer({ key: LAYER_KEY, type: 'modal', onBackClose: () => closeShareSheet({ fromBack: true }) });
    find('.share-sheet').focus({ preventScroll: true });
    sound('start');
    return true;
}
