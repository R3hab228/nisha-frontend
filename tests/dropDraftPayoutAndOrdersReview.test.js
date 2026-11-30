// @ts-check
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
    calculateSellerPayout,
    clearProposalDraft,
    readProposalDraft,
    restoreProposalDraftIfEmpty,
    saveProposalDraftNow
} from '../js/drop/drop-draft-payout.js';
import {
    buildOrderTrackingBarHtml,
    clearTrackingCacheForTests,
    hydrateVisibleOrderTracking
} from '../js/orders/orders-tracking.js';

describe('Drop Payout Calculator, Draft Autosave & Orders Delivered Review Highlight', () => {
    /** @type {Map<string, string>} */
    let storageMap;
    const origLocalStorage = globalThis.localStorage;
    const origDocument = globalThis.document;
    const origApiClient = /** @type {any} */ (globalThis).apiClient;

    beforeEach(() => {
        storageMap = new Map();
        globalThis.localStorage = /** @type {any} */ ({
            getItem: (/** @type {string} */ k) => (storageMap.has(k) ? storageMap.get(k) : null),
            setItem: (/** @type {string} */ k, /** @type {string} */ v) => { storageMap.set(k, String(v)); },
            removeItem: (/** @type {string} */ k) => { storageMap.delete(k); },
            clear: () => { storageMap.clear(); }
        });
        clearProposalDraft();
        clearTrackingCacheForTests();
    });

    afterEach(() => {
        globalThis.localStorage = origLocalStorage;
        globalThis.document = origDocument;
        /** @type {any} */ (globalThis).apiClient = origApiClient;
        vi.restoreAllMocks();
    });

    it('calculates seller payout with 8% commission clamped between 30 and 400 UAH', () => {
        expect(calculateSellerPayout(2000)).toEqual({ valid: true, price: 2000, commission: 160, payout: 1840 });
        expect(calculateSellerPayout(200)).toEqual({ valid: true, price: 200, commission: 30, payout: 170 });
        expect(calculateSellerPayout(10000)).toEqual({ valid: true, price: 10000, commission: 400, payout: 9600 });
        expect(calculateSellerPayout(30)).toEqual({ valid: false, price: 0, commission: 0, payout: 0 });
        expect(calculateSellerPayout('')).toEqual({ valid: false, price: 0, commission: 0, payout: 0 });
    });

    it('saves, restores, expires, and clears Drop form drafts cleanly without leaking combined contacts', () => {
        /** @type {Record<string, any>} */
        const els = {
            propName: { value: 'Carhartt Detroit', dataset: {} },
            propBrand: { value: 'Carhartt', dataset: {} },
            propCategory: { value: 'Верхняя одежда', dataset: {} },
            propSize: { value: 'L', dataset: {} },
            propDesc: { value: 'Длина 70, грудь 58', dataset: {} },
            propCond: { value: '9', dataset: {} },
            propPrice: { value: '3000', dataset: {} },
            propMinBargainPrice: { value: '', dataset: {} },
            propContactWrapper: { style: { display: 'block' }, hidden: false },
            propContact: { value: '@valid_seller', dataset: {} },
            propDraftBanner: { hidden: true },
            propPayoutHint: { hidden: true, replaceChildren: vi.fn() }
        };

        globalThis.document = /** @type {any} */ ({
            getElementById: (/** @type {string} */ id) => els[id] || null,
            createElement: () => ({ className: '', textContent: '', append: vi.fn() })
        });

        saveProposalDraftNow();
        const saved = readProposalDraft();
        expect(saved?.name).toBe('Carhartt Detroit');
        expect(saved?.price).toBe('3000');
        expect(saved?.contact).toBe('@valid_seller');

        // Clear form fields and restore from draft
        ['propName', 'propBrand', 'propCategory', 'propSize', 'propDesc', 'propCond', 'propPrice', 'propContact'].forEach((id) => {
            els[id].value = '';
        });

        const syncCatSpy = vi.fn();
        const restored = restoreProposalDraftIfEmpty({ syncCategoryFn: syncCatSpy });
        expect(restored).toBe(true);
        expect(els.propName.value).toBe('Carhartt Detroit');
        expect(els.propPrice.value).toBe('3000');
        expect(els.propContact.value).toBe('@valid_seller');
        expect(els.propDraftBanner.hidden).toBe(false);
        expect(syncCatSpy).toHaveBeenCalledWith('Верхняя одежда');

        // Expired draft (>48h) is ignored and evicted
        storageMap.set('nisha_drop_draft_v1', JSON.stringify({
            name: 'Old item',
            savedAt: Date.now() - (49 * 60 * 60 * 1000)
        }));
        expect(readProposalDraft()).toBeNull();
        expect(storageMap.has('nisha_drop_draft_v1')).toBe(false);
    });

    it('renders ETA date badge in tracking bar and reveals highlighted review CTA when NP confirms delivered', async () => {
        const html = buildOrderTrackingBarHtml('20450912345678', 'Отправлен');
        expect(html).toContain('np-tracker');

        const attrs = new Map([
            ['data-order-review-slot', 'ord-777'],
            ['data-review-pending', '1'],
            ['data-item-name', 'Arc’teryx Beta AR'],
            ['data-item-img', 'https://cdn.nisha-store.shop/a.webp'],
            ['data-item-id', 'item-42']
        ]);
        const reviewSlot = {
            hidden: true,
            innerHTML: '',
            getAttribute: (/** @type {string} */ k) => attrs.get(k) ?? null,
            removeAttribute: (/** @type {string} */ k) => { attrs.delete(k); }
        };
        const orderCard = {
            querySelector: (/** @type {string} */ sel) => (sel.includes('data-order-review-slot') ? reviewSlot : null)
        };
        const subEl = { innerHTML: '', remove: vi.fn() };
        const trackerEl = {
            getAttribute: (/** @type {string} */ k) => (k === 'data-np-tracker-ttn' ? '20450912345678' : 'Отправлен'),
            setAttribute: vi.fn(),
            style: { setProperty: vi.fn() },
            closest: () => orderCard,
            querySelector: (/** @type {string} */ sel) => (sel === '.np-track-sub' ? subEl : null),
            appendChild: vi.fn()
        };

        globalThis.window = globalThis.window || /** @type {any} */ (globalThis);
        globalThis.document = /** @type {any} */ ({
            querySelectorAll: () => [trackerEl],
            createElement: () => ({ className: '', innerHTML: '' })
        });
        /** @type {any} */ (globalThis.window).apiClient = {
            post: vi.fn().mockResolvedValue({
                success: true,
                tracking: {
                    '20450912345678': {
                        number: '20450912345678',
                        stage: 'delivered',
                        status: 'Відправлення отримано',
                        recipientDateTime: '30.11.2026 10:15:00',
                        isFinal: true
                    }
                }
            })
        };

        await hydrateVisibleOrderTracking();

        expect(subEl.innerHTML).toContain('is-delivered');
        expect(subEl.innerHTML).toContain('30.11');
        expect(reviewSlot.hidden).toBe(false);
        expect(reviewSlot.innerHTML).toContain('order-review-cta');
        expect(reviewSlot.innerHTML).toContain('data-order-id="ord-777"');
        expect(attrs.has('data-review-pending')).toBe(false);
    });
});
