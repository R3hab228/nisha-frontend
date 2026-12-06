// @ts-check
// Тихий отчёт об ошибке, которую код намеренно проглатывает (есть фолбэк, пользователь ничего не видит).
// Уходит в Sentry с уровнем warning, без Telegram-алертов: чтобы такие сбои было видно,
// но они не будили админа. Если телеметрия ещё не загрузилась — только console.debug.

/**
 * @param {unknown} err
 * @param {Record<string, unknown>} [context]
 */
export function reportSilentError(err, context = {}) {
    if (!err) return;
    try {
        const g = /** @type {any} */ (globalThis);
        if (typeof g.captureWarning === 'function') {
            g.captureWarning(err, context);
        } else {
            console.debug('[silent error]', context.action || '', err);
        }
    } catch {
        // отчёт об ошибке никогда не должен ронять вызывающий код
    }
}
