import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { isStaleChunkError, tryRecoverFromChunkError } from '../js/core/lazy-loader.js';
import { registerAction } from '../js/core/action-registry.js';

describe('Frontend Reliability: Stale Chunk Recovery, Offline Fail-Fast & Request-ID', () => {
    const originalOnLine = Object.getOwnPropertyDescriptor(navigator, 'onLine');
    const storageMap = new Map();
    let apiClient;

    beforeAll(async () => {
        globalThis.window = globalThis.window || globalThis;
        globalThis.window.ENV = {
            API_BASE_URL: 'https://api.nisha-test.shop/'
        };
        if (!globalThis.window.location || !globalThis.window.location.href) {
            globalThis.window.location = {
                href: 'https://www.nisha-store.shop/catalog',
                replace: vi.fn()
            };
        }
        if (typeof globalThis.sessionStorage === 'undefined') {
            globalThis.sessionStorage = {
                getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
                setItem: (k, v) => { storageMap.set(k, String(v)); },
                removeItem: (k) => { storageMap.delete(k); },
                clear: () => { storageMap.clear(); }
            };
        }
        await import('../js/core/apiClient.js');
        apiClient = globalThis.apiClient;
    });

    beforeEach(() => {
        storageMap.clear();
        if (typeof sessionStorage !== 'undefined') {
            sessionStorage.clear();
        }
    });

    afterEach(() => {
        if (originalOnLine) {
            Object.defineProperty(navigator, 'onLine', originalOnLine);
        } else {
            Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
        }
        vi.restoreAllMocks();
    });

    it('detects stale deploy chunk errors across browsers and ignores regular runtime errors', () => {
        expect(isStaleChunkError(new TypeError('Failed to fetch dynamically imported module: https://www.nisha-store.shop/assets/orders-123.js'))).toBe(true);
        expect(isStaleChunkError(new Error('Importing a module script failed.'))).toBe(true);
        expect(isStaleChunkError(new Error('Unable to preload CSS for /assets/lazy-drop-modal.css'))).toBe(true);
        expect(isStaleChunkError(new Error('Vite preload error'))).toBe(true);
        expect(isStaleChunkError(new TypeError('Cannot read properties of null'))).toBe(false);
    });

    it('shows offline toast instead of reloading when chunk fails while offline', () => {
        Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
        const toastSpy = vi.fn();
        registerAction('showToast', toastSpy);

        const reloadSpy = vi.fn();
        const outcome = tryRecoverFromChunkError(new TypeError('Failed to fetch dynamically imported module'), {
            reloadFn: reloadSpy
        });

        expect(outcome).toBe('offline');
        expect(reloadSpy).not.toHaveBeenCalled();
        expect(toastSpy).toHaveBeenCalledWith(expect.any(String), 'error');
    });

    it('reloads with _sw_upd cache-buster once and enforces 30s anti-loop cooldown', () => {
        Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
        const toastSpy = vi.fn();
        registerAction('showToast', toastSpy);

        const reloadSpy = vi.fn();
        const t0 = 1_800_000_000_000;

        const first = tryRecoverFromChunkError(new Error('Failed to fetch dynamically imported module'), {
            reloadFn: reloadSpy,
            now: t0
        });
        expect(first).toBe('reloaded');
        expect(reloadSpy).toHaveBeenCalledTimes(1);
        expect(reloadSpy.mock.calls[0][0]).toContain(`_sw_upd=${t0}`);

        // Second attempt within 30s must NOT trigger an infinite reload loop
        const second = tryRecoverFromChunkError(new Error('Failed to fetch dynamically imported module'), {
            reloadFn: reloadSpy,
            now: t0 + 5_000
        });
        expect(second).toBe('cooldown');
        expect(reloadSpy).toHaveBeenCalledTimes(1);
        expect(toastSpy).toHaveBeenCalledWith(expect.any(String), 'warning');
    });

    it('apiClient fails fast with isOffline=true when navigator.onLine is false without calling fetch', async () => {
        Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
        const fetchSpy = vi.spyOn(globalThis, 'fetch');

        await expect(apiClient.get('/api/ping')).rejects.toMatchObject({
            isOffline: true,
            isNetworkError: true
        });
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('apiClient preserves X-Request-Id on success (non-enumerable _requestId) and HTTP error (requestId)', async () => {
        Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
            new Response(JSON.stringify({ success: true, ok: 1 }), {
                status: 200,
                headers: {
                    'Content-Type': 'application/json',
                    'X-Request-Id': 'ab12cd34ef56'
                }
            })
        );

        const data = await apiClient.get('/api/ping', { retries: 0 });
        expect(data.success).toBe(true);
        expect(data._requestId).toBe('ab12cd34ef56');
        expect(Object.keys(data)).not.toContain('_requestId');

        vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
            new Response(JSON.stringify({ error: 'Boom', requestId: 'ff00ee11dd22' }), {
                status: 500,
                headers: {
                    'Content-Type': 'application/json',
                    'X-Request-Id': 'ff00ee11dd22'
                }
            })
        );

        await expect(apiClient.get('/api/fail', { retries: 0, throwOnHttpError: true })).rejects.toMatchObject({
            status: 500,
            requestId: 'ff00ee11dd22'
        });
    });
});
