// @ts-check
// ==========================================
// NISHA WINTER — звенящая гирлянда в шапке
// ==========================================
// Сама гирлянда — фон ::after у <header> (public/themes/winter.css), она не меняется и клики не ловит.
// Здесь только звук поверх неё:
//  • касание лампочки — мягкий колокольчик (синтез WebAudio, без файлов), над лампочкой коротко теплеет огонёк;
//  • провести пальцем/мышью вдоль гирлянды — лампочки звучат по очереди, слева направо выше;
//  • пасхалка: пробежать подряд 7+ лампочек — каскад колокольчиков и с гирлянды осыпается снежок.
// Ночью (класс winter-night) колокольчики на октаву ниже, с 23:00 до 08:00 — тише, как остальные звуки сайта.
// Ничего не работает, пока не коснулись гирлянды: AudioContext создаётся на первом касании.
// Кнопки шапки всегда важнее: касание по кнопке/ссылке/полю гирлянда не перехватывает.

/** Ширина одного «звена» узора гирлянды, px (background-size в winter.css). */
export const GARLAND_TILE_PX = 96;
/** Высота полосы гирлянды, px. */
export const GARLAND_HEIGHT_PX = 16;
/** Центры трёх лампочек внутри звена, px (garland.svg, масштаб ×2). */
export const GARLAND_BULB_CENTERS = Object.freeze([17, 49, 81]);
/** Цвета огоньков по порядку лампочек в звене. */
export const GARLAND_BULB_COLORS = Object.freeze(['#ff4d6d', '#45e0aa', '#c9c0ff']);
/** Пентатоника (мажорная) в полутонах: любые соседние ноты звучат вместе приятно. */
export const GARLAND_SCALE = Object.freeze([0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24]);
/** Сколько лампочек подряд нужно пробежать для пасхалки. */
export const GARLAND_SWEEP_EGG = 7;

const DAY_BASE_HZ = 523.25; // C5
const MAX_VOICES = 10;
/** Каскад пасхалки звучит поверх звенящих нот (иначе последние ноты пробега его глушат). */
const EGG_EXTRA_VOICES = 6;
const SAME_BULB_COOLDOWN_MS = 90;
const INTERACTIVE_SELECTOR = 'a, button, input, select, textarea, label, summary, [role="button"], [role="link"], [contenteditable="true"], [tabindex]:not([tabindex="-1"])';

/**
 * Какая лампочка под точкой (координаты относительно левого верхнего угла шапки).
 * @param {number} x
 * @param {number} y
 * @param {{ tolerance?: number, yTolerance?: number }} [opts]
 * @returns {{ index: number, bulb: number, centerX: number } | null}
 */
export function garlandBulbAt(x, y, { tolerance = 8, yTolerance = 4 } = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0) return null;
    if (y < -yTolerance || y > GARLAND_HEIGHT_PX + yTolerance) return null;
    const tile = Math.floor(x / GARLAND_TILE_PX);
    const inTile = x - tile * GARLAND_TILE_PX;
    for (let b = 0; b < GARLAND_BULB_CENTERS.length; b++) {
        const c = GARLAND_BULB_CENTERS[b];
        if (Math.abs(inTile - c) <= tolerance) {
            return { index: tile * GARLAND_BULB_CENTERS.length + b, bulb: b, centerX: tile * GARLAND_TILE_PX + c };
        }
    }
    return null;
}

/**
 * Частота ноты для лампочки: слева направо выше, по кругу через две октавы.
 * @param {number} index порядковый номер лампочки в шапке
 * @param {{ night?: boolean }} [opts]
 * @returns {number}
 */
export function garlandNoteHz(index, { night = false } = {}) {
    const i = Math.max(0, Math.floor(index)) % GARLAND_SCALE.length;
    const base = night ? DAY_BASE_HZ / 2 : DAY_BASE_HZ;
    return base * 2 ** (GARLAND_SCALE[i] / 12);
}

/**
 * Длина серии подряд идущих лампочек (в одну сторону) с учётом новой.
 * @param {{ last: number, dir: number, run: number }} s
 * @param {number} index
 * @returns {{ last: number, dir: number, run: number }}
 */
export function nextSweepState(s, index) {
    const step = index - s.last;
    if (s.last < 0 || Math.abs(step) !== 1) return { last: index, dir: 0, run: 1 };
    const dir = Math.sign(step);
    if (s.dir === 0 || s.dir === dir) return { last: index, dir, run: s.run + 1 };
    return { last: index, dir, run: 2 };
}

function rootEl() {
    return typeof document !== 'undefined' ? document.documentElement : null;
}

function isWinter() {
    const r = rootEl();
    return Boolean(r && r.getAttribute('data-theme') === 'winter');
}

/** @param {string} name */
function hasClass(name) {
    const r = rootEl();
    return Boolean(r && r.classList && r.classList.contains(name));
}

/** @param {string} query */
function mq(query) {
    try {
        return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
    } catch {
        return false;
    }
}

/** Тот же переключатель, что у звуков сайта (nisha_sfx_enabled = "0" — выключено). */
function soundOn() {
    try {
        return typeof localStorage === 'undefined' || localStorage.getItem('nisha_sfx_enabled') !== '0';
    } catch {
        return true;
    }
}

function quietHours(date = new Date()) {
    const h = date.getHours();
    return h >= 23 || h < 8;
}

/** @type {{ ctx: AudioContext, master: GainNode } | null} */
let audio = null;
let voices = 0;

function getAudio() {
    if (audio) return audio;
    const Ctx = typeof window !== 'undefined' ? (window.AudioContext || /** @type {any} */ (window).webkitAudioContext) : null;
    if (!Ctx) return null;
    try {
        const ctx = new Ctx();
        const master = ctx.createGain();
        master.gain.value = 0.9;
        let tail = /** @type {AudioNode} */ (master);
        if (typeof ctx.createDynamicsCompressor === 'function') {
            const comp = ctx.createDynamicsCompressor();
            comp.threshold.value = -20;
            comp.knee.value = 14;
            comp.ratio.value = 4;
            master.connect(comp);
            tail = comp;
        }
        tail.connect(ctx.destination);
        audio = { ctx, master };
        return audio;
    } catch {
        return null;
    }
}

/**
 * Один мягкий удар колокольчика: основной тон и три тихих обертона, быстрые затухают раньше.
 * @param {number} freq
 * @param {{ volume?: number, when?: number, extra?: boolean }} [opts]
 */
function ring(freq, { volume = 1, when = 0, extra = false } = {}) {
    const a = getAudio();
    if (!a || voices >= MAX_VOICES + (extra ? EGG_EXTRA_VOICES : 0)) return;
    const { ctx, master } = a;
    try {
        if (ctx.state === 'suspended' && typeof ctx.resume === 'function') ctx.resume().catch(() => {});
        const t = ctx.currentTime + Math.max(0, when);
        const peak = 0.11 * volume * (quietHours() ? 0.67 : 1);
        const lowpass = ctx.createBiquadFilter();
        lowpass.type = 'lowpass';
        lowpass.frequency.value = 3800;
        lowpass.connect(master);
        const partials = [[1, 1, 1.7], [2, 0.32, 1.1], [3, 0.1, 0.7], [4.2, 0.05, 0.45]];
        let stopAt = t;
        for (const [ratio, amp, decay] of partials) {
            const osc = ctx.createOscillator();
            const g = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.value = freq * ratio;
            g.gain.setValueAtTime(0.0001, t);
            g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak * amp), t + 0.008);
            g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
            osc.connect(g);
            g.connect(lowpass);
            osc.start(t);
            osc.stop(t + decay + 0.05);
            stopAt = Math.max(stopAt, t + decay + 0.05);
        }
        voices++;
        setTimeout(() => {
            voices = Math.max(0, voices - 1);
            try { lowpass.disconnect(); } catch {}
        }, Math.ceil((stopAt - ctx.currentTime) * 1000) + 60);
    } catch {}
}

/**
 * Огонёк над лампочкой теплеет и гаснет (поверх гирлянды; сама гирлянда не меняется).
 * @param {HTMLElement} header
 * @param {number} centerX
 * @param {number} bulb
 */
function sparkAt(header, centerX, bulb) {
    if (header.querySelectorAll('.garland-spark').length >= 6) return;
    const el = document.createElement('span');
    el.className = 'garland-spark';
    el.setAttribute('aria-hidden', 'true');
    el.style.setProperty('--spark-x', `${Math.round(centerX)}px`);
    el.style.setProperty('--spark-color', GARLAND_BULB_COLORS[bulb] || GARLAND_BULB_COLORS[0]);
    header.appendChild(el);
    const done = () => el.remove();
    el.addEventListener('animationend', done, { once: true });
    setTimeout(done, 900);
}

/**
 * Пасхалка: с пробежанного участка гирлянды осыпается немного снега.
 * @param {HTMLElement} header
 * @param {number} fromX
 * @param {number} toX
 */
function snowPuff(header, fromX, toX) {
    if (mq('(prefers-reduced-motion: reduce)') || hasClass('low-power-mode')) return;
    const left = Math.min(fromX, toX);
    const width = Math.max(40, Math.abs(toX - fromX));
    for (let i = 0; i < 10; i++) {
        const el = document.createElement('span');
        el.className = 'garland-flake';
        el.setAttribute('aria-hidden', 'true');
        el.style.setProperty('--flake-x', `${Math.round(left + Math.random() * width)}px`);
        el.style.setProperty('--flake-delay', `${Math.round(Math.random() * 380)}ms`);
        el.style.setProperty('--flake-drift', `${Math.round(Math.random() * 24 - 12)}px`);
        header.appendChild(el);
        const done = () => el.remove();
        el.addEventListener('animationend', done, { once: true });
        setTimeout(done, 2200);
    }
}

/** @param {boolean} night */
function playEggCascade(night) {
    const top = GARLAND_SCALE.length - 1;
    [top - 4, top - 3, top - 2, top - 1, top].forEach((step, k) => {
        ring(garlandNoteHz(step, { night }), { volume: 0.8, when: 0.12 + k * 0.09, extra: true });
    });
}

/** @type {null | { pointerId: number, header: HTMLElement, left: number, top: number, sweep: { last: number, dir: number, run: number }, egg: boolean, startX: number, lastAt: Map<number, number>, touch: boolean }} */
let gesture = null;

/**
 * @param {number} clientX
 * @param {number} clientY
 * @param {number} yTolerance
 */
function hit(clientX, clientY, yTolerance) {
    if (!gesture) return;
    const x = clientX - gesture.left;
    const y = clientY - gesture.top;
    const found = garlandBulbAt(x, y, { tolerance: gesture.touch ? 12 : 8, yTolerance });
    if (!found || found.index === gesture.sweep.last) return;
    const now = Date.now();
    const prevAt = gesture.lastAt.get(found.index) || 0;
    if (now - prevAt < SAME_BULB_COOLDOWN_MS) return;
    gesture.lastAt.set(found.index, now);
    gesture.sweep = nextSweepState(gesture.sweep, found.index);
    const night = hasClass('winter-night');
    if (soundOn()) ring(garlandNoteHz(found.index, { night }));
    sparkAt(gesture.header, found.centerX, found.bulb);
    if (!gesture.egg && gesture.sweep.run >= GARLAND_SWEEP_EGG) {
        gesture.egg = true;
        if (soundOn()) playEggCascade(night);
        snowPuff(gesture.header, gesture.startX, found.centerX);
    }
}

/** @param {PointerEvent} e */
function onMove(e) {
    if (!gesture || e.pointerId !== gesture.pointerId) return;
    hit(e.clientX, e.clientY, 28);
}

/** @param {TouchEvent} e */
function onTouchMove(e) {
    const t = e.touches && e.touches[0];
    if (!gesture || !t) return;
    hit(t.clientX, t.clientY, 28);
}

function endGesture() {
    gesture = null;
    if (typeof window === 'undefined' || typeof window.removeEventListener !== 'function') return;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('touchmove', onTouchMove);
    window.removeEventListener('pointerup', endGesture);
    window.removeEventListener('pointercancel', endGesture);
    window.removeEventListener('touchend', endGesture);
    window.removeEventListener('touchcancel', endGesture);
}

/**
 * Касание шапки: если оно пришлось на лампочку (и не на кнопку) — звеним и следим за движением.
 * @param {PointerEvent} e
 */
export function onGarlandPointerDown(e) {
    if (!isWinter() || (e.button !== undefined && e.button > 0)) return;
    const target = e.target instanceof Element ? e.target : null;
    const header = /** @type {HTMLElement | null} */ (target ? target.closest('header:not(.driver-popover-title)') : null);
    if (!header || (target && target.closest(INTERACTIVE_SELECTOR))) return;
    const rect = header.getBoundingClientRect();
    const touch = e.pointerType === 'touch' || e.pointerType === 'pen';
    const found = garlandBulbAt(e.clientX - rect.left, e.clientY - rect.top, { tolerance: touch ? 12 : 8, yTolerance: touch ? 8 : 4 });
    if (!found) return;
    endGesture();
    gesture = {
        pointerId: e.pointerId,
        header,
        left: rect.left,
        top: rect.top,
        sweep: { last: -1, dir: 0, run: 0 },
        egg: false,
        startX: found.centerX,
        lastAt: new Map(),
        touch
    };
    hit(e.clientX, e.clientY, 8);
    const passive = { passive: true };
    window.addEventListener('pointermove', onMove, passive);
    window.addEventListener('touchmove', onTouchMove, passive);
    window.addEventListener('pointerup', endGesture, passive);
    window.addEventListener('pointercancel', endGesture, passive);
    window.addEventListener('touchend', endGesture, passive);
    window.addEventListener('touchcancel', endGesture, passive);
}

let bound = false;

/** Включает звенящую гирлянду (вызывается из winter-fx при включении зимней темы). */
export function startGarlandBells() {
    if (bound || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
    bound = true;
    document.addEventListener('pointerdown', onGarlandPointerDown, { passive: true, capture: true });
}

/** Выключает (классическая тема). */
export function stopGarlandBells() {
    if (!bound) return;
    bound = false;
    document.removeEventListener('pointerdown', onGarlandPointerDown, { capture: true });
    endGesture();
    if (typeof document.querySelectorAll === 'function') {
        document.querySelectorAll('.garland-spark, .garland-flake').forEach((el) => el.remove());
    }
}

/** Для тестов */
export function getGarlandBellsState() {
    return { bound, gestureActive: Boolean(gesture), voices };
}
