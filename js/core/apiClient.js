// @ts-check
// ==========================================
// NISHA STORE - PROTECTED API CLIENT (js/core/apiClient.js)
// ==========================================
// Единый защищенный транспортный уровень для общения с бэкендом:
// - Автоматические таймауты (AbortController) против зависаний при холодном старте Render
// - Умные повторы (Retry с экспоненциальной задержкой) при сетевых сбоях и статусах 408/429/502/503/504
// - Дедупликация идентичных параллельных запросов (In-Flight Deduplication)
// - Ключи идемпотентности (Idempotency Key) для критических транзакций (заказы, предложки)
// - Безопасный парсинг JSON без падений при HTML-страницах ошибок прокси/Cloudflare

import { trackBusy } from './busy-cursor.js';
import { invokeAction, registerActions } from './action-registry.js';
import { getRuntimeSiteLang, tSafe } from './runtime-env.js';
import { reportSilentError } from './report-error.js';

const DEFAULT_BASE_URL = 'https://nisha-api.onrender.com';
    const DEFAULT_TIMEOUT_MS = 12000;
    const UPLOAD_TIMEOUT_MS = 45000;
    const RETRYABLE_STATUSES = new Set([408, 429, 502, 503, 504]);
    const PUBLIC_NO_AUTH_PATHS = new Set([
        '/ping',
        '/api/hit',
        '/api/rum',
        '/api/exchange-rates',
        '/api/vapid-key',
        '/api/np-proxy',
        '/api/calc-delivery',
        '/api/item-view'
    ]);

    // Карта активных in-flight запросов для предотвращения дублирующего спама
    const inFlightRequests = new Map();
    /** @type {Promise<string> | null} */
    let inFlightSessionRefresh = null;

    /**
     * Безопасно читает exp (в секундах) из payload JWT без валидации подписи.
     * @param {string} token
     * @returns {number | null}
     */
    function readJwtExpSeconds(token) {
        try {
            const parts = String(token || '').split('.');
            if (parts.length !== 3) return null;
            const b64 = parts[1].replaceAll('-', '+').replaceAll('_', '/');
            const padded = b64.padEnd(b64.length + ((4 - (b64.length % 4)) % 4), '=');
            const rawJson = typeof atob === 'function' ? atob(padded) : '';
            if (!rawJson) return null;
            const parsed = JSON.parse(rawJson);
            return typeof parsed?.exp === 'number' && Number.isFinite(parsed.exp) ? parsed.exp : null;
        } catch {
            return null;
        }
    }

    /**
     * Проверяет, истёк ли JWT-токен (или истечёт в ближайшие leewaySec секунд).
     * @param {import('./types.js').NishaSupabaseSession | null} session
     * @param {string} token
     * @param {number} [leewaySec=30]
     * @returns {boolean}
     */
    function isAccessTokenExpiring(session, token, leewaySec = 30) {
        const expSec = (typeof session?.expires_at === 'number' && Number.isFinite(session.expires_at))
            ? session.expires_at
            : readJwtExpSeconds(token);
        if (expSec === null) return false;
        return (expSec * 1000) <= (Date.now() + leewaySec * 1000);
    }

    /**
     * Возвращает актуальный Bearer-токен Supabase: если кэшированный истёк/истекает —
     * тихо обновляет сессию (с дедупликацией параллельных запросов) и не шлёт протухший JWT.
     * @param {import('./types.js').NishaSupabaseClient | null} sb
     * @param {boolean} [forceRefresh=false]
     * @returns {Promise<string>}
     */
    async function resolveFreshAccessToken(sb, forceRefresh = false) {
        if (!sb || !sb.auth || typeof sb.auth.getSession !== 'function') return '';
        try {
            const sess = await sb.auth.getSession();
            const session = sess?.data?.session || null;
            const tok = String(session?.access_token || '').trim();
            if (!tok && !forceRefresh) return '';

            if (!forceRefresh && tok && !isAccessTokenExpiring(session, tok, 30)) {
                return tok;
            }

            const refreshSession = sb.auth.refreshSession;
            if (typeof refreshSession === 'function') {
                if (!inFlightSessionRefresh) {
                    const currentRefresh = Promise.race([
                        Promise.resolve()
                            .then(() => refreshSession.call(sb.auth))
                            .then((refreshed) => {
                                const nextSess = refreshed?.data?.session || null;
                                const nextTok = String(nextSess?.access_token || '').trim();
                                if (!nextTok || isAccessTokenExpiring(nextSess, nextTok, 0)) return '';
                                return nextTok;
                            })
                            .catch(() => ''),
                        waitMsDelay(20000).then(() => '')
                    ]).finally(() => {
                        if (inFlightSessionRefresh === currentRefresh) {
                            inFlightSessionRefresh = null;
                        }
                    });
                    inFlightSessionRefresh = currentRefresh;
                }
                const refreshedTok = await Promise.race([
                    inFlightSessionRefresh,
                    waitMsDelay(4000).then(() => '')
                ]);
                if (refreshedTok) return refreshedTok;
            }

            // Если рефреш не сработал, отправляем токен только если он ещё физически не протух
            if (tok && !isAccessTokenExpiring(session, tok, 0)) {
                return tok;
            }
            return '';
        } catch {
            return '';
        }
    }

    function getBaseUrl() {
        const envUrl = window.ENV && window.ENV.API_BASE_URL;
        return String(envUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
    }

    /** @param {string} endpoint */
    function resolveUrl(endpoint) {
        if (!endpoint) return getBaseUrl();
        const str = String(endpoint).trim();
        if (/^https?:\/\//i.test(str)) return str;
        const cleanPath = str.startsWith('/') ? str : '/' + str;
        return getBaseUrl() + cleanPath;
    }

    function generateIdempotencyKey(prefix = 'req') {
        const rand = (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
            ? crypto.randomUUID().replaceAll('-', '').slice(0, 10)
            : (invokeAction('generateShortId', 8) || Date.now().toString(36));
        return `${prefix}_${Date.now()}_${rand}`;
    }

    /** @param {number} ms */
    function waitMsDelay(ms) {
        const g = /** @type {any} */ (globalThis);
        if (typeof g.sleep === 'function') {
            return g.sleep(ms);
        }
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    /** @param {unknown} body */
    function isFormDataBody(body) {
        return typeof FormData !== 'undefined' && body instanceof FormData;
    }

    /** @param {number} timeoutMs @param {AbortSignal | null | undefined} externalSignal */
    function createTimeoutSignal(timeoutMs, externalSignal) {
        const hasNativeTimeout = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function';
        /** @type {AbortSignal | null} */
        let timeoutSig = null;
        /** @type {ReturnType<typeof setTimeout> | null} */
        let fallbackTimer = null;
        let timedOut = false;

        if (timeoutMs > 0) {
            if (hasNativeTimeout) {
                timeoutSig = AbortSignal.timeout(timeoutMs);
            } else if (typeof AbortController !== 'undefined') {
                const fallbackCtrl = new AbortController();
                fallbackTimer = setTimeout(() => {
                    timedOut = true;
                    const err = new Error(tSafe('errors.server_timeout', 'Превышено время ожидания ответа от сервера'));
                    err.name = 'TimeoutError';
                    fallbackCtrl.abort(err);
                }, timeoutMs);
                timeoutSig = fallbackCtrl.signal;
            }
        }

        let signal;
        /** @type {(() => void) | null} */
        let detachSignalListeners = null;
        if (externalSignal && timeoutSig) {
            if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function') {
                signal = AbortSignal.any([externalSignal, timeoutSig]);
            } else if (typeof AbortController !== 'undefined') {
                const combinedCtrl = new AbortController();
                const onExtAbort = () => {
                    if (!combinedCtrl.signal.aborted) combinedCtrl.abort(externalSignal.reason);
                };
                const onTimeoutAbort = () => {
                    if (!combinedCtrl.signal.aborted) combinedCtrl.abort(timeoutSig.reason);
                };
                if (externalSignal.aborted) onExtAbort();
                else externalSignal.addEventListener('abort', onExtAbort, { once: true });
                if (timeoutSig.aborted) onTimeoutAbort();
                else timeoutSig.addEventListener('abort', onTimeoutAbort, { once: true });
                detachSignalListeners = () => {
                    try { externalSignal.removeEventListener('abort', onExtAbort); } catch {}
                    try { timeoutSig.removeEventListener('abort', onTimeoutAbort); } catch {}
                };
                signal = combinedCtrl.signal;
            } else {
                signal = externalSignal;
            }
        } else {
            signal = externalSignal || timeoutSig || undefined;
        }

        return {
            signal,
            isTimedOut: () => timedOut || Boolean(timeoutSig?.aborted),
            cleanup: () => {
                if (fallbackTimer) {
                    clearTimeout(fallbackTimer);
                    fallbackTimer = null;
                }
                if (detachSignalListeners) {
                    detachSignalListeners();
                    detachSignalListeners = null;
                }
            }
        };
    }

    /**
     * Вычисляет задержку между ретраями с ограниченным decorrelated jitter (0.75x–1.25x),
     * чтобы при кратковременном сбое клиенты не перегружали сервер синхронными повторами.
     * @param {number} baseDelayMs
     * @param {number} attempt
     * @param {boolean} [isRateLimit=false]
     * @returns {number}
     */
    function computeRetryDelayWithJitter(baseDelayMs, attempt, isRateLimit = false) {
        const raw = isRateLimit
            ? Math.max(2500, baseDelayMs * (attempt + 1))
            : baseDelayMs * (attempt + 1);
        const jitterFactor = 0.75 + Math.random() * 0.5;
        return Math.max(50, Math.round(raw * jitterFactor));
    }

    /**
     * Низкоуровневый защищенный запрос с поддержкой таймаута и авто-повтора.
     * Возвращает нативный объект Response.
     * @param {string} endpoint
     * @param {Record<string, any>} [options]
     */
    async function fetchRaw(endpoint, options = {}) {
        if (typeof navigator !== 'undefined' && navigator.onLine === false && !options.allowOffline) {
            /** @type {Error & { isOffline?: boolean, isNetworkError?: boolean }} */
            const offlineErr = new Error(tSafe('errors.offline', 'Нет подключения к интернету. Проверьте сеть и попробуйте снова.'));
            offlineErr.isOffline = true;
            offlineErr.isNetworkError = true;
            throw offlineErr;
        }

        const url = resolveUrl(endpoint);
        const method = String(options.method || 'GET').toUpperCase();
        const isUpload = isFormDataBody(options.body);
        const timeoutMs = typeof options.timeout === 'number'
            ? options.timeout
            : (isUpload ? UPLOAD_TIMEOUT_MS : DEFAULT_TIMEOUT_MS);

        const maxRetries = typeof options.retries === 'number'
            ? Math.max(0, options.retries)
            : (method === 'GET' ? 2 : 0);

        const baseRetryDelay = typeof options.retryDelay === 'number' ? options.retryDelay : 1200;

        const targetPathname = (() => {
            try {
                const pageOrigin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : 'https://www.nisha-store.shop';
                return new URL(url, pageOrigin).pathname;
            } catch {
                return '';
            }
        })();
        const isPublicNoAuthEndpoint = options.auth === false || (
            options.auth !== true && (
                PUBLIC_NO_AUTH_PATHS.has(targetPathname) ||
                (method === 'GET' && targetPathname === '/api/reviews')
            )
        );
        const skipLangHeader = targetPathname === '/ping' || targetPathname === '/api/rum';

        const headers = new Headers(options.headers || {});
        if (!skipLangHeader && !headers.has('X-Site-Lang')) {
            headers.set('X-Site-Lang', getRuntimeSiteLang());
        }
        let finalBody = options.body;

        // Автоматическая передача свежего JWT токена текущей авторизованной сессии Supabase (только для приватных/аутентифицируемых маршрутов)
        let autoAuthSb = null;
        let autoAuthAttached = false;
        if (!isPublicNoAuthEndpoint && !headers.has('Authorization') && typeof window !== 'undefined') {
            try {
                const pageOrigin = window.location?.origin || '';
                const apiOrigin = new URL(getBaseUrl(), pageOrigin || 'https://www.nisha-store.shop').origin;
                const targetOrigin = new URL(url, pageOrigin || apiOrigin).origin;
                if (targetOrigin === apiOrigin || (pageOrigin && targetOrigin === pageOrigin)) {
                    const sb = window._supabase || invokeAction('getSupabase');
                    if (sb && sb.auth && typeof sb.auth.getSession === 'function') {
                        autoAuthSb = sb;
                        const tok = await resolveFreshAccessToken(sb, false);
                        if (tok) {
                            headers.set('Authorization', `Bearer ${tok}`);
                            autoAuthAttached = true;
                        }
                    }
                }
            } catch (authErr) {
                // Запрос уйдёт без токена: сервер ответит 401, но причину важно видеть.
                reportSilentError(authErr, { action: 'api_attach_auth_token' });
            }
        }

        if (isUpload && options.idempotencyKey && !headers.has('X-Idempotency-Key')) {
            headers.set('X-Idempotency-Key', String(options.idempotencyKey));
        }

        if (finalBody !== undefined && finalBody !== null && !isUpload) {
            if (typeof finalBody === 'object' && !(finalBody instanceof Blob) && !(finalBody instanceof URLSearchParams)) {
                if (options.idempotencyKey && finalBody && typeof finalBody === 'object' && !Array.isArray(finalBody) && !finalBody.idempotencyKey) {
                    finalBody = { ...finalBody, idempotencyKey: options.idempotencyKey };
                }
                finalBody = JSON.stringify(finalBody);
                if (!headers.has('Content-Type')) {
                    headers.set('Content-Type', 'application/json');
                }
            }
            if (!headers.has('Accept')) {
                headers.set('Accept', 'application/json');
            }
        }

        let lastError = null;

        for (let attempt = 0; attempt <= maxRetries; attempt++) {
            const { signal, isTimedOut, cleanup } = createTimeoutSignal(timeoutMs, options.signal);

            try {
                /** @type {RequestInit} */
                const fetchOpts = {
                    method,
                    headers,
                    signal
                };
                if (finalBody !== undefined && finalBody !== null && method !== 'GET' && method !== 'HEAD') {
                    fetchOpts.body = finalBody;
                }
                if (options.cache) fetchOpts.cache = options.cache;
                if (options.credentials) fetchOpts.credentials = options.credentials;
                if (options.mode) fetchOpts.mode = options.mode;
                if (options.keepalive) fetchOpts.keepalive = options.keepalive;

                let response = await fetch(url, fetchOpts);
                cleanup();

                // Если сервер вернул 401 (например, рассинхрон часов или токен истёк в полёте) — один тихий refresh + повтор
                if (
                    response.status === 401 &&
                    autoAuthAttached &&
                    autoAuthSb &&
                    !isUpload &&
                    !options._authRetried
                ) {
                    const refreshedTok = await resolveFreshAccessToken(autoAuthSb, true);
                    if (refreshedTok) {
                        headers.set('Authorization', `Bearer ${refreshedTok}`);
                        options = { ...options, _authRetried: true };
                        const retrySig = createTimeoutSignal(timeoutMs, options.signal);
                        try {
                            response = await fetch(url, { ...fetchOpts, headers, signal: retrySig.signal });
                            retrySig.cleanup();
                        } catch (retryErr) {
                            const retryTimedOut = retrySig.isTimedOut();
                            retrySig.cleanup();
                            if (retryTimedOut && retryErr && typeof retryErr === 'object') {
                                /** @type {any} */ (retryErr).isTimeout = true;
                            }
                            throw retryErr;
                        }
                    }
                }

                if (!response.ok && RETRYABLE_STATUSES.has(response.status) && attempt < maxRetries) {
                    const waitMs = computeRetryDelayWithJitter(baseRetryDelay, attempt, response.status === 429);
                    await waitMsDelay(waitMs);
                    continue;
                }

                return response;
            } catch (err) {
                cleanup();

                // Если запрос был отменен внешним AbortController пользователя — не повторяем
                if (options.signal && options.signal.aborted && !isTimedOut()) {
                    throw err;
                }

                const errObj = /** @type {any} */ (err);
                if (isTimedOut() || errObj?.name === 'TimeoutError') {
                    /** @type {Error & { isTimeout?: boolean }} */
                    const timeoutErr = new Error(tSafe('errors.server_timeout', 'Превышено время ожидания ответа от сервера'));
                    timeoutErr.name = 'AbortError';
                    timeoutErr.isTimeout = true;
                    lastError = timeoutErr;
                } else {
                    if (errObj && typeof errObj === 'object') errObj.isNetworkError = true;
                    lastError = err;
                }

                if (attempt < maxRetries) {
                    if (typeof navigator !== 'undefined' && navigator.onLine === false && !options.allowOffline) {
                        throw lastError;
                    }
                    await waitMsDelay(computeRetryDelayWithJitter(baseRetryDelay, attempt, false));
                    continue;
                }
                throw lastError;
            }
        }

        throw lastError || new Error('Ошибка сети при обращении к серверу');
    }

    /**
     * Безопасное чтение JSON из ответа сервера
     * @param {Response} response
     */
    async function parseResponseSafe(response) {
        const text = await response.text();
        if (!text || !text.trim()) {
            return { success: response.ok, _status: response.status };
        }
        try {
            const parsed = JSON.parse(text);
            if (parsed && typeof parsed === 'object') {
                try {
                    Object.defineProperty(parsed, '_status', { value: response.status, enumerable: false });
                    Object.defineProperty(parsed, '_ok', { value: response.ok, enumerable: false });
                } catch {}
            }
            return parsed;
        } catch (parseErr) {
            return {
                success: false,
                _status: response.status,
                _ok: false,
                _nonJson: true,
                rawText: text.slice(0, 300),
                message: `Ошибка сервера (HTTP ${response.status})`
            };
        }
    }

    /**
     * Основной метод выполнения API-запроса с парсингом JSON и опциональной дедупликацией
     * @param {string} endpoint
     * @param {Record<string, any>} [options]
     */
    async function request(endpoint, options = {}) {
        const url = resolveUrl(endpoint);
        const method = String(options.method || 'GET').toUpperCase();
        // Do not share an in-flight promise when the caller passes an AbortSignal (aborting one caller must not abort another)
        const shouldDedupe = Boolean(options.dedupe) && !options.signal;

        let dedupeKey = null;
        if (shouldDedupe && !isFormDataBody(options.body)) {
            const bodyHash = options.body
                ? (typeof options.body === 'string' ? options.body : JSON.stringify(options.body))
                : '';
            dedupeKey = `${method}:${url}:${bodyHash}`;
            if (inFlightRequests.has(dedupeKey)) {
                return inFlightRequests.get(dedupeKey);
            }
        }

        const executePromise = (async () => {
            const response = await fetchRaw(url, options);
            const data = await parseResponseSafe(response);
            const requestId = response.headers && typeof response.headers.get === 'function'
                ? response.headers.get('X-Request-Id')
                : null;
            if (requestId && data && typeof data === 'object') {
                try {
                    Object.defineProperty(data, '_requestId', { value: requestId, enumerable: false });
                } catch {}
            }

            if (options.throwOnHttpError && !response.ok) {
                const errMessage = (data && (data.message || data.error)) || `Сетевая ошибка HTTP ${response.status}`;
                /** @type {Error & { status?: number, data?: any, requestId?: string | null }} */
                const httpErr = new Error(errMessage);
                httpErr.status = response.status;
                if (requestId) httpErr.requestId = requestId;
                httpErr.data = data;
                throw httpErr;
            }

            if (data && data._nonJson && !response.ok) {
                /** @type {Error & { status?: number, data?: any, requestId?: string | null }} */
                const nonJsonErr = new Error(data.message || `Ошибка сервера HTTP ${response.status}`);
                nonJsonErr.status = response.status;
                if (requestId) nonJsonErr.requestId = requestId;
                nonJsonErr.data = data;
                throw nonJsonErr;
            }

            return data;
        })();

        if (dedupeKey) {
            inFlightRequests.set(dedupeKey, executePromise);
            executePromise.finally(() => {
                inFlightRequests.delete(dedupeKey);
            }).catch(() => {});
        }

        // Песочные часы Win95, только если человек ждёт ответа на своё действие (фоновые запросы — без часов)
        return options.keepalive || options.background ? executePromise : trackBusy(executePromise);
    }

    /** @param {string} endpoint @param {Record<string, any>} [options] */
    function get(endpoint, options = {}) {
        return request(endpoint, { ...options, method: 'GET' });
    }

    /** @param {string} endpoint @param {any} [body] @param {Record<string, any>} [options] */
    function post(endpoint, body = {}, options = {}) {
        return request(endpoint, { ...options, method: 'POST', body });
    }

    /** @param {string} endpoint @param {FormData} formData @param {Record<string, any>} [options] */
    function postForm(endpoint, formData, options = {}) {
        return request(endpoint, {
            timeout: UPLOAD_TIMEOUT_MS,
            retries: options.idempotencyKey ? 2 : 0,
            retryDelay: 1500,
            ...options,
            method: 'POST',
            body: formData
        });
    }

    function ping() {
        return fetchRaw('/ping', {
            method: 'GET',
            cache: 'no-store',
            timeout: 8000,
            retries: 0
        }).catch(() => null);
    }

    let lastPingTime = 0;
    const PING_COOLDOWN_MS = 4 * 60 * 1000; // 4 минуты кулдаун между пингами

    function warmupBackendServer(force = false) {
        const now = Date.now();
        if (!force && (now - lastPingTime < PING_COOLDOWN_MS)) return null;
        lastPingTime = now;
        if (typeof apiClient !== 'undefined' && typeof apiClient.ping === 'function') {
            return apiClient.ping();
        }
        return ping();
    }

    const apiClient = {
        getBaseUrl,
        resolveUrl,
        generateIdempotencyKey,
        fetchRaw,
        request,
        get,
        post,
        postForm,
        ping,
        warmup: warmupBackendServer
    };

    window.apiClient = apiClient;
    window.warmupBackendServer = warmupBackendServer;
    registerActions({
        apiRequest: request,
        warmupBackendServer
    });
    if (typeof globalThis !== 'undefined') {
        const g = /** @type {any} */ (globalThis);
        g.apiClient = apiClient;
        g.apiRequest = request;
        g.warmupBackendServer = warmupBackendServer;
    }

    // Фоновый прогрев при входе на сайт (в моменты простоя браузера, не тормозит загрузку каталога)
    if (typeof window !== 'undefined') {
        if ('requestIdleCallback' in window) {
            setTimeout(() => requestIdleCallback(() => warmupBackendServer(), { timeout: 3000 }), 1200);
        } else {
            setTimeout(() => warmupBackendServer(), 2000);
        }
    }
