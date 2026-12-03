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

/** Семисегментные цифры (как на электронных часах Win95-эпохи): сегменты a–g. */
export const SEGMENTS_BY_DIGIT = /** @type {Record<string, string>} */ ({
    0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg',
    5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg'
});
/** Контуры сегментов в рамке 12×20 */
const SEGMENT_POINTS = /** @type {Record<string, string>} */ ({
    a: '2.4,0.8 9.6,0.8 8.4,2.4 3.6,2.4',
    b: '10.8,1.9 10.8,9.3 9.3,8.5 9.3,3.5',
    c: '10.8,10.7 10.8,18.1 9.3,16.5 9.3,11.5',
    d: '3.6,17.6 8.4,17.6 9.6,19.2 2.4,19.2',
    e: '1.2,10.7 2.7,11.5 2.7,16.5 1.2,18.1',
    f: '1.2,1.9 2.7,3.5 2.7,8.5 1.2,9.3',
    g: '2.6,10 3.6,9.2 8.4,9.2 9.4,10 8.4,10.8 3.6,10.8'
});
const SVG_NS = 'http://www.w3.org/2000/svg';

/** @returns {SVGSVGElement} одна цифра: все 7 сегментов, горящие с классом is-on */
function makeDigit() {
    const svg = /** @type {SVGSVGElement} */ (document.createElementNS(SVG_NS, 'svg'));
    svg.setAttribute('viewBox', '0 0 12 20');
    svg.setAttribute('class', 'ny-digit');
    svg.setAttribute('aria-hidden', 'true');
    for (const [name, points] of Object.entries(SEGMENT_POINTS)) {
        const seg = document.createElementNS(SVG_NS, 'polygon');
        seg.setAttribute('points', points);
        seg.setAttribute('class', 'ny-seg');
        seg.dataset.seg = name;
        svg.appendChild(seg);
    }
    return svg;
}

/** @param {SVGSVGElement} svg @param {string} ch */
function setDigit(svg, ch) {
    const on = SEGMENTS_BY_DIGIT[ch] || '';
    for (const seg of /** @type {NodeListOf<SVGElement>} */ (svg.querySelectorAll('.ny-seg'))) {
        seg.classList.toggle('is-on', on.includes(seg.dataset.seg || '-'));
    }
}

/** @param {HTMLElement} span @param {string} value */
function setNumber(span, value) {
    if (span.dataset.v === value) return;
    span.dataset.v = value;
    while (span.children.length < value.length) span.appendChild(makeDigit());
    while (span.children.length > value.length) span.lastElementChild?.remove();
    [...value].forEach((ch, i) => setDigit(/** @type {SVGSVGElement} */ (span.children[i]), ch));
}

/**
 * Рисует табло (только createElement / textContent, без HTML-строк).
 * Для экранных чтецов — aria-label с обычным текстом.
 * @param {HTMLElement} time
 * @param {string} text
 */
function paintTime(time, text) {
    if (time.dataset.text === text) return;
    const prev = time.dataset.text || '';
    time.dataset.text = text;
    time.setAttribute('aria-label', text);
    const tokens = tokenizeCountdown(text);
    // Та же раскладка (обычная секунда) — только зажигаем/гасим сегменты
    const shape = (/** @type {string} */ s) => tokenizeCountdown(s).map((t) => (t.kind === 'num' ? `n${t.text.length}` : t.kind + t.text)).join();
    if (prev && shape(prev) === shape(text)) {
        const nums = /** @type {NodeListOf<HTMLElement>} */ (time.querySelectorAll('.ny-num'));
        let i = 0;
        for (const t of tokens) if (t.kind === 'num' && nums[i]) setNumber(nums[i++], t.text);
        return;
    }
    const frag = document.createDocumentFragment();
    for (const t of tokens) {
        if (t.kind === 'space') continue;
        const span = document.createElement('span');
        span.className = `ny-${t.kind}`;
        span.setAttribute('aria-hidden', 'true');
        if (t.kind === 'num') setNumber(span, t.text);
        else if (t.kind === 'unit') span.textContent = t.text;
        frag.appendChild(span);
    }
    time.replaceChildren(frag);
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
    // Окошко Win95: рамки в px не масштабируются, всё остальное (цифры, поля табло) — в em
    const px = (/** @type {CSSStyleDeclaration} */ st, /** @type {string[]} */ keys) => keys.reduce((sum, k) => sum + (Number.parseFloat(/** @type {any} */ (st)[k]) || 0), 0);
    const ts = getComputedStyle(time);
    const fixed = px(cs, ['borderLeftWidth', 'borderRightWidth']) + px(ts, ['borderLeftWidth', 'borderRightWidth']);
    const digits = [...time.children].reduce((w, c) => w + c.getBoundingClientRect().width
        + px(getComputedStyle(c), ['marginLeft', 'marginRight']), 0);
    const need = digits + px(ts, ['paddingLeft', 'paddingRight', 'marginLeft', 'marginRight']);
    el.style.setProperty('--ny-font', `${fitFontPx(avail - fixed, need, font)}px`);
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
