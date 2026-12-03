// @ts-check
// ==========================================
// NISHA SCREENSAVER — «ЛЕТАЮЩИЕ ОКНА» (пасхалка)
// После долгого бездействия на ПК из глубины экрана летят окна в стиле Win95 —
// те же, что на сайте (ITEM_INFO.EXE, CART.EXE…). Классика: звёзды, тёмно-синие заголовки,
// зелёный «терминальный» текст. Зима: снежинки, сливовые заголовки, сливочные кнопки, изумруд и лаванда.
// Любое движение мыши, клик, колесо или клавиша — заставка плавно исчезает, а клик/клавиша
// никуда не «проваливаются» (не откроют товар и не нажмут кнопку под заставкой).
// ==========================================

import { tSafe } from '../core/runtime-env.js';

/** Через сколько бездействия включается заставка. */
export const SCREENSAVER_IDLE_MS = 3 * 60 * 1000;
/** localStorage-ключ: 'off' — выключить заставку на этом устройстве. */
export const SCREENSAVER_PREF_KEY = 'nisha_screensaver';

const WINDOW_TITLES = ['ITEM_INFO.EXE', 'CART.EXE', 'FAVORITES.EXE', 'MY_ORDERS.DB', 'NISHA.EXE', 'DROP.EXE', 'SEARCH.EXE', 'REVIEWS.TXT'];
const FADE_MS = 320;
// Движение мыши меньше этого (в px) не будит заставку — дрожание оптической мыши/тачпада
const WAKE_MOVE_PX = 8;
// Первые мгновения после старта игнорируем «хвост» движения мыши
const WAKE_GRACE_MS = 500;

/**
 * @typedef {{
 *   bg: string, star: string[], body: string, bevelLight: string, bevelDark: string,
 *   title: string[], titleText: string, ctl: string, ctlGlyph: string, ctlLight: string, ctlDark: string,
 *   lines: string[], accent: string, flakes: boolean
 * }} ScreensaverPalette
 */

/** @type {ScreensaverPalette} */
const CLASSIC = {
    bg: '#000000',
    star: ['#ffffff', '#c0c0c0', '#00ff00'],
    body: '#0b0b0b',
    bevelLight: '#6b6b6b',
    bevelDark: '#1f1f1f',
    title: ['#002244', '#002244'],
    titleText: '#ffffff',
    ctl: '#c0c0c0',
    ctlGlyph: '#000000',
    ctlLight: '#ffffff',
    ctlDark: '#404040',
    lines: ['#00ff00', '#00ff00', '#888888', '#ffcc00'],
    accent: '#ffcc00',
    flakes: false
};

/** @type {ScreensaverPalette} */
const WINTER = {
    bg: '#050506',
    star: ['#ffffff', '#e4ecf3', '#c9c0ff'],
    body: '#0d0b12',
    bevelLight: '#6b6f78',
    bevelDark: '#1b1d22',
    title: ['#3a2347', '#1d1325'],
    titleText: '#e4ecf3',
    ctl: '#f5ecdc',
    ctlGlyph: '#2b2118',
    ctlLight: '#fffaf0',
    ctlDark: '#5e5444',
    lines: ['#2fd59a', '#a99cf5', '#8b919a', '#e4ecf3'],
    accent: '#2fd59a',
    flakes: true
};

/**
 * @returns {ScreensaverPalette}
 */
export function getScreensaverPalette() {
    if (typeof document === 'undefined') return CLASSIC;
    return document.documentElement.getAttribute('data-theme') === 'winter' ? WINTER : CLASSIC;
}

/**
 * @param {string} query
 * @returns {boolean}
 */
function mq(query) {
    try {
        return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
    } catch {
        return false;
    }
}

/**
 * Подходит ли устройство вообще (ПК с мышью, без «уменьшения движения», не выключено вручную).
 * @returns {boolean}
 */
export function canStartScreensaverOnDevice() {
    if (typeof window === 'undefined') return false;
    try {
        if (window.localStorage && window.localStorage.getItem(SCREENSAVER_PREF_KEY) === 'off') return false;
    } catch {}
    return !mq('(prefers-reduced-motion: reduce)') && mq('(hover: hover) and (pointer: fine)');
}

/**
 * Можно ли сейчас включить заставку: только на ПК с мышью, без «уменьшения движения»,
 * не во время ввода текста, оформления заказа, полноэкранного видео или скрытой вкладки.
 * @returns {boolean}
 */
export function canStartScreensaver() {
    if (typeof document === 'undefined' || typeof window === 'undefined') return false;
    if (!canStartScreensaverOnDevice()) return false;
    if (document.visibilityState === 'hidden') return false;
    if (document.fullscreenElement) return false;
    if (/** @type {any} */ (window).isOrderSubmitting) return false;
    const el = /** @type {HTMLElement|null} */ (document.activeElement);
    if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return false;
    const videos = document.querySelectorAll('video');
    for (const v of videos) {
        if (!v.paused && !v.muted) return false;
    }
    return true;
}

/**
 * @typedef {{ kind: 'win'|'star'|'flake', x: number, y: number, z: number, speed: number,
 *   title: string, lines: number[], lineColors: string[], color: string, spin: number, tilt: number }} FlyingObject
 */

const Z_FAR = 9;
const Z_NEAR = 0.32;

/**
 * @param {FlyingObject['kind']} kind
 * @param {ScreensaverPalette} pal
 * @param {boolean} [scatter=false] при старте разбрасываем по всей глубине, а не только вдали
 * @returns {FlyingObject}
 */
export function spawnObject(kind, pal, scatter = false) {
    const spread = kind === 'win' ? 1.05 : 2.4;
    let x = (Math.random() * 2 - 1) * spread;
    let y = (Math.random() * 2 - 1) * spread * 0.75;
    // Окна не летят прямо в центр — иначе одно «заслоняет» экран
    if (kind === 'win' && Math.abs(x) < 0.18 && Math.abs(y) < 0.14) x += x < 0 ? -0.25 : 0.25;
    const lineCount = 2 + Math.floor(Math.random() * 3);
    return {
        kind,
        x,
        y,
        z: scatter ? Z_NEAR + Math.random() * (Z_FAR - Z_NEAR) : Z_FAR - Math.random() * 1.5,
        speed: kind === 'win' ? 0.95 + Math.random() * 0.45 : 1.6 + Math.random() * 1.2,
        title: WINDOW_TITLES[Math.floor(Math.random() * WINDOW_TITLES.length)],
        lines: Array.from({ length: lineCount }, () => 0.35 + Math.random() * 0.55),
        lineColors: Array.from({ length: lineCount }, () => pal.lines[Math.floor(Math.random() * pal.lines.length)]),
        color: pal.star[Math.floor(Math.random() * pal.star.length)],
        spin: (Math.random() * 2 - 1) * 0.6,
        tilt: Math.random() * Math.PI
    };
}

/**
 * Окно Win95: выпуклая рамка, полоса заголовка с тремя кнопками, «строки текста».
 * @param {CanvasRenderingContext2D} ctx
 * @param {FlyingObject} o
 * @param {number} cx центр окна
 * @param {number} cy
 * @param {number} w ширина
 * @param {ScreensaverPalette} pal
 * @param {string} font
 */
function drawWindow(ctx, o, cx, cy, w, pal, font) {
    const h = w * 0.72;
    const x = Math.round(cx - w / 2);
    const y = Math.round(cy - h / 2);
    const W = Math.round(w);
    const H = Math.round(h);
    const b = Math.max(1, Math.round(w / 90)); // толщина рамки

    // Тень как у окон сайта (4px 4px 0 rgba(0,0,0,.6))
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(x + b * 2, y + b * 2, W, H);

    // Корпус и выпуклая рамка
    ctx.fillStyle = pal.body;
    ctx.fillRect(x, y, W, H);
    ctx.fillStyle = pal.bevelLight;
    ctx.fillRect(x, y, W, b);
    ctx.fillRect(x, y, b, H);
    ctx.fillStyle = pal.bevelDark;
    ctx.fillRect(x, y + H - b, W, b);
    ctx.fillRect(x + W - b, y, b, H);

    // Полоса заголовка
    const tbH = Math.max(2, Math.round(h * 0.17));
    const tbX = x + b;
    const tbY = y + b;
    const tbW = W - b * 2;
    if (pal.title[0] === pal.title[1]) {
        ctx.fillStyle = pal.title[0];
    } else {
        const g = ctx.createLinearGradient(tbX, 0, tbX + tbW, 0);
        g.addColorStop(0, pal.title[0]);
        g.addColorStop(1, pal.title[1]);
        ctx.fillStyle = g;
    }
    ctx.fillRect(tbX, tbY, tbW, tbH);

    // Кнопки «свернуть / развернуть / закрыть»
    if (w > 34) {
        const cs = Math.max(3, Math.round(tbH * 0.66));
        const gap = Math.max(1, Math.round(cs * 0.12));
        const cyBtn = tbY + Math.round((tbH - cs) / 2);
        for (let i = 0; i < 3; i++) {
            const bx = tbX + tbW - (3 - i) * cs - (2 - i) * gap - Math.round(tbH * 0.25) - (i === 2 ? 0 : gap);
            ctx.fillStyle = pal.ctl;
            ctx.fillRect(bx, cyBtn, cs, cs);
            if (cs >= 8) {
                const e = Math.max(1, Math.round(cs / 14));
                ctx.fillStyle = pal.ctlLight;
                ctx.fillRect(bx, cyBtn, cs, e);
                ctx.fillRect(bx, cyBtn, e, cs);
                ctx.fillStyle = pal.ctlDark;
                ctx.fillRect(bx, cyBtn + cs - e, cs, e);
                ctx.fillRect(bx + cs - e, cyBtn, e, cs);
                // Глифы
                ctx.fillStyle = pal.ctlGlyph;
                const p = Math.max(1, Math.round(cs / 7));
                if (i === 0) {
                    ctx.fillRect(bx + p * 2, cyBtn + cs - p * 3, cs - p * 4, p);
                } else if (i === 1) {
                    ctx.fillRect(bx + p * 2, cyBtn + p * 2, cs - p * 4, p);
                    ctx.strokeStyle = pal.ctlGlyph;
                    ctx.lineWidth = Math.max(1, p * 0.6);
                    ctx.strokeRect(bx + p * 2 + 0.5, cyBtn + p * 2 + 0.5, cs - p * 4 - 1, cs - p * 4 - 1);
                } else {
                    ctx.strokeStyle = pal.ctlGlyph;
                    ctx.lineWidth = Math.max(1, p * 0.9);
                    ctx.beginPath();
                    ctx.moveTo(bx + p * 2, cyBtn + p * 2);
                    ctx.lineTo(bx + cs - p * 2, cyBtn + cs - p * 2);
                    ctx.moveTo(bx + cs - p * 2, cyBtn + p * 2);
                    ctx.lineTo(bx + p * 2, cyBtn + cs - p * 2);
                    ctx.stroke();
                }
            }
        }
    }

    // Название окна — только когда оно достаточно близко, чтобы читаться
    if (w > 160) {
        const fs = Math.round(tbH * 0.56);
        ctx.font = `bold ${fs}px ${font}`;
        ctx.fillStyle = pal.titleText;
        ctx.textBaseline = 'middle';
        ctx.fillText(o.title, tbX + Math.round(tbH * 0.4), tbY + tbH / 2 + 0.5);
    }

    // «Строки текста» внутри окна
    const pad = Math.round(w * 0.08);
    const lh = Math.max(1, Math.round(h * 0.055));
    let ly = tbY + tbH + pad;
    for (let i = 0; i < o.lines.length; i++) {
        if (ly + lh > y + H - pad) break;
        ctx.fillStyle = o.lineColors[i];
        ctx.fillRect(x + pad, ly, Math.round((W - pad * 2) * o.lines[i]), lh);
        ly += lh * 2.4;
    }
    // Мигающий курсор терминала в последней строке
    if (w > 60 && Math.floor(performance.now() / 500) % 2 === 0 && ly + lh <= y + H - pad) {
        ctx.fillStyle = pal.accent;
        ctx.fillRect(x + pad, ly, Math.max(2, Math.round(lh * 1.1)), lh * 1.6);
    }
}

/**
 * Шестилучевая снежинка (зима).
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} cx
 * @param {number} cy
 * @param {number} r
 * @param {number} angle
 * @param {string} color
 */
function drawFlake(ctx, cx, cy, r, angle, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1, r / 7);
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
        const a = angle + (i * Math.PI) / 3;
        const ex = cx + Math.cos(a) * r;
        const ey = cy + Math.sin(a) * r;
        ctx.moveTo(cx, cy);
        ctx.lineTo(ex, ey);
        if (r > 6) {
            // «Веточки» на двух третях луча
            const mx = cx + Math.cos(a) * r * 0.62;
            const my = cy + Math.sin(a) * r * 0.62;
            for (const s of [-1, 1]) {
                const ba = a + s * 0.7;
                ctx.moveTo(mx, my);
                ctx.lineTo(mx + Math.cos(ba) * r * 0.3, my + Math.sin(ba) * r * 0.3);
            }
        }
    }
    ctx.stroke();
}

/** @type {Promise<unknown> | null} */
let cssPromise = null;
/** Стили заставки — отдельный ленивый файл (основной CSS не растёт). */
function ensureScreensaverCss() {
    if (!cssPromise && typeof document !== 'undefined') {
        cssPromise = import('../../css/lazy-screensaver.css').catch(() => { cssPromise = null; });
    }
    return cssPromise;
}

/** @type {null | { root: HTMLElement, canvas: HTMLCanvasElement, raf: number, stop: () => void, closing: boolean }} */
let active = null;

/**
 * Включает заставку немедленно (без проверки бездействия).
 * @returns {boolean} включилась ли
 */
export function startScreensaver() {
    if (active || typeof document === 'undefined' || !document.body) return false;
    ensureScreensaverCss();
    const pal = getScreensaverPalette();

    const root = document.createElement('div');
    root.className = 'nisha-screensaver';
    // Каркас на случай, если ленивый CSS ещё не успел загрузиться (ручной запуск)
    root.style.cssText = `position:fixed;inset:0;z-index:2147483000;cursor:none;background:${pal.bg}`;
    root.setAttribute('aria-hidden', 'true');
    root.dataset.theme = pal === WINTER ? 'winter' : 'classic';
    const canvas = document.createElement('canvas');
    canvas.className = 'nisha-screensaver__canvas';
    const hint = document.createElement('div');
    hint.className = 'nisha-screensaver__hint';
    hint.textContent = tSafe('screensaver.hint', 'Пошевелите мышью или нажмите любую клавишу');
    root.append(canvas, hint);
    document.body.appendChild(root);

    const ctx = canvas.getContext('2d');
    if (!ctx) {
        root.remove();
        return false;
    }

    let font = "'Courier New', Courier, monospace";
    try {
        const v = getComputedStyle(document.documentElement).getPropertyValue('--font-mono').trim();
        if (v) font = v;
    } catch {}

    let width = 0;
    let height = 0;
    const resize = () => {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        width = window.innerWidth;
        height = window.innerHeight;
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    // Чем больше экран, тем больше «пространства»
    const area = Math.max(0.6, Math.min(1.6, (width * height) / (1440 * 900)));
    /** @type {FlyingObject[]} */
    const objects = [];
    for (let i = 0; i < Math.round(14 * area); i++) objects.push(spawnObject('win', pal, true));
    for (let i = 0; i < Math.round(150 * area); i++) objects.push(spawnObject('star', pal, true));
    if (pal.flakes) for (let i = 0; i < Math.round(26 * area); i++) objects.push(spawnObject('flake', pal, true));

    let last = performance.now();
    const frame = (/** @type {number} */ now) => {
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        const cx = width / 2;
        const cy = height / 2;
        const focal = Math.min(width, height) * 0.55;

        ctx.fillStyle = pal.bg;
        ctx.fillRect(0, 0, width, height);

        for (let i = 0; i < objects.length; i++) {
            const o = objects[i];
            o.z -= o.speed * dt;
            o.tilt += o.spin * dt;
            const sx = cx + (o.x / o.z) * focal;
            const sy = cy + (o.y / o.z) * focal;
            const margin = o.kind === 'win' ? (focal * 0.5) / o.z : 20;
            if (o.z <= Z_NEAR || sx < -margin || sx > width + margin || sy < -margin || sy > height + margin) {
                objects[i] = spawnObject(o.kind, pal);
            }
        }
        // Дальние рисуем первыми
        objects.sort((a, b) => b.z - a.z);

        for (const o of objects) {
            const sx = cx + (o.x / o.z) * focal;
            const sy = cy + (o.y / o.z) * focal;
            // Появление из темноты вдали
            const alpha = Math.max(0, Math.min(1, (Z_FAR - o.z) / 2.2));
            if (alpha <= 0) continue;
            ctx.globalAlpha = alpha;
            if (o.kind === 'win') {
                drawWindow(ctx, o, sx, sy, (focal * 0.36) / o.z, pal, font);
            } else if (o.kind === 'flake') {
                drawFlake(ctx, sx, sy, Math.max(2, (focal * 0.034) / o.z), o.tilt, o.color);
            } else {
                // Звезда со «шлейфом» — ощущение полёта
                const r = Math.max(0.6, 1.6 / o.z);
                const px = cx + (o.x / (o.z + o.speed * 0.06)) * focal;
                const py = cy + (o.y / (o.z + o.speed * 0.06)) * focal;
                ctx.strokeStyle = o.color;
                ctx.lineWidth = r;
                ctx.lineCap = 'round';
                ctx.beginPath();
                ctx.moveTo(px, py);
                ctx.lineTo(sx, sy);
                ctx.stroke();
            }
        }
        ctx.globalAlpha = 1;
        if (active) active.raf = requestAnimationFrame(frame);
    };

    const startedAt = performance.now();
    /** @type {{x:number,y:number}|null} */
    let anchor = null;

    /** @param {Event} e */
    const swallow = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (typeof /** @type {any} */ (e).stopImmediatePropagation === 'function') e.stopImmediatePropagation();
    };
    /** @param {PointerEvent|MouseEvent} e */
    const onMove = (e) => {
        if (performance.now() - startedAt < WAKE_GRACE_MS) return;
        if (!anchor) {
            anchor = { x: e.clientX, y: e.clientY };
            return;
        }
        if (Math.hypot(e.clientX - anchor.x, e.clientY - anchor.y) >= WAKE_MOVE_PX) stopScreensaver();
    };
    /** @param {Event} e */
    const onHard = (e) => {
        swallow(e);
        stopScreensaver();
    };
    const onHidden = () => {
        if (document.visibilityState === 'hidden') stopScreensaver(true);
    };

    const opts = { capture: true };
    window.addEventListener('pointermove', onMove, opts);
    window.addEventListener('pointerdown', onHard, opts);
    window.addEventListener('mousedown', onHard, opts);
    window.addEventListener('keydown', onHard, opts);
    window.addEventListener('wheel', onHard, { capture: true, passive: false });
    window.addEventListener('touchstart', onHard, { capture: true, passive: false });
    document.addEventListener('visibilitychange', onHidden);
    // Клик, начатый на заставке, не должен «провалиться» на страницу после её исчезновения
    root.addEventListener('click', swallow);

    const stop = () => {
        window.removeEventListener('resize', resize);
        window.removeEventListener('pointermove', onMove, opts);
        window.removeEventListener('pointerdown', onHard, opts);
        window.removeEventListener('mousedown', onHard, opts);
        window.removeEventListener('keydown', onHard, opts);
        window.removeEventListener('wheel', onHard, opts);
        window.removeEventListener('touchstart', onHard, opts);
        document.removeEventListener('visibilitychange', onHidden);
    };

    active = { root, canvas, raf: requestAnimationFrame(frame), stop, closing: false };
    // Плавное появление
    requestAnimationFrame(() => root.classList.add('is-visible'));
    return true;
}

/**
 * Выключает заставку (с плавным исчезновением, если не `instant`).
 * @param {boolean} [instant=false]
 */
export function stopScreensaver(instant = false) {
    const cur = active;
    if (!cur || cur.closing) return;
    cur.closing = true;
    cur.stop();
    const finish = () => {
        cancelAnimationFrame(cur.raf);
        cur.root.remove();
        if (active === cur) active = null;
        lastActivity = Date.now();
        scheduleIdleCheck();
    };
    if (instant) {
        finish();
        return;
    }
    cur.root.classList.remove('is-visible');
    setTimeout(finish, FADE_MS);
}

/** @returns {boolean} */
export function isScreensaverActive() {
    return Boolean(active);
}

// ---------- Отслеживание бездействия ----------
let lastActivity = Date.now();
let idleMs = SCREENSAVER_IDLE_MS;
/** @type {ReturnType<typeof setTimeout> | null} */
let idleTimer = null;
let initialized = false;

function markActivity() {
    if (!active) lastActivity = Date.now();
}

function scheduleIdleCheck() {
    if (!initialized) return;
    if (idleTimer) clearTimeout(idleTimer);
    const wait = Math.max(1000, idleMs - (Date.now() - lastActivity));
    idleTimer = setTimeout(onIdleCheck, wait);
}

function onIdleCheck() {
    idleTimer = null;
    if (active) return;
    if (Date.now() - lastActivity < idleMs) {
        scheduleIdleCheck();
        return;
    }
    if (canStartScreensaver()) {
        startScreensaver();
    } else {
        // Сейчас нельзя (ввод, видео, скрытая вкладка) — попробуем через полный интервал
        lastActivity = Date.now();
        scheduleIdleCheck();
    }
}

/**
 * Запускает слежение за бездействием.
 * @param {{ idleMs?: number }} [options]
 */
export function initScreensaver(options = {}) {
    if (typeof window === 'undefined' || initialized) return;
    initialized = true;
    if (canStartScreensaverOnDevice()) ensureScreensaverCss();
    if (typeof options.idleMs === 'number' && options.idleMs > 0) idleMs = options.idleMs;
    const passive = { passive: true, capture: true };
    for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll']) {
        window.addEventListener(ev, markActivity, passive);
    }
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') markActivity();
    });
    lastActivity = Date.now();
    scheduleIdleCheck();
}

if (typeof window !== 'undefined') {
    // Ручной запуск для проверки: nishaScreensaver.start()
    /** @type {any} */ (window).nishaScreensaver = { start: startScreensaver, stop: stopScreensaver };
}
