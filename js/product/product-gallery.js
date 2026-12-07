// @ts-check
// ==========================================
// NISHA PRODUCT GALLERY, SLIDER, SWIPE & PHOTOSWIPE MODULE
// ==========================================

import {
    getActiveOpenedItem,
    getActiveSlideIndex,
    setActiveSlideIndex,
    toCDN
} from './product-state.js';
import { hasAction, invokeAction, registerActions } from '../core/action-registry.js';
import { tSafe } from '../core/runtime-env.js';
import { bindPhotoSwipeBackGesture } from '../ui/back-gesture.js';

/** @type {any} */
let _pswpLightbox = null;
const _decodedSlideUrls = new Set();
/** @type {ReturnType<typeof setTimeout> | null} */
let _adjacentPredecodeTimer = null;

/** Cancels deferred adjacent-slide predecoding when modal closes rapidly. */
export function cancelPendingSlidePredecode() {
    if (_adjacentPredecodeTimer !== null) {
        clearTimeout(_adjacentPredecodeTimer);
        _adjacentPredecodeTimer = null;
    }
}

/** @param {any} rawUrl @param {'auto' | 'high' | 'low'} [priority] */
function predecodeSlideImage(rawUrl, priority = 'auto') {
    const cdnUrl = toCDN(rawUrl);
    if (!cdnUrl || typeof cdnUrl !== 'string' || cdnUrl.endsWith('.mp4') || _decodedSlideUrls.has(cdnUrl)) return;
    if (_decodedSlideUrls.size >= 64) {
        const first = _decodedSlideUrls.values().next().value;
        if (first) _decodedSlideUrls.delete(first);
    }
    _decodedSlideUrls.add(cdnUrl);
    const img = new Image();
    img.decoding = 'async';
    if (priority === 'high') img.fetchPriority = 'high';
    img.src = cdnUrl;
    if (typeof img.decode === 'function') {
        img.decode().catch(() => {});
    }
}

const VIDEO_THUMB_FALLBACK_SVG = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Crect width='100' height='100' fill='%23000'/%3E%3Cpolygon points='40,30 70,50 40,70' fill='%2300ff00'/%3E%3Ctext x='50' y='88' font-family='monospace' font-size='11' font-weight='bold' fill='%2300ff00' text-anchor='middle'%3EVIDEO%3C/text%3E%3C/svg%3E";

/** @param {any} rawUrl */
function toSafeHttpMediaUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    if (!trimmed) return '';
    if (hasAction('sanitizeHtmlMediaUrl')) {
        const sanitized = invokeAction('sanitizeHtmlMediaUrl', trimmed);
        return (typeof sanitized === 'string' && /^https?:\/\//i.test(sanitized)) ? sanitized : '';
    }
    return /^https?:\/\/|^\/(?!\/)/i.test(trimmed) ? trimmed : '';
}

/** @param {any} rawUrl */
function escapeCssUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    if (rawUrl === VIDEO_THUMB_FALLBACK_SVG) return VIDEO_THUMB_FALLBACK_SVG;
    if (hasAction('sanitizeCssMediaUrl')) {
        return String(invokeAction('sanitizeCssMediaUrl', rawUrl) || '');
    }
    const safeHttp = toSafeHttpMediaUrl(rawUrl);
    if (!safeHttp) return '';
    return safeHttp
        .replaceAll('\\', '%5C')
        .replaceAll("'", '%27')
        .replaceAll('"', '%22')
        .replaceAll('(', '%28')
        .replaceAll(')', '%29');
}

/**
 * Preloads the next/previous image slide when hovering slider controls.
 * @param {number} step
 */
export function preloadSlide(step) {
    const active = getActiveOpenedItem();
    if (!active || !active.images || active.images.length <= 1) return;
    const current = getActiveSlideIndex();
    const targetIndex = (current + step + active.images.length) % active.images.length;
    predecodeSlideImage(active.images[targetIndex], 'high');
}

/**
 * Updates slider transform, counter, active thumbnail, and pauses off-slide videos.
 * @param {boolean} [animated=true]
 */
export function updateSlider(animated = true) {
    const sliderWrapper = document.getElementById('sliderWrapper');
    if (!sliderWrapper) return;

    const current = getActiveSlideIndex();
    if (!animated && sliderWrapper.style) {
        sliderWrapper.style.transition = 'none';
    } else if (sliderWrapper.style) {
        sliderWrapper.style.transition = 'transform 0.3s cubic-bezier(0.25, 0.8, 0.25, 1)';
    }

    sliderWrapper.style.transform = `translateX(-${current * 100}%)`;

    if (!animated) {
        requestAnimationFrame(() => {
            if (sliderWrapper && sliderWrapper.style) {
                sliderWrapper.style.transition = 'transform 0.3s cubic-bezier(0.25, 0.8, 0.25, 1)';
            }
        });
    }

    const counter = document.getElementById('photoCounter');
    const total = document.querySelectorAll('.slide').length;
    if (counter) {
        counter.textContent = `${current + 1} / ${total}`;
    }

    const thumbs = document.querySelectorAll('.thumb');
    thumbs.forEach((t, i) => {
        t.classList.toggle('active-thumb', i === current);
    });

    const allSlides = Array.from(document.querySelectorAll('#sliderWrapper .slide'));
    allSlides.forEach((slide, idx) => {
        const vid = /** @type {HTMLVideoElement | null} */ (slide.querySelector('video.modal-video-player'));
        if (vid) {
            if (idx === current) {
                vid.play().catch(() => {});
            } else {
                vid.pause();
            }
        }
    });
}

/**
 * Moves slider by relative step (+1 / -1) wrapping around total slides.
 * @param {number} step
 */
export function moveSlide(step) {
    const slides = document.querySelectorAll('.slide');
    if (slides.length === 0) return;
    const nextIdx = (getActiveSlideIndex() + step + slides.length) % slides.length;
    setActiveSlideIndex(nextIdx);
    updateSlider();
    if (hasAction('preloadSimilarItemsImages')) invokeAction('preloadSimilarItemsImages');
}

/**
 * Jumps slider directly to slide index and preloads adjacent image.
 * @param {number} index
 * @param {boolean} [animated=true]
 */
export function setSlide(index, animated = true) {
    const slides = document.querySelectorAll('.slide');
    if (slides.length === 0) return;
    setActiveSlideIndex(index);
    updateSlider(animated);
    if (hasAction('preloadSimilarItemsImages')) invokeAction('preloadSimilarItemsImages');

    const active = getActiveOpenedItem();
    if (active && Array.isArray(active.images) && active.images.length > 1) {
        if (active.images[index + 1]) predecodeSlideImage(active.images[index + 1], 'high');
        if (index > 0 && active.images[index - 1]) predecodeSlideImage(active.images[index - 1], 'auto');
    }
}

/**
 * Renders product modal media slides (photos + mp4 videos), thumbnails, and PhotoSwipe click trigger.
 * @param {any} item
 */
export function renderModalSlider(item) {
    setActiveSlideIndex(0);
    const wrapper = /** @type {(HTMLElement & { _pswpClickBound?: boolean }) | null} */ (document.getElementById('sliderWrapper'));
    const thumbs = document.getElementById('modalThumbnails');
    if (wrapper) {
        if (wrapper.style) {
            wrapper.style.transition = 'none';
            wrapper.style.transform = 'translateX(0%)';
        }
        if (typeof wrapper.replaceChildren === 'function') wrapper.replaceChildren();
        else wrapper.innerHTML = '';
    }
    if (thumbs) {
        if (typeof thumbs.replaceChildren === 'function') thumbs.replaceChildren();
        else thumbs.innerHTML = '';
    }

    const mediaList = (Array.isArray(item.images) && item.images.length > 0)
        ? item.images
        : ((Array.isArray(item.thumbnails) && item.thumbnails.length > 0) ? item.thumbnails : []);

    const totalMedia = mediaList.length;
    const prevBtn = /** @type {HTMLElement | null} */ (document.querySelector('.slider-btn.prev'));
    const nextBtn = /** @type {HTMLElement | null} */ (document.querySelector('.slider-btn.next'));

    if (totalMedia <= 1) {
        if (prevBtn) prevBtn.style.display = 'none';
        if (nextBtn) nextBtn.style.display = 'none';
    } else {
        if (prevBtn) prevBtn.style.display = 'block';
        if (nextBtn) nextBtn.style.display = 'block';
    }

    if (wrapper && thumbs) {
        if (mediaList.length > 0) {
            let slidesHtml = '';
            let thumbsHtml = '';
            mediaList.forEach((/** @type {any} */ url, /** @type {number} */ index) => {
                const cdnUrl = toSafeHttpMediaUrl(toCDN(url));
                if (!cdnUrl) return;
                const isVideo = typeof cdnUrl === 'string' && /\.mp4(?:$|[?#])/i.test(cdnUrl);
                let currentThumb = (item.thumbnails && item.thumbnails[index])
                    ? toCDN(item.thumbnails[index], { isThumb: true, width: 160, quality: 75 })
                    : toCDN(url, { isThumb: true, width: 160, quality: 75 });

                if (isVideo && (!item.thumbnails || !item.thumbnails[index])) {
                    currentThumb = VIDEO_THUMB_FALLBACK_SVG;
                }

                const safeMediaSrc = hasAction('escapeAttr')
                    ? invokeAction('escapeAttr', cdnUrl)
                    : String(cdnUrl || '').replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll("'", '&#39;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

                if (isVideo) {
                    const autoplayAttr = index === 0 ? 'autoplay="autoplay"' : '';
                    slidesHtml += `
                        <div class="slide img-8bit-loading" style="background:#000; display:flex; justify-content:center; align-items:center;">
                            <video 
                                class="modal-video-player"
                                ${autoplayAttr}
                                muted="muted" 
                                loop="loop" 
                                playsinline="playsinline" 
                                webkit-playsinline="webkit-playsinline" 
                                preload="metadata"
                                controls 
                                style="width:100%; height:100%; max-height:400px; object-fit:contain; opacity:0;"
                            >
                                <source src="${safeMediaSrc}#t=0.001" type="video/mp4">
                            </video>
                        </div>`;
                } else {
                    const isFirst = (index === 0);
                    const isSecond = (index === 1);
                    const loadAttr = isFirst ? 'fetchpriority="high" loading="eager"' : (isSecond ? 'loading="eager"' : 'loading="lazy"');
                    const safeThumbBg = isFirst && currentThumb ? escapeCssUrl(currentThumb) : '';
                    const thumbBackdropHtml = safeThumbBg
                        ? `<span class="slide-thumb-backdrop" aria-hidden="true" style="position:absolute; inset:0; background:#000 url('${safeThumbBg}') center/contain no-repeat; filter:blur(14px) brightness(0.4); transform:scale(1.06); pointer-events:none; transition:opacity 0.16s ease-out;"></span>`
                        : '';
                    slidesHtml += `
                        <a href="${safeMediaSrc}" data-pswp-width="1000" data-pswp-height="1000" target="_blank" rel="noopener noreferrer" class="slide${isFirst ? ' img-8bit-loading' : ''}" style="display:flex; align-items:center; justify-content:center; box-sizing:border-box; background:#000;">
                            ${thumbBackdropHtml}
                            <img class="modal-slide-img" src="${safeMediaSrc}" ${loadAttr} decoding="async" style="position:relative; z-index:1; width:100%; height:100%; object-fit:contain; opacity:0; transition:opacity 0.16s ease-out;">
                        </a>`;
                }

                const safeThumbCss = escapeCssUrl(currentThumb);
                thumbsHtml += `<div class="thumb" style="${safeThumbCss ? `background-image:url('${safeThumbCss}'); ` : ''}position:relative;" data-action="set-slide" data-index="${index}">${isVideo ? '<span style="position:absolute; font-size:24px; color:#fff; text-shadow:0 0 5px #000; left:50%; top:50%; transform:translate(-50%, -50%);">▶</span>' : ''}</div>`;
            });

            wrapper.innerHTML = slidesHtml;
            /** @type {NodeListOf<HTMLImageElement>} */ (wrapper.querySelectorAll('img.modal-slide-img')).forEach(img => {
                if (img.complete && img.naturalWidth > 0) {
                    img.style.transition = 'none';
                    img.style.opacity = '1';
                    if (img.parentElement) {
                        img.parentElement.setAttribute('data-pswp-width', String(img.naturalWidth));
                        img.parentElement.setAttribute('data-pswp-height', String(img.naturalHeight));
                        img.parentElement.classList.remove('skeleton', 'img-8bit-loading');
                        const backdrop = img.parentElement.querySelector ? img.parentElement.querySelector('.slide-thumb-backdrop') : null;
                        if (backdrop) backdrop.remove();
                    }
                }
            });
            thumbs.innerHTML = thumbsHtml;
        } else {
            const noPhotoText = tSafe('product.no_photo', 'НЕТ ФОТО');
            wrapper.innerHTML = `<a class="slide" style="background:#111; pointer-events:none;">${noPhotoText}</a>`;
        }
    }

    setSlide(0, false);

    cancelPendingSlidePredecode();
    const expectedItemId = item && item.id !== undefined ? String(item.id) : '';
    if (mediaList.length > 1) {
        _adjacentPredecodeTimer = setTimeout(() => {
            _adjacentPredecodeTimer = null;
            const activeNow = getActiveOpenedItem();
            if (!activeNow || String(activeNow.id) !== expectedItemId) return;
            const modalEl = typeof document !== 'undefined' ? document.getElementById('productModal') : null;
            if (modalEl && modalEl.classList && modalEl.classList.contains('closing')) return;
            mediaList.slice(1, 3).forEach((/** @type {any} */ url) => {
                predecodeSlideImage(url, 'auto');
            });
        }, 160);
    }

    const playModalVideosAfterPaint = () => {
        if (typeof document === 'undefined') return;
        const activeNow = getActiveOpenedItem();
        if (!activeNow || (expectedItemId && String(activeNow.id) !== expectedItemId)) return;
        const modalEl = document.getElementById('productModal');
        if (modalEl && modalEl.classList && modalEl.classList.contains('closing')) return;
        const sliderWrap = document.getElementById('sliderWrapper');
        if (!sliderWrap || typeof sliderWrap.querySelectorAll !== 'function') return;
        const slides = sliderWrap.querySelectorAll('.slide');
        const activeSlide = slides[getActiveSlideIndex()];
        const activeVid = /** @type {HTMLVideoElement | null} */ (activeSlide ? activeSlide.querySelector('video.modal-video-player') : null);
        if (!activeVid || typeof activeVid.play !== 'function') return;
        const playPromise = activeVid.play();
        if (playPromise !== undefined && typeof playPromise.catch === 'function') {
            playPromise.catch(() => {
                if (typeof window !== 'undefined' && window.__NISHA_DEBUG__) {
                    /* eslint-disable-next-line no-console */
                    console.log('Ожидание клика (политика браузера)');
                }
            });
        }
    };
    if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => requestAnimationFrame(playModalVideosAfterPaint));
    } else {
        queueMicrotask(playModalVideosAfterPaint);
    }

    if (wrapper && !wrapper._pswpClickBound) {
        wrapper._pswpClickBound = true;
        wrapper.addEventListener('click', (e) => {
            const target = /** @type {Element | null} */ (e.target);
            const slide = target ? /** @type {HTMLElement | null} */ (target.closest('a.slide')) : null;
            if (!slide || !wrapper.contains(slide)) return;
            if (target && target.closest('button, [data-action], video')) return;
            if (window._isSliderSwiping) return;

            e.preventDefault();
            e.stopPropagation();
            if (typeof openProductPhotoZoom === 'function') {
                openProductPhotoZoom(slide);
            }
        });
    }
}

/** @param {any[]} items */
function createPhotoSwipeLightboxInstance(items) {
    const lightbox = new window.PhotoSwipeLightbox({
        dataSource: items,
        showHideAnimationType: 'fade',
        showAnimationDuration: 200,
        hideAnimationDuration: 200,
        zoomAnimationDuration: 200,
        bgOpacity: 0.9,
        closeOnVerticalDrag: true,
        wheelToZoom: true,
        pswpModule: window.PhotoSwipe || (() => import('photoswipe'))
    });
    bindPhotoSwipeBackGesture(lightbox);
    // Размер фото заранее не всегда известен (заглушка 1200×1200) — после загрузки подгоняем под настоящий,
    // чтобы фото в зуме не было растянутым или сплющенным
    lightbox.on('loadComplete', (/** @type {any} */ ev) => {
        const content = ev && ev.content;
        if (!content || ev.isError || !content.data) return;
        const el = /** @type {HTMLImageElement | null} */ (content.element);
        const w = el && el.naturalWidth;
        const h = el && el.naturalHeight;
        if (!w || !h) return;
        const data = content.data;
        if (data.width && data.height && Math.abs(w / h - data.width / data.height) < 0.01) return;
        data.width = w;
        data.height = h;
        const pswp = lightbox.pswp;
        if (pswp && typeof content.index === 'number') {
            try { pswp.refreshSlideContent(content.index); } catch {}
        }
    });
    return lightbox;
}

/**
 * Opens fullscreen PhotoSwipe gallery for arbitrary image items list (reused by broadcast media mosaic).
 * @param {Array<{src:string, msrc?:string, width?:number, height?:number, element?:HTMLElement}>} items
 * @param {number} [startIndex=0]
 * @returns {Promise<void>}
 */
export async function openPhotoSwipeGallery(items, startIndex = 0) {
    if (!Array.isArray(items) || items.length === 0) return;
    if (typeof globalThis.ensurePhotoSwipe === 'function') {
        await globalThis.ensurePhotoSwipe();
    }
    if (!window.PhotoSwipeLightbox) return;

    const safeIndex = Math.max(0, Math.min(Number(startIndex) || 0, items.length - 1));

    if (_pswpLightbox) {
        try { _pswpLightbox.destroy(); } catch {}
        _pswpLightbox = null;
    }

    const lightbox = createPhotoSwipeLightboxInstance(items);
    _pswpLightbox = lightbox;
    lightbox.init();
    lightbox.loadAndOpen(safeIndex);
}

/**
 * Opens fullscreen PhotoSwipe gallery at the specified slide or active index.
 * @param {number|HTMLElement} [targetSlideOrIndex]
 * @returns {Promise<void>}
 */
export async function openProductPhotoZoom(targetSlideOrIndex) {
    if (typeof globalThis.ensurePhotoSwipe === 'function') {
        await globalThis.ensurePhotoSwipe();
    }
    if (!window.PhotoSwipeLightbox) return;

    const wrapper = document.getElementById('sliderWrapper');
    if (!wrapper) return;

    const imageSlides = /** @type {HTMLAnchorElement[]} */ (Array.from(wrapper.querySelectorAll('a.slide')));
    if (imageSlides.length === 0) return;

    let targetIndex = 0;
    if (typeof targetSlideOrIndex === 'number') {
        targetIndex = Math.max(0, Math.min(targetSlideOrIndex, imageSlides.length - 1));
    } else if (targetSlideOrIndex && typeof targetSlideOrIndex.closest === 'function') {
        const slideEl = /** @type {HTMLAnchorElement | null} */ (targetSlideOrIndex.closest('a.slide'));
        const foundIdx = slideEl ? imageSlides.indexOf(slideEl) : -1;
        if (foundIdx >= 0) targetIndex = foundIdx;
    } else {
        const allSlides = Array.from(wrapper.querySelectorAll('.slide'));
        const activeSlide = allSlides.at(getActiveSlideIndex() || 0);
        const foundIdx = activeSlide ? imageSlides.indexOf(/** @type {HTMLAnchorElement} */ (activeSlide)) : -1;
        if (foundIdx >= 0) targetIndex = foundIdx;
    }

    const items = imageSlides.map(slide => {
        const img = slide.querySelector('img');
        const parsedW = Number.parseInt(String(slide.getAttribute('data-pswp-width') || (img && img.naturalWidth) || 0), 10);
        const parsedH = Number.parseInt(String(slide.getAttribute('data-pswp-height') || (img && img.naturalHeight) || 0), 10);
        const src = slide.href || slide.getAttribute('data-pswp-src') || (img && img.src);
        const msrc = (img && (img.currentSrc || img.src)) || src;
        return {
            src,
            msrc,
            width: parsedW > 0 ? parsedW : 1200,
            height: parsedH > 0 ? parsedH : 1200,
            element: slide
        };
    });

    imageSlides.forEach(s => s.classList.remove('zoomed-in'));

    if (_pswpLightbox) {
        try { _pswpLightbox.destroy(); } catch {}
        _pswpLightbox = null;
    }

    const lightbox = createPhotoSwipeLightboxInstance(items);

    const syncSliderIndex = () => {
        const currPswpIndex = lightbox.pswp && lightbox.pswp.currIndex;
        if (typeof currPswpIndex === 'number' && items[currPswpIndex] && items[currPswpIndex].element) {
            const allSlides = Array.from(wrapper.querySelectorAll('.slide'));
            const fullSliderIdx = allSlides.indexOf(items[currPswpIndex].element);
            if (fullSliderIdx >= 0 && getActiveSlideIndex() !== fullSliderIdx) {
                setSlide(fullSliderIdx);
            }
        }
    };

    lightbox.on('change', syncSliderIndex);
    lightbox.on('close', syncSliderIndex);

    _pswpLightbox = lightbox;
    lightbox.init();
    lightbox.loadAndOpen(targetIndex);
}

/**
 * Binds horizontal touch-swipe gestures on `#sliderContainer`.
 */
export function initSliderSwipe() {
    const sliderContainer = /** @type {(HTMLElement & { _swipeBound?: boolean }) | null} */ (document.getElementById('sliderContainer'));
    if (!sliderContainer) return;
    if (sliderContainer._swipeBound) return;
    sliderContainer._swipeBound = true;

    // Фото едет за пальцем 1:1; на краях — пружинка; листается по дистанции или по быстрому взмаху
    const AXIS_LOCK_PX = 6;
    const EDGE_RESISTANCE = 0.35;
    const DISTANCE_RATIO = 0.28; // медленное перетягивание: больше ~четверти ширины
    const FLICK_VELOCITY = 0.35; // px/ms
    const FLICK_MIN_PX = 18;
    const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

    let startX = 0;
    let startY = 0;
    let dx = 0;
    let lastX = 0;
    let lastT = 0;
    let velocityX = 0;
    /** @type {'x' | 'y' | null} */
    let axis = null;
    let tracking = false;
    let baseIndex = 0;
    let total = 0;
    let width = 1;
    /** @type {number | null} */
    let rafId = null;

    const getWrapper = () => /** @type {HTMLElement | null} */ (document.getElementById('sliderWrapper'));

    const applyDrag = () => {
        rafId = null;
        const wrapper = getWrapper();
        if (!wrapper || axis !== 'x') return;
        const atStart = baseIndex === 0 && dx > 0;
        const atEnd = baseIndex === total - 1 && dx < 0;
        const offset = (atStart || atEnd) ? dx * EDGE_RESISTANCE : dx;
        wrapper.style.transform = `translate3d(calc(${-baseIndex * 100}% + ${offset.toFixed(1)}px), 0, 0)`;
    };

    /** @param {boolean} cancelled */
    const finish = (cancelled) => {
        if (rafId !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
        rafId = null;
        if (!tracking) return;
        tracking = false;
        const wasHorizontal = axis === 'x';
        axis = null;
        if (!wasHorizontal) return;

        // Палец остановился перед отпусканием — это не взмах
        if (now() - lastT > 100) velocityX = 0;

        let target = baseIndex;
        if (!cancelled && total > 1) {
            const passedDistance = Math.abs(dx) > width * DISTANCE_RATIO;
            const flicked = Math.abs(velocityX) > FLICK_VELOCITY && Math.abs(dx) > FLICK_MIN_PX && Math.sign(velocityX) === Math.sign(dx);
            if (passedDistance || flicked) target = baseIndex + (dx < 0 ? 1 : -1);
            target = Math.max(0, Math.min(total - 1, target));
        }
        if (target !== baseIndex) {
            if (typeof globalThis.triggerHaptic === 'function') globalThis.triggerHaptic('light');
            setSlide(target);
        } else {
            updateSlider(true); // плавно возвращаем текущее фото на место
        }
        // Короткая пауза, чтобы «клик» в конце свайпа не открыл зум фото
        setTimeout(() => { window._isSliderSwiping = false; }, 120);
    };

    sliderContainer.addEventListener('contextmenu', (e) => e.preventDefault());
    sliderContainer.addEventListener('dragstart', (e) => e.preventDefault());

    sliderContainer.addEventListener('touchstart', (e) => {
        if (e.touches.length > 1) {
            // Второй палец (pinch) — отменяем листание и возвращаем фото на место
            finish(true);
            return;
        }
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        lastX = startX;
        lastT = now();
        dx = 0;
        velocityX = 0;
        axis = null;
        tracking = true;
        baseIndex = getActiveSlideIndex();
        total = document.querySelectorAll('#sliderWrapper .slide').length;
        width = sliderContainer.clientWidth || 1;
        window._isSliderSwiping = false;
    }, { passive: true });

    sliderContainer.addEventListener('touchmove', (e) => {
        if (!tracking || e.touches.length > 1) return;
        const x = e.touches[0].clientX;
        const y = e.touches[0].clientY;
        const moveX = x - startX;
        const moveY = y - startY;

        if (axis === null) {
            if (Math.max(Math.abs(moveX), Math.abs(moveY)) < AXIS_LOCK_PX) return;
            axis = (total > 1 && Math.abs(moveX) >= Math.abs(moveY)) ? 'x' : 'y';
            if (axis === 'x') {
                window._isSliderSwiping = true;
                const wrapper = getWrapper();
                if (wrapper) wrapper.style.transition = 'none';
                if (hasAction('preloadSimilarItemsImages')) invokeAction('preloadSimilarItemsImages');
                preloadSlide(moveX < 0 ? 1 : -1);
            }
        }
        if (axis !== 'x') return;

        if (e.cancelable) e.preventDefault();
        const t = now();
        const dt = t - lastT;
        if (dt > 0) {
            // Сглаженная скорость, чтобы один «дрожащий» кадр не решал судьбу взмаха
            velocityX = velocityX * 0.4 + ((x - lastX) / dt) * 0.6;
            lastX = x;
            lastT = t;
        }
        dx = moveX;
        if (typeof requestAnimationFrame !== 'function') applyDrag();
        else if (rafId === null) rafId = requestAnimationFrame(applyDrag);
    }, { passive: false });

    sliderContainer.addEventListener('touchend', () => finish(false), { passive: true });
    sliderContainer.addEventListener('touchcancel', () => finish(true), { passive: true });
}

registerActions({
    getActiveSlideIndex,
    preloadSlide,
    moveSlide,
    setSlide,
    updateSlider,
    openProductPhotoZoom,
    openPhotoSwipeGallery,
    initSliderSwipe
});

if (typeof window !== 'undefined') {
    window.openProductPhotoZoom = openProductPhotoZoom;
    window.openPhotoSwipeGallery = openPhotoSwipeGallery;
}
