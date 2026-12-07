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
    const img = /** @type {HTMLImageElement | null} */ (root.querySelector('img.card-hover-img[data-hover-src]'));
    if (!img) return;
    const src = img.getAttribute('data-hover-src');
    const srcset = img.getAttribute('data-hover-srcset');
    img.removeAttribute('data-hover-src');
    img.removeAttribute('data-hover-srcset');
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
 * Человек начал листать стрелками — дальше показываем настоящий слайдер, а не hover-фото,
 * пока курсор не уйдёт с карточки (иначе на первом фото снова всплывало бы второе).
 * @param {Element | null} wrapper
 */
export function markCardSliderUsed(wrapper) {
    if (!wrapper || wrapper.classList.contains('is-slid')) return;
    wrapper.classList.add('is-slid');
    wrapper.addEventListener(
        'mouseleave',
        () => {
            const slider = wrapper.querySelector('.card-slider-container');
            const atFirst = !slider || slider.scrollLeft < (slider.clientWidth || 1) / 2;
            if (atFirst) wrapper.classList.remove('is-slid');
            else markCardSliderUsedOnReturn(wrapper, slider);
        },
        { once: true }
    );
}

/**
 * Курсор ушёл, когда слайдер был не на первом фото: снимаем блокировку, как только вернёмся на первое.
 * @param {Element} wrapper
 * @param {Element} slider
 */
function markCardSliderUsedOnReturn(wrapper, slider) {
    const onScroll = () => {
        if (slider.scrollLeft >= (slider.clientWidth || 1) / 2) return;
        slider.removeEventListener('scroll', onScroll);
        if (!wrapper.matches(':hover')) wrapper.classList.remove('is-slid');
    };
    slider.addEventListener('scroll', onScroll, { passive: true });
}

/**
 * Подписывает карточку на заблаговременную подгрузку второго фото при приближении к экрану.
 * @param {HTMLElement} card
 */
export function registerCardHover(card) {
    if (!card || !isFinePointer() || typeof IntersectionObserver === 'undefined') return;
    if (!card.querySelector('img.card-hover-img[data-hover-src]')) return;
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
