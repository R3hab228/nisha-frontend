// @ts-check
// ==========================================
// NISHA CATALOG — ВТОРОЕ ФОТО ПРИ НАВЕДЕНИИ НА КАРТОЧКУ (только ПК)
// ==========================================
// Фото и ленивые стили грузятся заранее, когда карточка подходит к экрану,
// поэтому при наведении работает чистый CSS :hover — срабатывает каждый раз, без задержки.
// На тач-устройствах ничего не грузится.

/** @type {MediaQueryList | null} */
let _finePointerMq = null;
/** @type {Promise<unknown> | null} */
let _cssPromise = null;
/** @type {IntersectionObserver | null} */
let _observer = null;

function isFinePointer() {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    if (!_finePointerMq) _finePointerMq = window.matchMedia('(hover: hover) and (pointer: fine)');
    return _finePointerMq.matches;
}

function ensureCardHoverCss() {
    if (!_cssPromise) _cssPromise = import('../../css/lazy-card-hover.css').catch(() => {});
    return _cssPromise;
}

/**
 * Подставляет src второго фото (один раз) и помечает его готовым только после декодирования,
 * чтобы проявление было плавным, без рывка на полузагруженной картинке.
 * @param {Element} root — карточка или обёртка слайдера
 */
export function loadCardHoverImage(root) {
    if (!root || !isFinePointer()) return;
    const img = /** @type {HTMLImageElement | null} */ (root.querySelector('img.card-hover-img[data-src]'));
    if (!img) return;
    const src = img.getAttribute('data-src');
    const srcset = img.getAttribute('data-srcset');
    img.removeAttribute('data-src');
    img.removeAttribute('data-srcset');
    if (!src) return;

    const markReady = () => img.classList.add('is-loaded');
    img.addEventListener(
        'load',
        () => {
            if (typeof img.decode === 'function') img.decode().then(markReady, markReady);
            else markReady();
        },
        { once: true }
    );
    img.addEventListener('error', () => img.remove(), { once: true });

    ensureCardHoverCss().then(() => {
        if (srcset) img.srcset = srcset;
        img.src = src;
    });
}

/**
 * Подписывает карточку на заблаговременную подгрузку второго фото при приближении к экрану.
 * @param {HTMLElement} card
 */
export function registerCardHover(card) {
    if (!card || !isFinePointer() || typeof IntersectionObserver === 'undefined') return;
    if (!card.querySelector('img.card-hover-img[data-src]')) return;
    if (!_observer) {
        _observer = new IntersectionObserver(
            entries => {
                for (const entry of entries) {
                    if (!entry.isIntersecting) continue;
                    _observer?.unobserve(entry.target);
                    loadCardHoverImage(entry.target);
                }
            },
            { rootMargin: '400px 0px' }
        );
    }
    _observer.observe(card);
}
