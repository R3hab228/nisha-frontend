// @ts-check
// ==========================================
// NISHA REVIEWS — полный отзыв в отдельном окне поверх REVIEWS.TXT
// ==========================================
// Выглядит как окно рассылки (терминальная коробка), с крестиком «X», как у всех окон сайта.
// Закрывается крестиком, кликом по фону и Esc (Esc — общий обработчик в windows.js:
// он закрывает верхний .terminal-modal-overlay через _nishaDismiss, окно отзывов под ним остаётся).

const OVERLAY_CLASS = 'review-detail-overlay';

/**
 * @typedef {object} ReviewDetailView
 * @property {string} authorHtml  уже экранированное имя
 * @property {string} dateText    уже экранированная дата
 * @property {string} textHtml    уже экранированный текст
 * @property {string} [imgSrc]    уже экранированный адрес миниатюры товара
 * @property {string} zoomTitle   уже экранированная подсказка «Збільшити фото»
 * @property {string} closeLabel  уже экранированная надпись «Закрити»
 */

/** @param {ReviewDetailView} v */
export function buildReviewDetailHtml(v) {
    const thumb = v.imgSrc
        ? `<img class="review-item-thumb review-detail-thumb" src="${v.imgSrc}" alt="" decoding="async" data-action="open-review-image" data-img="${v.imgSrc}" title="${v.zoomTitle}">`
        : '';
    // Та же форма, что у карточки в ленте отзывов (шапка: имя+дата слева, фото справа), только крупнее.
    // Своя рамка, а не .success-terminal-box: темы (зима) переделывают терминальные окна целиком.
    return `
        <div class="review-detail-box" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="reviewDetailAuthor">
            <div class="review-detail-head">
                <div class="review-detail-meta">
                    <div class="review-detail-author" id="reviewDetailAuthor">${v.authorHtml}</div>
                    <div class="review-detail-date">${v.dateText}</div>
                </div>
                ${thumb}
                <button type="button" class="close-btn review-detail-close" aria-label="${v.closeLabel}" title="${v.closeLabel}">X</button>
            </div>
            <div class="review-detail-text">${v.textHtml}</div>
        </div>`;
}

/** Закрыть открытое окно отзыва, если есть. */
export function closeReviewDetail() {
    document.querySelectorAll('.' + OVERLAY_CLASS).forEach(el => {
        const anyEl = /** @type {any} */ (el);
        if (typeof anyEl._nishaDismiss === 'function') anyEl._nishaDismiss();
        else el.remove();
    });
}

/**
 * @param {ReviewDetailView} view
 * @param {HTMLElement | null} [returnFocusEl] куда вернуть фокус после закрытия
 * @param {HTMLElement | null} [host] куда вставить окно. Внутри окна REVIEWS.TXT — чтобы защита
 *   от «сквозных» кликов (helpers-delegation) пропускала кнопки зума и товара.
 */
export function openReviewDetail(view, returnFocusEl = null, host = null) {
    if (typeof document === 'undefined') return null;
    closeReviewDetail();

    const overlay = document.createElement('div');
    overlay.className = 'terminal-modal-overlay ' + OVERLAY_CLASS;
    overlay.innerHTML = buildReviewDetailHtml(view);
    (host || document.body).appendChild(overlay);

    const ctrl = new AbortController();
    let closed = false;
    const close = () => {
        if (closed) return;
        closed = true;
        ctrl.abort();
        overlay.remove();
        if (returnFocusEl && returnFocusEl.isConnected && typeof returnFocusEl.focus === 'function') {
            try {
                returnFocusEl.focus({ preventScroll: true });
            } catch {}
        }
    };
    const zoomOpen = () => Boolean(document.querySelector('.pswp--open'));
    /** @type {any} */ (overlay)._nishaDismiss = () => {
        if (!zoomOpen()) close();
    };

    overlay.addEventListener(
        'click',
        e => {
            const target = /** @type {Element | null} */ (e.target);
            if (!target) return;
            if (target === overlay) {
                if (!zoomOpen()) close();
                return;
            }
            if (target.closest('.review-detail-close')) {
                e.preventDefault();
                close();
                return;
            }
        },
        { signal: ctrl.signal }
    );

    // Фокус остаётся внутри окна (Tab ходит по его кнопкам)
    overlay.addEventListener(
        'keydown',
        e => {
            if (e.key !== 'Tab') return;
            const focusables = /** @type {HTMLElement[]} */ ([
                ...overlay.querySelectorAll('button, [tabindex]:not([tabindex="-1"])'),
            ]);
            if (!focusables.length) return;
            const first = focusables[0];
            const last = focusables[focusables.length - 1];
            if (e.shiftKey && document.activeElement === first) {
                e.preventDefault();
                last.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault();
                first.focus();
            }
        },
        { signal: ctrl.signal }
    );

    // На ПК фокус на крестике; на телефоне крестик скрыт — фокус на самом окне
    const closeBtn = /** @type {HTMLElement | null} */ (overlay.querySelector('.review-detail-close'));
    const box = /** @type {HTMLElement | null} */ (overlay.querySelector('.review-detail-box'));
    const focusTarget = closeBtn && closeBtn.offsetParent !== null ? closeBtn : box;
    if (focusTarget) {
        try {
            focusTarget.focus({ preventScroll: true });
        } catch {}
    }
    return overlay;
}
