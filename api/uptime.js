// api/uptime.js — общий health-чек «сайт + API + база» для одного uptime-монитора Sentry.
// В бесплатном Sentry одно место под uptime-монитор, поэтому один адрес проверяет всё сразу:
//  • сам ответ функции = домен, Cloudflare и Vercel живы (монитор ходит через www.nisha-store.shop);
//  • главная страница отдаёт HTML — только если задан UPTIME_SITE_URL: запрос функции к своему же
//    домену идёт через Cloudflare, а он показывает серверам Vercel challenge (403), это ложная тревога;
//  • бэкенд на Render отвечает /api/health?strict=1 (503, если не видит базу Supabase).
// 200 — всё в порядке, 503 — что-то упало; в теле JSON видно, что именно (Sentry сохраняет тело ответа).

const API_HEALTH_URL = (
    process.env.UPTIME_API_HEALTH_URL || 'https://nisha-api.onrender.com/api/health?strict=1'
).trim();
const SITE_TIMEOUT_MS = 8000;
const API_TIMEOUT_MS = 20000;
const RETRY_DELAY_MS = 1500;

/**
 * @param {string} url
 * @param {number} timeoutMs
 * @param {typeof fetch} fetchImpl
 */
async function timedFetch(url, timeoutMs, fetchImpl) {
    const started = Date.now();
    const res = await fetchImpl(url, {
        method: 'GET',
        headers: { 'User-Agent': 'NishaUptime/1.0 (+vercel)', Accept: 'text/html,application/json' },
        redirect: 'follow',
        cache: 'no-store',
        signal: AbortSignal.timeout(timeoutMs),
    });
    return { res, ms: Date.now() - started };
}

/** @param {unknown} err */
function describeError(err) {
    const e = /** @type {any} */ (err);
    if (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) return 'timeout';
    return String((e && (e.cause?.code || e.code || e.message)) || 'network_error').slice(0, 120);
}

/** @param {typeof fetch} fetchImpl @param {string} siteUrl */
async function checkSite(fetchImpl, siteUrl) {
    if (!siteUrl) return { ok: true, status: 200, ms: 0, via: 'edge' };
    try {
        const { res, ms } = await timedFetch(siteUrl, SITE_TIMEOUT_MS, fetchImpl);
        const type = String(res.headers.get('content-type') || '');
        const ok = res.status === 200 && type.includes('text/html');
        return { ok, status: res.status, ms, ...(ok ? {} : { error: `unexpected ${res.status} ${type}`.trim() }) };
    } catch (err) {
        return { ok: false, status: 0, ms: 0, error: describeError(err) };
    }
}

/**
 * Одна повторная попытка только при сетевом сбое (не при 5xx): разовый обрыв соединения
 * не должен будить владельца ночью. Монитор Sentry сам ждёт 2 провала подряд.
 * @param {typeof fetch} fetchImpl
 * @param {(ms: number) => Promise<void>} sleep
 */
async function checkApi(fetchImpl, sleep) {
    for (let attempt = 1; attempt <= 2; attempt++) {
        try {
            const { res, ms } = await timedFetch(API_HEALTH_URL, API_TIMEOUT_MS, fetchImpl);
            /** @type {any} */
            let body = null;
            try {
                body = await res.json();
            } catch {}
            const db = body && body.database ? String(body.database.status || '') : '';
            const ok = res.status === 200 && (!db || db === 'connected');
            return {
                ok,
                status: res.status,
                ms,
                db: db || 'unknown',
                attempts: attempt,
                ...(ok ? {} : { error: db === 'unreachable' ? 'database_unreachable' : `http_${res.status}` }),
            };
        } catch (err) {
            const reason = describeError(err);
            if (attempt === 2 || reason === 'timeout') {
                return { ok: false, status: 0, ms: 0, db: 'unknown', attempts: attempt, error: reason };
            }
            await sleep(RETRY_DELAY_MS);
        }
    }
    return { ok: false, status: 0, ms: 0, db: 'unknown', attempts: 2, error: 'unreachable' };
}

/**
 * @param {{ fetchImpl?: typeof fetch, sleep?: (ms: number) => Promise<void>, siteUrl?: string }} [deps]
 */
async function runUptimeChecks(deps = {}) {
    const fetchImpl = deps.fetchImpl || fetch;
    const sleep = deps.sleep || (ms => new Promise(r => setTimeout(r, ms)));
    const siteUrl = String(deps.siteUrl ?? process.env.UPTIME_SITE_URL ?? '').trim();
    const [site, api] = await Promise.all([checkSite(fetchImpl, siteUrl), checkApi(fetchImpl, sleep)]);
    const ok = site.ok && api.ok;
    return {
        httpStatus: ok ? 200 : 503,
        body: {
            status: ok ? 'ok' : 'down',
            failed: [site.ok ? null : 'site', api.ok ? null : 'api'].filter(Boolean),
            site,
            api,
            checkedAt: new Date().toISOString(),
        },
    };
}

module.exports = async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.setHeader('X-Robots-Tag', 'noindex');
    if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.setHeader('Allow', 'GET, HEAD');
        return res.status(405).json({ error: 'method_not_allowed' });
    }
    const result = await runUptimeChecks();
    return res.status(result.httpStatus).json(result.body);
};

module.exports.runUptimeChecks = runUptimeChecks;
