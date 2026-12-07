// api/sentry-alert.js — приёмник вебхука Sentry → сообщение админу в Telegram.
// Штатной интеграции Sentry ↔ Telegram нет, поэтому алерты Sentry идут через «Internal Integration»
// (Sentry → Settings → Developer Settings) на этот адрес, а он пересылает их боту.
// Живёт на Vercel, а не на бэкенде Render: тревога «API упал» должна дойти, даже когда Render лежит.
//
// Переменные окружения Vercel:
//   SENTRY_WEBHOOK_SECRET — Client Secret внутренней интеграции (подпись sentry-hook-signature)
//   TG_BOT_TOKEN          — токен бота (тот же, что на Render)
//   TG_ADMIN_ID / ADMIN_ID — chat id админа; ALERTS_CHAT_ID — другой чат, если нужен

const crypto = require('node:crypto');

const TELEGRAM_TIMEOUT_MS = 5000;
const MAX_BODY_BYTES = 512 * 1024;

/** @param {unknown} value */
function escapeHtml(value) {
    return String(value ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;');
}

/** @param {unknown} value @param {number} max */
function clip(value, max) {
    const s = String(value ?? '')
        .replace(/\s+/g, ' ')
        .trim();
    return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** Только https-ссылки на sentry.io попадают в кнопку/текст. @param {unknown} url */
function safeSentryUrl(url) {
    try {
        const u = new URL(String(url || ''));
        if (u.protocol === 'https:' && (u.hostname === 'sentry.io' || u.hostname.endsWith('.sentry.io'))) return u.href;
    } catch {}
    return '';
}

/**
 * Подпись Sentry: HMAC-SHA256(client secret, тело запроса) в hex, заголовок sentry-hook-signature.
 * @param {Buffer|string} rawBody @param {unknown} signature @param {string} secret
 */
function verifySentrySignature(rawBody, signature, secret) {
    if (!secret || typeof signature !== 'string' || !/^[0-9a-f]{64}$/i.test(signature)) return false;
    const expected = crypto.createHmac('sha256', secret).update(rawBody).digest();
    const provided = Buffer.from(signature, 'hex');
    return provided.length === expected.length && crypto.timingSafeEqual(provided, expected);
}

/** @param {any} tags @param {string} key */
function readTag(tags, key) {
    if (!Array.isArray(tags)) return '';
    for (const t of tags) {
        if (Array.isArray(t) && t[0] === key) return String(t[1] ?? '');
        if (t && typeof t === 'object' && t.key === key) return String(t.value ?? '');
    }
    return '';
}

/**
 * Превращает вебхук Sentry в текст для Telegram. null — событие не про тревогу, молча подтверждаем.
 * @param {string} resource заголовок sentry-hook-resource
 * @param {any} payload
 * @returns {{ text: string, url: string } | null}
 */
function formatSentryAlert(resource, payload) {
    const data = (payload && payload.data) || {};

    if (resource === 'event_alert') {
        const ev = data.event || {};
        const rule = clip(data.triggered_rule || 'Sentry alert', 120);
        const isCheckout = readTag(ev.tags, 'flow') === 'checkout';
        const isUptime = /uptime|недоступн/i.test(rule) || String(ev.type || '').includes('uptime');
        const icon = isCheckout ? '🛒' : isUptime ? '🔴' : '🚨';
        const url = safeSentryUrl(ev.web_url || ev.issue_url);
        const lines = [
            `${icon} <b>${escapeHtml(rule)}</b>`,
            '',
            `<b>${escapeHtml(clip(ev.title || ev.message || 'Без названия', 300))}</b>`,
        ];
        if (ev.culprit) lines.push(`📍 <code>${escapeHtml(clip(ev.culprit, 200))}</code>`);
        const meta = [
            ev.level,
            ev.environment,
            readTag(ev.tags, 'request_id') && `req ${readTag(ev.tags, 'request_id')}`,
        ]
            .filter(Boolean)
            .map(v => escapeHtml(clip(v, 60)));
        if (meta.length) lines.push(`<i>${meta.join(' · ')}</i>`);
        return { text: lines.join('\n'), url };
    }

    if (resource === 'metric_alert') {
        const action = String(payload.action || '');
        const icon = action === 'resolved' ? '✅' : action === 'warning' ? '🟠' : '🔴';
        const label = action === 'resolved' ? 'Отбой' : action === 'warning' ? 'Предупреждение' : 'Тревога';
        const title = clip(
            data.description_title || data.metric_alert?.title || data.metric_alert?.alert_rule?.name || 'Metric alert',
            200
        );
        const lines = [`${icon} <b>${label}: ${escapeHtml(title)}</b>`];
        if (data.description_text) lines.push(escapeHtml(clip(data.description_text, 400)));
        return { text: lines.join('\n'), url: safeSentryUrl(data.web_url) };
    }

    return null;
}

/**
 * Подпись считается по сырому телу, поэтому сначала читаем поток (не трогая req.body:
 * на Vercel обращение к нему запускает разбор JSON). Разобранное тело — только запасной вариант.
 * @param {any} req
 */
async function readRawBody(req) {
    const chunks = [];
    if (req && req.readable && typeof req[Symbol.asyncIterator] === 'function') {
        let size = 0;
        for await (const chunk of req) {
            size += chunk.length;
            if (size > MAX_BODY_BYTES) throw Object.assign(new Error('payload_too_large'), { status: 413 });
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
    }
    if (chunks.length > 0) return Buffer.concat(chunks);
    const body = req ? req.body : undefined;
    if (Buffer.isBuffer(body)) return body;
    if (typeof body === 'string') return Buffer.from(body);
    if (body && typeof body === 'object') return Buffer.from(JSON.stringify(body));
    return Buffer.alloc(0);
}

/**
 * @param {{ text: string, url: string }} message
 * @param {{ token: string, chatId: string, fetchImpl?: typeof fetch }} opts
 */
async function sendTelegram(message, opts) {
    const fetchImpl = opts.fetchImpl || fetch;
    const body = {
        chat_id: opts.chatId,
        text: message.text.slice(0, 3900),
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        ...(message.url
            ? { reply_markup: { inline_keyboard: [[{ text: 'Открыть в Sentry', url: message.url }]] } }
            : {}),
    };
    const res = await fetchImpl(`https://api.telegram.org/bot${opts.token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TELEGRAM_TIMEOUT_MS),
    });
    return res.ok;
}

/**
 * @param {any} req @param {any} res
 * @param {{ env?: Record<string, string|undefined>, fetchImpl?: typeof fetch }} [deps]
 */
async function handleSentryWebhook(req, res, deps = {}) {
    const env = deps.env || process.env;
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        return res.status(405).json({ error: 'method_not_allowed' });
    }

    const secret = String(env.SENTRY_WEBHOOK_SECRET || '').trim();
    const token = String(env.TG_BOT_TOKEN || '').trim();
    const chatId = String(env.ALERTS_CHAT_ID || env.TG_ADMIN_ID || env.ADMIN_ID || '').trim();
    if (!secret || !token || !chatId) {
        return res.status(503).json({ error: 'not_configured' });
    }

    let raw;
    try {
        raw = await readRawBody(req);
    } catch (err) {
        return res.status(/** @type {any} */ (err).status || 400).json({ error: 'bad_body' });
    }

    if (!verifySentrySignature(raw, req.headers['sentry-hook-signature'], secret)) {
        return res.status(401).json({ error: 'bad_signature' });
    }

    let payload;
    try {
        payload = JSON.parse(raw.toString('utf8'));
    } catch {
        return res.status(400).json({ error: 'bad_json' });
    }

    const resource = String(req.headers['sentry-hook-resource'] || '');
    const message = formatSentryAlert(resource, payload);
    if (!message) return res.status(200).json({ ok: true, skipped: resource || 'unknown' });

    try {
        const sent = await sendTelegram(message, { token, chatId, fetchImpl: deps.fetchImpl });
        if (!sent) return res.status(502).json({ ok: false, error: 'telegram_rejected' });
    } catch {
        return res.status(502).json({ ok: false, error: 'telegram_unreachable' });
    }
    return res.status(200).json({ ok: true });
}

module.exports = function handler(req, res) {
    return handleSentryWebhook(req, res);
};
module.exports.handleSentryWebhook = handleSentryWebhook;
module.exports.formatSentryAlert = formatSentryAlert;
module.exports.verifySentrySignature = verifySentrySignature;
