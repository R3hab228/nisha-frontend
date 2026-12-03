// @ts-check
// ==========================================
// NISHA WINTER FX — живые мелочи зимней темы
// ==========================================
// 1) Ночь: с 18:00 до 06:00 (локальное время) на <html> ставится класс winter-night —
//    в шапке появляются пиксельные звёзды, снегопад становится чуть гуще. public/early-init.js
//    ставит этот класс ещё до первой отрисовки, здесь — только поддержание при смене часа.
// 2) Снежный след за курсором (только ПК с мышью): при быстром движении за курсором
//    остаются 1–2 пиксельные снежинки, которые падают и тают. Пул из 14 элементов,
//    Web Animations API (только transform/opacity — без перерисовок), никаких кликов не перехватывает.
//    Выключено при «уменьшении движения», в режиме экономии энергии, на сенсорных экранах.
// 3) Гирлянда в шапке звенит от касания (js/core/garland-bells.js).
// Всё работает только в зимней теме и полностью снимается при переключении на классику.

import { startGarlandBells, stopGarlandBells } from './garland-bells.js';

export const WINTER_NIGHT_CLASS = 'winter-night';
export const NIGHT_FROM_HOUR = 18;
export const NIGHT_TO_HOUR = 6;

const TRAIL_POOL_SIZE = 14;
const TRAIL_MIN_INTERVAL_MS = 45;
const TRAIL_MIN_DISTANCE_PX = 26;
const NIGHT_CHECK_MS = 5 * 60 * 1000;

/**
 * @param {Date} [date]
 * @returns {boolean}
 */
export function isWinterNight(date = new Date()) {
    const h = date.getHours();
    return h >= NIGHT_FROM_HOUR || h < NIGHT_TO_HOUR;
}

/** @type {{ layer: HTMLElement, pool: HTMLElement[], idx: number, lastX: number, lastY: number, lastT: number, onMove: (e: PointerEvent) => void } | null} */
let trail = null;
/** @type {ReturnType<typeof setInterval> | null} */
let nightTimer = null;

/** @param {string} query */
function mq(query) {
    try {
        return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
    } catch {
        return false;
    }
}

function rootEl() {
    return typeof document !== 'undefined' ? document.documentElement : null;
}

function isLowPower() {
    const root = rootEl();
    return Boolean(root && root.classList && root.classList.contains('low-power-mode'));
}

/** Курсорный след уместен только на ПК с мышью и без ограничений движения/энергии */
export function canUseCursorTrail() {
    return mq('(hover: hover) and (pointer: fine)') && !mq('(prefers-reduced-motion: reduce)') && !isLowPower();
}

function applyNightClass() {
    const root = rootEl();
    if (!root || !root.classList) return;
    root.classList.toggle(WINTER_NIGHT_CLASS, isWinterNight());
}

/**
 * @param {number} x
 * @param {number} y
 */
function spawnFlake(x, y) {
    if (!trail) return;
    const el = trail.pool[trail.idx % trail.pool.length];
    trail.idx += 1;
    const anyEl = /** @type {any} */ (el);
    if (anyEl._nishaAnim && typeof anyEl._nishaAnim.cancel === 'function') anyEl._nishaAnim.cancel();
    if (typeof el.animate !== 'function') return;
    // Снежинка появляется чуть ниже-правее кончика курсора, а не под ним
    const sx = Math.round(x + 6 + (Math.random() * 6 - 3));
    const sy = Math.round(y + 12 + (Math.random() * 4 - 2));
    const drift = Math.round((Math.random() - 0.5) * 18);
    const fall = Math.round(16 + Math.random() * 18);
    const scale = Math.random() < 0.3 ? 1.5 : 1;
    anyEl._nishaAnim = el.animate(
        [
            { transform: `translate(${sx}px, ${sy}px) scale(${scale})`, opacity: 0.95 },
            { transform: `translate(${sx + Math.round(drift / 2)}px, ${sy + Math.round(fall / 2)}px) scale(${scale})`, opacity: 0.8, offset: 0.5 },
            { transform: `translate(${sx + drift}px, ${sy + fall}px) scale(${scale * 0.5})`, opacity: 0 }
        ],
        { duration: 700 + Math.round(Math.random() * 350), easing: 'cubic-bezier(.25,.6,.45,1)', fill: 'forwards' }
    );
}

function startCursorTrail() {
    if (trail || typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') return;
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    if (!canUseCursorTrail()) return;
    const layer = document.createElement('div');
    layer.className = 'nisha-snow-trail';
    layer.setAttribute('aria-hidden', 'true');
    /** @type {HTMLElement[]} */
    const pool = [];
    for (let i = 0; i < TRAIL_POOL_SIZE; i++) {
        const flake = document.createElement('span');
        flake.className = 'nisha-snow-trail-flake';
        layer.appendChild(flake);
        pool.push(flake);
    }
    document.body.appendChild(layer);
    const state = {
        layer,
        pool,
        idx: 0,
        lastX: -1000,
        lastY: -1000,
        lastT: 0,
        /** @param {PointerEvent} e */
        onMove: (e) => {
            if (!trail || (e.pointerType && e.pointerType !== 'mouse')) return;
            const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
            if (now - trail.lastT < TRAIL_MIN_INTERVAL_MS) return;
            const prevX = trail.lastX;
            const prevY = trail.lastY;
            const dist = Math.hypot(e.clientX - prevX, e.clientY - prevY);
            trail.lastX = e.clientX;
            trail.lastY = e.clientY;
            if (dist < TRAIL_MIN_DISTANCE_PX || dist > 600) { trail.lastT = now; return; }
            // Режим экономии энергии мог включиться уже после старта
            if (isLowPower()) return;
            trail.lastT = now;
            spawnFlake(e.clientX, e.clientY);
            // При очень быстром рывке — вторая снежинка, но не больше
            if (dist > 70) spawnFlake((e.clientX + prevX) / 2, (e.clientY + prevY) / 2);
        }
    };
    trail = state;
    window.addEventListener('pointermove', state.onMove, { passive: true });
}

function stopCursorTrail() {
    if (!trail) return;
    try { window.removeEventListener('pointermove', trail.onMove); } catch {}
    trail.pool.forEach((el) => {
        const a = /** @type {any} */ (el)._nishaAnim;
        if (a && typeof a.cancel === 'function') a.cancel();
    });
    if (trail.layer && typeof trail.layer.remove === 'function') trail.layer.remove();
    trail = null;
}

/**
 * Включает/выключает зимние эффекты под активную тему. Вызывается из theme.js при загрузке и смене темы.
 * @param {string} themeName
 */
export function syncWinterFx(themeName) {
    const root = rootEl();
    if (themeName === 'winter') {
        applyNightClass();
        if (!nightTimer && typeof setInterval === 'function') nightTimer = setInterval(applyNightClass, NIGHT_CHECK_MS);
        startCursorTrail();
        startGarlandBells();
    } else {
        if (root && root.classList) root.classList.remove(WINTER_NIGHT_CLASS);
        if (nightTimer) { clearInterval(nightTimer); nightTimer = null; }
        stopCursorTrail();
        stopGarlandBells();
    }
}

/** Для тестов: текущее состояние эффектов */
export function getWinterFxState() {
    return { trailActive: Boolean(trail), nightTimerActive: Boolean(nightTimer) };
}
