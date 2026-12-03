// @ts-check
// ==========================================
// NISHA — песочные часы Win95 вместо курсора, пока грузится то, что человек сам запустил
// ==========================================
// Только ПК с мышью. Часы появляются, если ожидание дольше SHOW_DELAY_MS и началось не позже
// чем через USER_WAIT_WINDOW_MS после клика/клавиши — фоновые запросы (прогрев, телеметрия)
// часы не показывают, поэтому курсор не мигает сам по себе.
// Курсор «progress»: кликать можно и во время загрузки, ничего не блокируется.

export const BUSY_CURSOR_CLASS = 'is-busy-cursor';
export const SHOW_DELAY_MS = 250;
export const USER_WAIT_WINDOW_MS = 1500;
export const MAX_BUSY_MS = 15000;

let pending = 0;
let lastInteractionAt = 0;
/** @type {ReturnType<typeof setTimeout> | null} */
let showTimer = null;
/** @type {ReturnType<typeof setTimeout> | null} */
let capTimer = null;
let bound = false;

function root() {
    return typeof document !== 'undefined' ? document.documentElement : null;
}

function hasMouse() {
    try {
        return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
            && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    } catch {
        return false;
    }
}

function markInteraction() {
    lastInteractionAt = Date.now();
}

function reset() {
    if (showTimer) { clearTimeout(showTimer); showTimer = null; }
    if (capTimer) { clearTimeout(capTimer); capTimer = null; }
    pending = 0;
    const r = root();
    if (r && r.classList) r.classList.remove(BUSY_CURSOR_CLASS);
}

function begin() {
    pending++;
    if (pending !== 1) return;
    showTimer = setTimeout(() => {
        showTimer = null;
        const r = root();
        if (pending > 0 && r && r.classList) r.classList.add(BUSY_CURSOR_CLASS);
        capTimer = setTimeout(reset, MAX_BUSY_MS); // страховка: часы не зависнут навсегда
    }, SHOW_DELAY_MS);
}

function end() {
    if (pending === 0) return;
    pending--;
    if (pending === 0) reset();
}

/**
 * Человек ждёт результата своего действия (клик/клавиша были только что).
 * @param {number} [now]
 * @returns {boolean}
 */
export function isUserWaiting(now = Date.now()) {
    return lastInteractionAt > 0 && now - lastInteractionAt <= USER_WAIT_WINDOW_MS;
}

/**
 * Показывает часы, пока промис не завершится (если это ожидание, которое человек запустил сам).
 * Возвращает тот же промис — поведение вызывающего кода не меняется.
 * @template T
 * @param {Promise<T>} promise
 * @returns {Promise<T>}
 */
export function trackBusy(promise) {
    if (!promise || typeof promise.then !== 'function') return promise;
    if (!bound || !hasMouse() || !isUserWaiting()) return promise;
    begin();
    promise.then(end, end);
    return promise;
}

/** Слушает клики/клавиши (пассивно) и заранее подгружает картинку курсора. */
export function initBusyCursor() {
    if (bound || typeof document === 'undefined') return;
    bound = true;
    const opts = { passive: true, capture: true };
    document.addEventListener('pointerdown', markInteraction, opts);
    document.addEventListener('keydown', markInteraction, opts);
    if (hasMouse() && typeof Image !== 'undefined') {
        const warm = () => { try { new Image().src = '/win95_hourglass_bordered.png'; } catch {} };
        if (typeof window !== 'undefined' && 'requestIdleCallback' in window) /** @type {any} */ (window).requestIdleCallback(warm, { timeout: 4000 });
        else setTimeout(warm, 2000);
    }
}

/** Для тестов */
export function resetBusyCursorForTests() {
    reset();
    lastInteractionAt = 0;
    if (bound && typeof document !== 'undefined') {
        document.removeEventListener('pointerdown', markInteraction, { capture: true });
        document.removeEventListener('keydown', markInteraction, { capture: true });
    }
    bound = false;
}

/** @param {number} [at] */
export function markInteractionForTests(at = Date.now()) {
    lastInteractionAt = at;
}

if (typeof document !== 'undefined') initBusyCursor();
