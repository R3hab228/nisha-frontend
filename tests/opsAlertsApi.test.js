// @ts-nocheck
import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';

const require = createRequire(import.meta.url);
const { runUptimeChecks } = require('../api/uptime.js');
const sentryAlert = require('../api/sentry-alert.js');
const { handleSentryWebhook, formatSentryAlert, verifySentrySignature } = sentryAlert;

const html = () =>
    new Response('<!doctype html><html></html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
    });
const json = (status, body) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const noSleep = () => Promise.resolve();
const SITE = 'https://www.nisha-store.shop/';

describe('api/uptime: общий health-чек сайт + API + база', () => {
    it('по умолчанию не ходит на свой же домен (Cloudflare даёт серверам Vercel 403)', async () => {
        const fetchImpl = vi.fn(async () => json(200, { database: { status: 'connected' } }));
        const r = await runUptimeChecks({ fetchImpl, sleep: noSleep, siteUrl: '' });
        expect(r.httpStatus).toBe(200);
        expect(r.body.site.via).toBe('edge');
        expect(fetchImpl).toHaveBeenCalledTimes(1);
        expect(String(fetchImpl.mock.calls[0][0])).toContain('/api/health?strict=1');
    });

    it('200, когда сайт и API с базой в порядке', async () => {
        const fetchImpl = vi.fn(async url =>
            String(url).includes('/api/health')
                ? json(200, { status: 'ok', database: { status: 'connected' } })
                : html()
        );
        const r = await runUptimeChecks({ fetchImpl, sleep: noSleep, siteUrl: SITE });
        expect(r.httpStatus).toBe(200);
        expect(r.body.status).toBe('ok');
        expect(r.body.failed).toEqual([]);
        expect(fetchImpl.mock.calls.some(([u]) => String(u).includes('strict=1'))).toBe(true);
    });

    it('503 и failed=[api], когда бэкенд не видит базу', async () => {
        const fetchImpl = vi.fn(async url =>
            String(url).includes('/api/health')
                ? json(503, { status: 'degraded', database: { status: 'unreachable' } })
                : html()
        );
        const r = await runUptimeChecks({ fetchImpl, sleep: noSleep, siteUrl: SITE });
        expect(r.httpStatus).toBe(503);
        expect(r.body.failed).toEqual(['api']);
        expect(r.body.api.error).toBe('database_unreachable');
    });

    it('разовый сетевой обрыв API повторяется один раз и не поднимает тревогу', async () => {
        let apiCalls = 0;
        const fetchImpl = vi.fn(async url => {
            if (!String(url).includes('/api/health')) return html();
            apiCalls++;
            if (apiCalls === 1) throw new TypeError('fetch failed');
            return json(200, { database: { status: 'connected' } });
        });
        const r = await runUptimeChecks({ fetchImpl, sleep: noSleep, siteUrl: SITE });
        expect(r.httpStatus).toBe(200);
        expect(r.body.api.attempts).toBe(2);
    });

    it('503 и failed=[site], когда главная отдаёт не HTML', async () => {
        const fetchImpl = vi.fn(async url =>
            String(url).includes('/api/health') ? json(200, { database: { status: 'connected' } }) : json(500, {})
        );
        const r = await runUptimeChecks({ fetchImpl, sleep: noSleep, siteUrl: SITE });
        expect(r.httpStatus).toBe(503);
        expect(r.body.failed).toEqual(['site']);
    });
});

const SECRET = 'test-client-secret';
const sign = raw => crypto.createHmac('sha256', SECRET).update(raw).digest('hex');

function makeReq(payload, { resource = 'event_alert', signature, method = 'POST' } = {}) {
    const raw = Buffer.from(JSON.stringify(payload));
    const req = Readable.from([raw]);
    req.method = method;
    req.headers = { 'sentry-hook-resource': resource, 'sentry-hook-signature': signature ?? sign(raw) };
    return req;
}

function makeRes() {
    const res = { statusCode: 200, headers: {}, body: undefined };
    res.setHeader = (k, v) => {
        res.headers[k] = v;
    };
    res.status = c => {
        res.statusCode = c;
        return res;
    };
    res.json = b => {
        res.body = b;
        return res;
    };
    return res;
}

const env = { SENTRY_WEBHOOK_SECRET: SECRET, TG_BOT_TOKEN: '123:abc', TG_ADMIN_ID: '42' };
const eventAlert = {
    action: 'triggered',
    data: {
        triggered_rule: '🛒 Сбой оформления заказа',
        event: {
            title: 'Checkout failed: ORDER_STATUS_UNKNOWN <script>',
            culprit: 'POST /api/create-order',
            level: 'error',
            environment: 'production',
            web_url: 'https://nisha-store-6w.sentry.io/issues/1/events/abc/',
            tags: [
                ['flow', 'checkout'],
                ['request_id', 'req-1'],
            ],
        },
    },
};

describe('api/sentry-alert: вебхук Sentry → Telegram', () => {
    it('проверяет подпись HMAC-SHA256', () => {
        const raw = Buffer.from('{"a":1}');
        expect(verifySentrySignature(raw, sign(raw), SECRET)).toBe(true);
        expect(verifySentrySignature(raw, sign(Buffer.from('{"a":2}')), SECRET)).toBe(false);
        expect(verifySentrySignature(raw, 'zz', SECRET)).toBe(false);
        expect(verifySentrySignature(raw, sign(raw), '')).toBe(false);
    });

    it('шлёт алерт админу с экранированием и кнопкой на Sentry', async () => {
        const fetchImpl = vi.fn(async () => new Response('{}', { status: 200 }));
        const res = makeRes();
        await handleSentryWebhook(makeReq(eventAlert), res, { env, fetchImpl });
        expect(res.statusCode).toBe(200);
        expect(fetchImpl).toHaveBeenCalledTimes(1);
        const [url, init] = fetchImpl.mock.calls[0];
        expect(url).toBe('https://api.telegram.org/bot123:abc/sendMessage');
        const body = JSON.parse(init.body);
        expect(body.chat_id).toBe('42');
        expect(body.text).toContain('🛒');
        expect(body.text).toContain('&lt;script&gt;');
        expect(body.text).not.toContain('<script>');
        expect(body.reply_markup.inline_keyboard[0][0].url).toBe(
            'https://nisha-store-6w.sentry.io/issues/1/events/abc/'
        );
    });

    it('отклоняет запрос с чужой подписью и ничего не шлёт', async () => {
        const fetchImpl = vi.fn();
        const res = makeRes();
        await handleSentryWebhook(makeReq(eventAlert, { signature: 'a'.repeat(64) }), res, { env, fetchImpl });
        expect(res.statusCode).toBe(401);
        expect(fetchImpl).not.toHaveBeenCalled();
    });

    it('503, пока секреты не заданы', async () => {
        const res = makeRes();
        await handleSentryWebhook(makeReq(eventAlert), res, { env: {}, fetchImpl: vi.fn() });
        expect(res.statusCode).toBe(503);
    });

    it('тихо подтверждает не-алертные события (installation)', async () => {
        const fetchImpl = vi.fn();
        const res = makeRes();
        await handleSentryWebhook(makeReq({ action: 'created', data: {} }, { resource: 'installation' }), res, {
            env,
            fetchImpl,
        });
        expect(res.statusCode).toBe(200);
        expect(fetchImpl).not.toHaveBeenCalled();
    });

    it('форматирует metric alert: тревога и отбой', () => {
        const crit = formatSentryAlert('metric_alert', {
            action: 'critical',
            data: {
                description_title: 'Всплеск ошибок',
                description_text: '25 событий за 10 мин',
                web_url: 'https://sentry.io/x',
            },
        });
        expect(crit.text).toContain('🔴');
        expect(crit.text).toContain('Всплеск ошибок');
        const ok = formatSentryAlert('metric_alert', {
            action: 'resolved',
            data: { description_title: 'Всплеск ошибок' },
        });
        expect(ok.text).toContain('✅');
    });

    it('не ставит в кнопку ссылки не на sentry.io', () => {
        const m = formatSentryAlert('event_alert', {
            data: { triggered_rule: 'x', event: { title: 't', web_url: 'https://evil.example/' } },
        });
        expect(m.url).toBe('');
    });
});
