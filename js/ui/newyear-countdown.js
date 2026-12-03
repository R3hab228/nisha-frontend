// @ts-check
// ==========================================
// NISHA — обратный отсчёт до Нового года под логотипом (только ПК)
// ==========================================
// С 1 по 31 декабря под «[ NISHA ]» тикает «ДО НОВОГО 2027 · 28д 12:34:56» (местное время).
// С 1 по 7 января — поздравление. В остальное время и на телефонах/планшетах блока нет.
// Обновляется раз в секунду только пока вкладка видна; текст — через textContent.

import { onAppEvent } from '../core/action-registry.js';
import { tSafe } from '../core/runtime-env.js';

export const NY_GREETING_DAYS = 7;
const DESKTOP_QUERY = '(hover: hover) and (pointer: fine) and (min-width: 900px)';

/**
 * Что показывать в эту дату.
 * @param {Date} [now]
 * @returns {{ mode: 'countdown', year: number, ms: number } | { mode: 'greeting', year: number } | { mode: 'off' }}
 */
export function newYearState(now = new Date()) {
    const month = now.getMonth();
    const day = now.getDate();
    if (month === 11) {
        const year = now.getFullYear() + 1;
        const ms = new Date(year, 0, 1, 0, 0, 0, 0).getTime() - now.getTime();
        return { mode: 'countdown', year, ms: Math.max(0, ms) };
    }
    if (month === 0 && day <= NY_GREETING_DAYS) return { mode: 'greeting', year: now.getFullYear() };
    return { mode: 'off' };
}

/**
 * Разбивает миллисекунды на дни/часы/минуты/секунды (секунды округляются вверх — «00:00:00» только в полночь).
 * @param {number} ms
 * @returns {{ d: number, h: number, m: number, s: number }}
 */
export function splitCountdown(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    return {
        d: Math.floor(total / 86400),
        h: Math.floor((total % 86400) / 3600),
        m: Math.floor((total % 3600) / 60),
        s: total % 60
    };
}

/**
 * «28д 12:34:56»; в последний день — без дней.
 * @param {number} ms
 * @param {string} dayUnit
 * @returns {string}
 */
export function formatCountdown(ms, dayUnit = 'д') {
    const { d, h, m, s } = splitCountdown(ms);
    const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');
    const clock = `${pad(h)}:${pad(m)}:${pad(s)}`;
    return d > 0 ? `${d}${dayUnit} ${clock}` : clock;
}

/**
 * Разбивает «28д 12:34:56» на куски для табло: числа, единица дней, двоеточия, пробелы.
 * @param {string} text
 * @returns {Array<{ kind: 'num'|'unit'|'colon'|'space', text: string }>}
 */
export function tokenizeCountdown(text) {
    /** @type {Array<{ kind: 'num'|'unit'|'colon'|'space', text: string }>} */
    const out = [];
    const re = /(\d+)|(:)|(\s+)|([^\d:\s]+)/g;
    let m;
    while ((m = re.exec(String(text || ''))) !== null) {
        if (m[1]) out.push({ kind: 'num', text: m[1] });
        else if (m[2]) out.push({ kind: 'colon', text: ':' });
        else if (m[3]) out.push({ kind: 'space', text: ' ' });
        else out.push({ kind: 'unit', text: m[4] });
    }
    return out;
}

/**
 * Рисует цифры табло (только textContent / span, без HTML-строк).
 * @param {HTMLElement} time
 * @param {string} text
 */
function paintTime(time, text) {
    if (time.dataset.text === text) return;
    const prev = time.dataset.text || '';
    time.dataset.text = text;
    time.setAttribute('aria-label', text);
    const tokens = tokenizeCountdown(text);
    // Та же раскладка (обычная секунда) — меняем только изменившиеся плитки и «перекидываем» их
    const sameShape = prev && tokenizeCountdown(prev).map((t) => t.kind + t.text.length).join() === tokens.map((t) => t.kind + t.text.length).join();
    if (sameShape) {
        const nums = time.querySelectorAll('.ny-num');
        let i = 0;
        for (const t of tokens) {
            if (t.kind !== 'num') continue;
            const span = /** @type {HTMLElement | undefined} */ (nums[i++]);
            if (span && span.textContent !== t.text) { span.textContent = t.text; flip(span); }
        }
        return;
    }
    const frag = document.createDocumentFragment();
    for (const t of tokenizeCountdown(text)) {
        if (t.kind === 'space') { frag.appendChild(document.createTextNode(' ')); continue; }
        const span = document.createElement('span');
        span.className = `ny-${t.kind}`;
        span.textContent = t.text;
        if (t.kind !== 'num') span.setAttribute('aria-hidden', 'true');
        frag.appendChild(span);
    }
    time.replaceChildren(frag);
}

/** Короткий «переброс» плитки при смене цифры (без анимации, если человек её отключил). */
function flip(/** @type {HTMLElement} */ span) {
    try {
        if (typeof span.animate !== 'function') return;
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        if (document.documentElement.classList.contains('low-power-mode')) return;
        span.animate(
            [{ transform: 'scaleY(0.15)', filter: 'brightness(1.8)' }, { transform: 'scaleY(1)', filter: 'brightness(1)' }],
            { duration: 240, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' }
        );
    } catch {}
}

/** Размер шрифта, при котором строка ровно во всю ширину «[ NISHA ]» (между этими границами). */
export const NY_FONT_MIN_PX = 9;
export const NY_FONT_MAX_PX = 20;

/**
 * Подбирает размер шрифта, чтобы строка шириной needPx при fontPx заняла availPx.
 * @param {number} availPx ширина названия
 * @param {number} needPx ширина строки при fontPx
 * @param {number} fontPx текущий размер
 * @returns {number}
 */
export function fitFontPx(availPx, needPx, fontPx) {
    if (!(availPx > 0) || !(needPx > 0) || !(fontPx > 0)) return fontPx;
    const next = Math.floor((fontPx * availPx / needPx) * 4) / 4; // шаг 0.25px, с запасом вниз
    return Math.min(NY_FONT_MAX_PX, Math.max(NY_FONT_MIN_PX, next));
}

/**
 * Где на самом деле нарисованы символы «[ NISHA ]» внутри рамки: у моноширинного шрифта
 * «[» и «]» стоят с отступами внутри своих клеток, поэтому края по рамке шире видимого текста.
 * @param {HTMLElement} title
 * @param {number} box ширина рамки без курсора
 * @returns {{ left: number, width: number }}
 */
function titleInk(title, box) {
    try {
        const cs = getComputedStyle(title);
        const text = (title.textContent || '').trim();
        const ctx = document.createElement('canvas').getContext('2d');
        if (!ctx || !text) return { left: 0, width: box };
        ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
        const ls = Number.parseFloat(cs.letterSpacing) || 0;
        if (ls && 'letterSpacing' in ctx) /** @type {any} */ (ctx).letterSpacing = `${ls}px`;
        const m = ctx.measureText(text);
        const adv = m.width || box;
        const scale = box / adv; // поправка на разницу измерения canvas и страницы
        const left = Math.max(0, -m.actualBoundingBoxLeft) * scale;
        const right = Math.max(0, adv - m.actualBoundingBoxRight - (ls || 0)) * scale;
        const width = box - left - right;
        return width > 40 ? { left, width } : { left: 0, width: box };
    } catch {
        return { left: 0, width: box };
    }
}

/** @type {ReturnType<typeof setTimeout> | null} */
let tickTimer = null;
/** Ключ последней подгонки: меняется только при смене текста по длине, языка или ширины названия. */
let fitKey = '';
let started = false;
/** Ленивый CSS табло загружен — без него плашку не показываем (не мигнёт голым текстом). */
let cssReady = false;

function isDesktop() {
    try {
        return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(DESKTOP_QUERY).matches;
    } catch {
        return false;
    }
}

/** @param {HTMLElement} el */
function render(el) {
    const st = newYearState();
    if (st.mode === 'off' || !isDesktop() || !cssReady) {
        el.hidden = true;
        return st;
    }
    el.hidden = false;
    const label = /** @type {HTMLElement | null} */ (el.querySelector('.ny-label'));
    const time = /** @type {HTMLElement | null} */ (el.querySelector('.ny-time'));
    if (!label || !time) return st;
    if (st.mode === 'greeting' || st.ms <= 0) {
        const year = st.mode === 'greeting' ? st.year : st.year;
        el.classList.add('is-greeting');
        label.textContent = tSafe('newyear.happy', { year, defaultValue: `С НОВЫМ ${year} ГОДОМ!` });
        time.replaceChildren();
        time.dataset.text = '';
        el.setAttribute('aria-label', label.textContent);
        return st;
    }
    el.classList.remove('is-greeting');
    label.textContent = tSafe('newyear.until', { year: st.year, defaultValue: `ДО НОВОГО ${st.year}` });
    paintTime(time, formatCountdown(st.ms, tSafe('newyear.days_short', 'д')));
    // Двоеточия мигают как на электронных часах: тусклые на нечётных секундах
    el.classList.toggle('is-odd', splitCountdown(st.ms).s % 2 === 1);
    fitToTitle(el, label, time);
    return st;
}

/**
 * Строка отсчёта во всю ширину названия «[ NISHA ]»: края совпадают (label слева, цифры справа).
 * Цифры моноширинные, поэтому пересчёт нужен только когда меняется число символов, язык или ширина названия.
 * @param {HTMLElement} el
 * @param {HTMLElement} label
 * @param {HTMLElement} time
 */
function fitToTitle(el, label, time) {
    // Ширина самого текста «[ NISHA ]» — без мигающего курсора (border-right у .typewriter)
    const title = /** @type {HTMLElement | null} */ (document.querySelector('.header-brand .typewriter'));
    if (!title) return;
    const caret = Number.parseFloat(getComputedStyle(title).borderRightWidth) || 0;
    const box = title.getBoundingClientRect().width - caret;
    if (box < 40) return; // логотип ещё «печатается» — подгоним, когда допечатается
    const ink = titleInk(title, box);
    const avail = ink.width;
    const key = `${Math.round(box)}|${label.textContent}|${(time.textContent || '').length}`;
    if (key === fitKey) return;
    fitKey = key;
    const cs = getComputedStyle(el);
    const font = Number.parseFloat(cs.fontSize) || 13;
    // Подпись — отдельной строкой сверху, во всю ширину подгоняем строку плиток
    const tiles = [...time.children].reduce((w, c) => w + c.getBoundingClientRect().width
        + (Number.parseFloat(getComputedStyle(c).marginLeft) || 0) + (Number.parseFloat(getComputedStyle(c).marginRight) || 0), 0);
    el.style.setProperty('--ny-font', `${fitFontPx(avail, tiles, font)}px`);
    el.style.setProperty('--ny-width', `${Math.round(avail)}px`);
    el.style.setProperty('--ny-offset', `${Math.round(ink.left)}px`);
    el.classList.add('is-fitted');
}

function schedule() {
    if (tickTimer) clearTimeout(tickTimer);
    tickTimer = null;
    const el = document.getElementById('nyCountdown');
    if (!el) return;
    const st = render(el);
    if (st.mode === 'off' || document.visibilityState === 'hidden' || el.hidden) return;
    // Следующий тик — ровно на смене секунды, чтобы цифры менялись ровно
    const delay = 1000 - (Date.now() % 1000) + 15;
    tickTimer = setTimeout(schedule, st.mode === 'greeting' ? 60_000 : delay);
}

/** @type {Promise<unknown> | null} */
let cssPromise = null;
/** Стили табло лежат в ленивом css/lazy-newyear.css: грузим только на ПК, когда отсчёт виден. */
function start() {
    if (!isDesktop()) { schedule(); return; }
    if (!cssPromise) {
        cssPromise = import('../../css/lazy-newyear.css').then(
            () => { cssReady = true; fitKey = ''; },
            () => { cssPromise = null; }
        );
    }
    cssPromise.then(schedule);
}

/** Запускает отсчёт (вызывается из app.js). */
export function initNewYearCountdown() {
    if (started || typeof document === 'undefined') return;
    const el = document.getElementById('nyCountdown');
    if (!el) return;
    if (newYearState().mode === 'off') return; // вне сезона ничего не грузим
    started = true;
    start();
    document.addEventListener('visibilitychange', schedule);
    try {
        const mq = window.matchMedia(DESKTOP_QUERY);
        if (typeof mq.addEventListener === 'function') mq.addEventListener('change', start);
    } catch {}
    onAppEvent('nisha:language-changed', () => { fitKey = ''; schedule(); });
    // Шрифт логотипа догружается / окно меняет размер — подгоняем заново
    const title = document.querySelector('.header-brand .typewriter');
    if (title && typeof ResizeObserver === 'function') {
        new ResizeObserver(() => { fitKey = ''; const e = document.getElementById('nyCountdown'); if (e && !e.hidden) render(e); }).observe(title);
    }
}
