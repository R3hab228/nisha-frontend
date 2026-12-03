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

/** @type {ReturnType<typeof setTimeout> | null} */
let tickTimer = null;
let started = false;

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
    if (st.mode === 'off' || !isDesktop()) {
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
        time.textContent = '';
        el.setAttribute('aria-label', label.textContent);
        return st;
    }
    el.classList.remove('is-greeting');
    label.textContent = tSafe('newyear.until', { year: st.year, defaultValue: `ДО НОВОГО ${st.year}` });
    time.textContent = formatCountdown(st.ms, tSafe('newyear.days_short', 'д'));
    return st;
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

/** Запускает отсчёт (вызывается из app.js). */
export function initNewYearCountdown() {
    if (started || typeof document === 'undefined') return;
    const el = document.getElementById('nyCountdown');
    if (!el) return;
    started = true;
    schedule();
    document.addEventListener('visibilitychange', schedule);
    try {
        const mq = window.matchMedia(DESKTOP_QUERY);
        if (typeof mq.addEventListener === 'function') mq.addEventListener('change', schedule);
    } catch {}
    onAppEvent('nisha:language-changed', schedule);
}
