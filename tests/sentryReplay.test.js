import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import {
    REPLAY_ON_ERROR_SAMPLE_RATE,
    REPLAY_SESSION_SAMPLE_RATE,
    REPLAY_MASKED_ATTRIBUTES,
    getReplayOptions,
    scrubReplayRecordingEvent,
    shouldEnableReplay,
    stripUrlQuery,
} from '../js/core/sentry-replay-config.js';

const prodWindow = (extra = {}) => ({
    location: { hostname: 'www.nisha-store.shop' },
    navigator: { webdriver: false },
    MutationObserver: function MutationObserver() {},
    ...extra,
});

describe('Sentry Session Replay: privacy and sampling', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.resetModules();
        vi.doUnmock('../js/core/sentry-replay.js');
        delete globalThis.Sentry;
    });

    it('records 1% of sessions and every session with an error', () => {
        expect(REPLAY_SESSION_SAMPLE_RATE).toBe(0.01);
        expect(REPLAY_ON_ERROR_SAMPLE_RATE).toBe(1);
    });

    it('masks all text and inputs, blocks media, never captures request bodies', () => {
        const opts = getReplayOptions();
        expect(opts.maskAllText).toBe(true);
        expect(opts.maskAllInputs).toBe(true);
        expect(opts.blockAllMedia).toBe(true);
        expect(opts.networkCaptureBodies).toBe(false);
        expect(opts.networkDetailAllowUrls).toEqual([]);
        expect(opts.mask).toEqual(expect.arrayContaining(['input', 'textarea', 'select', '[contenteditable]']));
        expect(opts.block).toContain('iframe');
        // Телефон кладётся в data-phone кнопки "подтвердить номер" (orders-fetch.js)
        expect(REPLAY_MASKED_ATTRIBUTES).toEqual(
            expect.arrayContaining(['data-phone', 'value', 'placeholder', 'title'])
        );
        // href не маскируем, иначе в повторе ломаются стили <link href>
        expect(REPLAY_MASKED_ATTRIBUTES).not.toContain('href');
        expect(opts.beforeAddRecordingEvent).toBe(scrubReplayRecordingEvent);
    });

    it('strips query strings from fetch/xhr URLs in the recording', () => {
        expect(stripUrlQuery('https://nominatim.openstreetmap.org/reverse?lat=50.4&lon=30.5')).toBe(
            'https://nominatim.openstreetmap.org/reverse'
        );
        expect(stripUrlQuery('/rest/v1/orders#x')).toBe('/rest/v1/orders');
        expect(stripUrlQuery('/plain')).toBe('/plain');

        const fetchEvt = {
            type: 5,
            data: {
                tag: 'performanceSpan',
                payload: {
                    op: 'resource.fetch',
                    description: 'https://x.supabase.co/rest/v1/orders?phone=eq.380991234567',
                },
            },
        };
        expect(scrubReplayRecordingEvent(fetchEvt).data.payload.description).toBe(
            'https://x.supabase.co/rest/v1/orders'
        );

        const navEvt = {
            type: 5,
            data: { tag: 'performanceSpan', payload: { op: 'navigation.push', description: '/?item=42' } },
        };
        expect(scrubReplayRecordingEvent(navEvt).data.payload.description).toBe('/?item=42');

        const domEvt = { type: 3, data: { source: 2 } };
        expect(scrubReplayRecordingEvent(domEvt)).toBe(domEvt);
        expect(scrubReplayRecordingEvent(null)).toBe(null);
    });

    it('is enabled only in production browsers, not on localhost, in automation or without MutationObserver', () => {
        expect(shouldEnableReplay(prodWindow())).toBe(true);
        expect(shouldEnableReplay(prodWindow({ location: { hostname: 'localhost' } }))).toBe(false);
        expect(shouldEnableReplay(prodWindow({ location: { hostname: '127.0.0.1' } }))).toBe(false);
        expect(shouldEnableReplay(prodWindow({ navigator: { webdriver: true } }))).toBe(false);
        expect(shouldEnableReplay(prodWindow({ MutationObserver: undefined }))).toBe(false);
        expect(shouldEnableReplay(undefined)).toBe(false);
    });

    it('loads the replay chunk lazily after Sentry.init and adds it as an integration once', async () => {
        const integration = { name: 'Replay' };
        const createReplayIntegration = vi.fn(() => integration);
        vi.doMock('../js/core/sentry-replay.js', () => ({ createReplayIntegration }));
        vi.doMock('../js/core/sentry-replay-config.js', async orig => ({
            ...(await orig()),
            shouldEnableReplay: () => true,
        }));
        const telemetry = await import('../js/core/pwa-telemetry.js');
        telemetry.resetTelemetryTestState();

        globalThis.Sentry = { addIntegration: vi.fn() };
        vi.stubGlobal('requestIdleCallback', cb => {
            cb();
            return 1;
        });
        telemetry.initSentryReplayDeferred();
        telemetry.initSentryReplayDeferred();
        await vi.dynamicImportSettled();

        expect(createReplayIntegration).toHaveBeenCalledTimes(1);
        expect(globalThis.Sentry.addIntegration).toHaveBeenCalledWith(integration);
        vi.unstubAllGlobals();
    });

    it('skips replay when the SDK has no addIntegration', async () => {
        const createReplayIntegration = vi.fn();
        vi.doMock('../js/core/sentry-replay.js', () => ({ createReplayIntegration }));
        vi.doMock('../js/core/sentry-replay-config.js', async orig => ({
            ...(await orig()),
            shouldEnableReplay: () => true,
        }));
        const telemetry = await import('../js/core/pwa-telemetry.js');
        telemetry.resetTelemetryTestState();
        globalThis.Sentry = { init: vi.fn() };
        telemetry.initSentryReplayDeferred();
        await vi.dynamicImportSettled();
        expect(createReplayIntegration).not.toHaveBeenCalled();
    });

    it('passes replay sample rates to Sentry.init and keeps rrweb out of the main Sentry chunk', () => {
        const telemetrySrc = readFileSync('js/core/pwa-telemetry.js', 'utf8');
        expect(telemetrySrc).toContain('replaysSessionSampleRate: REPLAY_SESSION_SAMPLE_RATE');
        expect(telemetrySrc).toContain('replaysOnErrorSampleRate: REPLAY_ON_ERROR_SAMPLE_RATE');
        expect(telemetrySrc).toContain("import('./sentry-replay.js')");
        const viteSrc = readFileSync('vite.config.mjs', 'utf8');
        expect(viteSrc).toContain("return 'feature-sentry-replay'");
    });

    it('CSP allows the replay compression worker (blob:) and Sentry ingest', () => {
        const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'));
        const csp = vercel.headers
            .find(h => h.source === '/(.*)')
            .headers.find(h => h.key === 'Content-Security-Policy').value;
        const directive = name =>
            csp
                .split(';')
                .map(d => d.trim())
                .find(d => d.startsWith(name + ' ')) || '';
        expect(directive('worker-src')).toContain('blob:');
        expect(directive('connect-src')).toContain('https://*.sentry.io');
    });
});
