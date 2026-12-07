// @ts-check
// ==========================================
// NISHA OFFLINE SYNC HELPERS
// Общие помощники для офлайн-избранного и офлайн-корзины:
// изменения сохраняются локально и досылаются на сервер, когда сеть вернётся.
// ==========================================

import { reportSilentError } from './report-error.js';

/**
 * true, если браузер точно знает, что сети нет.
 * @returns {boolean}
 */
export function isBrowserOffline() {
    return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/**
 * Похожа ли ошибка на обрыв сети (а не на отказ сервера/прав).
 * Supabase и fetch при отсутствии сети отдают TypeError «Failed to fetch» / «Load failed» / «NetworkError».
 * @param {any} err
 * @returns {boolean}
 */
export function isNetworkError(err) {
    if (isBrowserOffline()) return true;
    if (!err) return false;
    if (err.name === 'AbortError' || err.name === 'TimeoutError') return true;
    const msg = String((err && (err.message || err.details)) || err);
    return /failed to fetch|load failed|networkerror|network request failed|fetch failed|err_internet_disconnected/i.test(msg);
}

/**
 * Подписка на возврат сети (с небольшой задержкой: сразу после события «online» запросы часто ещё падают).
 * @param {() => void} fn
 * @param {number} [delayMs=1200]
 * @returns {() => void} функция отписки
 */
export function onBackOnline(fn, delayMs = 1200) {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return () => {};
    /** @type {ReturnType<typeof setTimeout> | null} */
    let timer = null;
    const handler = () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
            timer = null;
            try {
                fn();
            } catch (err) {
                reportSilentError(err, { action: 'on_back_online_handler' });
            }
        }, delayMs);
    };
    window.addEventListener('online', handler);
    return () => {
        window.removeEventListener('online', handler);
        if (timer) clearTimeout(timer);
    };
}
