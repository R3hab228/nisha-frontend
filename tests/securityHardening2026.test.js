// @ts-check
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { cleanStorageLimits } from '../js/core/helpers-storage-idb.js';

const ROOT = path.resolve(import.meta.dirname, '..');

describe('Frontend Security & Reliability Hardening (Dec 2026)', () => {
    it('prevents infinite recursion in cleanStorageLimits under persistent QuotaExceededError', () => {
        const fakeHistory = Array.from({ length: 45 }, (_, i) => ({ id: `item-${i}` }));
        const prevWindow = globalThis.window;
        let setItemCalls = 0;
        const mockLocalStorage = {
            getItem: (/** @type {string} */ key) => (key === 'nisha_history' ? JSON.stringify(fakeHistory) : null),
            setItem: () => {
                setItemCalls += 1;
                if (setItemCalls > 20) throw new Error('Infinite recursion detected');
                // Simulate re-entrant patched Storage.prototype.setItem calling cleanStorageLimits() on QuotaExceededError
                cleanStorageLimits();
                throw new DOMException('Quota exceeded', 'QuotaExceededError');
            },
            removeItem: () => {},
            clear: () => {}
        };
        try {
            /** @type {any} */ (globalThis).window = { ...(prevWindow || {}), localStorage: mockLocalStorage };
            expect(() => cleanStorageLimits()).not.toThrow();
            expect(setItemCalls).toBeLessThanOrEqual(5);
        } finally {
            /** @type {any} */ (globalThis).window = prevWindow;
        }
    });

    it('enforces ALLOW_DATA_ATTR: false in product-modal and toast DOMPurify calls', () => {
        const productModalSrc = readFileSync(path.join(ROOT, 'js/product/product-modal.js'), 'utf8');
        const toastSrc = readFileSync(path.join(ROOT, 'js/core/helpers-toasts-modals.js'), 'utf8');

        expect(productModalSrc).toMatch(/domPurify\.sanitize\([^)]*ALLOW_DATA_ATTR:\s*false/);
        expect(toastSrc).toMatch(/DOMPurify\.sanitize\([\s\S]*?ALLOW_DATA_ATTR:\s*false/);
    });

    it('preserves HTTP 4xx status and blocks client timeout fallback to direct RPC in checkout-submit', () => {
        const src = readFileSync(path.join(ROOT, 'js/cart/checkout-submit.js'), 'utf8');
        expect(src).toContain('validationErr.status = serverOrderRes._status');
        expect(src).toContain('unavailErr.status = 409');
        expect(src).toContain('isClientTimeout');
    });

    it('forwards tags into search worker slimItems and terminates dead worker on error', () => {
        const src = readFileSync(path.join(ROOT, 'js/core/search-worker-client.js'), 'utf8');
        expect(src).toMatch(/tags:\s*it\.tags/);
        expect(src).toContain('worker.terminate()');
    });

    it('keeps public/sw.js and root sw.js strictly identical and validates push asset origins', () => {
        const publicSw = readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8');
        const rootSw = readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
        expect(publicSw).toBe(rootSw);
        expect(publicSw).toContain('isTrustedPushAssetUrl');
    });

    it('sends clientId identity in /api/bargains/seen and strips unused cdnjs from CSP', () => {
        const chatSrc = readFileSync(path.join(ROOT, 'js/chat/chat.js'), 'utf8');
        const vercelJson = readFileSync(path.join(ROOT, 'vercel.json'), 'utf8');
        const indexHtml = readFileSync(path.join(ROOT, 'index.html'), 'utf8');

        expect(chatSrc).toContain('seenClientId');
        expect(vercelJson).not.toContain('cdnjs.cloudflare.com');
        expect(indexHtml).not.toContain('cdnjs.cloudflare.com');
    });
});
