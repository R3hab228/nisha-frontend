// @ts-check
// Настройки Sentry Session Replay. Без импорта SDK, чтобы их можно было проверить в тестах.
//
// Приватность (магазин видит телефон, ФИО, адрес и оплату покупателя):
// - maskAllText: весь текст на странице записывается звёздочками;
// - maskAllInputs: значения всех полей ввода (телефон, ФИО, город, отделение, способ оплаты) не пишутся;
// - blockAllMedia: картинки, видео, canvas и svg заменяются пустыми блоками;
// - атрибуты с личными данными (data-phone и др.) маскируются;
// - тела и заголовки запросов не пишутся (networkDetailAllowUrls не задан),
//   а из URL запросов fetch/xhr вырезаются параметры (?phone=..., координаты и т.п.).

/** Частоты записи. Задаются в Sentry.init на корневом уровне. */
export const REPLAY_SESSION_SAMPLE_RATE = 0.01;
export const REPLAY_ON_ERROR_SAMPLE_RATE = 1.0;

/**
 * Атрибуты, значения которых заменяются звёздочками. Первые четыре: значения Sentry по умолчанию.
 * href здесь нет специально: иначе в повторе сломаются стили (<link href>).
 */
export const REPLAY_MASKED_ATTRIBUTES = [
    'title',
    'placeholder',
    'aria-label',
    'aria-description',
    'alt',
    'value',
    'data-phone',
    'data-email',
    'data-name',
    'data-address',
    'data-user-id',
];

/** Дополнительные селекторы, которые всегда маскируются или вырезаются целиком. */
export const REPLAY_MASK_SELECTORS = ['input', 'textarea', 'select', '[contenteditable]', '[data-sentry-mask]'];
export const REPLAY_BLOCK_SELECTORS = ['iframe', '[data-sentry-block]'];

const NETWORK_SPAN_OPS = new Set(['resource.fetch', 'resource.xhr', 'resource.beacon']);

/**
 * Убирает query и hash из URL: в них бывают телефон, координаты, токены.
 * @param {string} url
 * @returns {string}
 */
export function stripUrlQuery(url) {
    if (typeof url !== 'string') return url;
    const cut = url.search(/[?#]/);
    return cut === -1 ? url : url.slice(0, cut);
}

/**
 * Последний фильтр перед записью события в повтор: чистит URL сетевых запросов.
 * @param {any} event
 * @returns {any}
 */
export function scrubReplayRecordingEvent(event) {
    try {
        const data = event && event.data;
        if (!data || data.tag !== 'performanceSpan' || !data.payload) return event;
        const payload = data.payload;
        if (NETWORK_SPAN_OPS.has(payload.op) && typeof payload.description === 'string') {
            payload.description = stripUrlQuery(payload.description);
        }
    } catch {}
    return event;
}

/**
 * Включать ли Replay в этом окружении: только прод, не для автотестов и ботов.
 * @param {any} [win]
 * @returns {boolean}
 */
export function shouldEnableReplay(win = typeof window !== 'undefined' ? window : undefined) {
    if (!win || !win.location) return false;
    const host = String(win.location.hostname || '');
    if (!host || host === 'localhost' || host === '127.0.0.1' || host.endsWith('.local')) return false;
    if (win.navigator && win.navigator.webdriver) return false;
    if (typeof win.MutationObserver !== 'function') return false;
    return true;
}

/**
 * Опции для replayIntegration(...).
 */
export function getReplayOptions() {
    return {
        maskAllText: true,
        maskAllInputs: true,
        blockAllMedia: true,
        mask: REPLAY_MASK_SELECTORS,
        block: REPLAY_BLOCK_SELECTORS,
        maskAttributes: REPLAY_MASKED_ATTRIBUTES,
        networkDetailAllowUrls: [],
        networkCaptureBodies: false,
        beforeAddRecordingEvent: scrubReplayRecordingEvent,
    };
}
