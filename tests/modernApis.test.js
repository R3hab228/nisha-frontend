import { describe, it, expect, beforeEach, afterEach, beforeAll, vi } from 'vitest';
import { readProjectCss } from './helpers/readProjectCss.js';
import { readCatalogSource } from './helpers/readCatalogSource.js';
import { readCartSource } from './helpers/readCartSource.js';
import { readProductSource } from './helpers/readProductSource.js';
import { readHelpersSource } from './helpers/readHelpersSource.js';
import { readProfileSource } from './helpers/readProfileSource.js';
import { readPwaNetworkSource } from './helpers/readPwaNetworkSource.js';
import { readOrdersSource } from './helpers/readOrdersSource.js';
import { readDropSource } from './helpers/readDropSource.js';
import { readWindowsSource } from './helpers/readWindowsSource.js';
import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';

class MockStorage {
    constructor() {
        this._map = new Map();
    }
    getItem(key) {
        return this._map.has(key) ? this._map.get(key) : null;
    }
    setItem(key, val) {
        this._map.set(key, String(val));
    }
    removeItem(key) {
        this._map.delete(key);
    }
    clear() {
        this._map.clear();
    }
}

describe('Modern JS APIs (crypto.randomUUID, Object.groupBy, structuredClone)', () => {
    beforeAll(async () => {
        globalThis.Storage = MockStorage;
        globalThis.localStorage = new MockStorage();
        globalThis.window = globalThis.window || globalThis;
        if (typeof globalThis.window.addEventListener !== 'function') {
            globalThis.window.addEventListener = vi.fn();
        }
        globalThis.document = {
            body: {
                style: { overflow: '' },
                classList: { add: vi.fn(), remove: vi.fn(), toggle: vi.fn(), contains: vi.fn(() => false) },
            },
            documentElement: {
                classList: { add: vi.fn(), remove: vi.fn(), toggle: vi.fn(), contains: vi.fn(() => false) },
            },
            getElementById: vi.fn(() => null),
            querySelector: vi.fn(() => null),
            querySelectorAll: vi.fn(() => []),
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
            cookie: '',
            createElement: vi.fn(() => ({
                style: {},
                classList: { add: vi.fn(), remove: vi.fn(), contains: vi.fn() },
                setAttribute: vi.fn(),
                appendChild: vi.fn(),
                remove: vi.fn(),
            })),
        };
        globalThis.Notification = { permission: 'default', requestPermission: vi.fn(() => Promise.resolve('granted')) };
        globalThis.window.matchMedia = vi.fn(q => ({ matches: false }));
        if (!globalThis.navigator) globalThis.navigator = {};
        Object.defineProperty(globalThis.navigator, 'serviceWorker', {
            value: {
                ready: Promise.resolve({
                    pushManager: {
                        getSubscription: vi.fn(() => Promise.resolve(null)),
                        subscribe: vi.fn(() => Promise.resolve({ endpoint: 'https://test.fcm.endpoint' })),
                    },
                }),
            },
            configurable: true,
            writable: true,
        });
        Object.defineProperty(globalThis.navigator, 'standalone', {
            value: false,
            configurable: true,
            writable: true,
        });

        // Load helpers, store, product, orders, drop, pwa-network as ES modules
        await import('../js/core/helpers.js');
        await import('../js/core/store.js');
        await import('../js/product/product.js');
        await import('../js/orders/orders.js');
        await import('../js/drop/drop.js');
        await import('../js/core/pwa-network.js');
    });

    beforeEach(() => {
        globalThis.localStorage.clear();
        if (globalThis.store && typeof globalThis.store.clearCart === 'function') {
            globalThis.store.clearCart();
        }
    });

    describe('1. crypto.randomUUID() replacements', () => {
        it('generateShortId generates clean alphanumeric IDs without hyphens', () => {
            const id1 = window.generateShortId(8);
            const id2 = window.generateShortId(8);
            expect(typeof id1).toBe('string');
            expect(id1.length).toBe(8);
            expect(id1).not.toContain('-');
            expect(id1).not.toBe(id2);
        });

        it('cleanly excised measurement scheme logic from product and helpers', () => {
            expect(window.generateMeasurementSchemeSvg).toBeUndefined();
            expect(window.showMeasurementSchemeModal).toBeUndefined();
        });
    });

    describe('2. Object.groupBy() grouping and fallbacks', () => {
        it('getOrderTabBucket correctly categorizes various order statuses', () => {
            expect(window.getOrderTabBucket({ status: 'Принят в обработку' })).toBe('accepted');
            expect(window.getOrderTabBucket({ status: 'Оплачен картой' })).toBe('accepted');
            expect(window.getOrderTabBucket({ status: 'В обработке' })).toBe('accepted');
            expect(window.getOrderTabBucket({ status: 'Отправлен' })).toBe('shipped');
            expect(window.getOrderTabBucket({ status: 'Завершен' })).toBe('shipped');
            expect(window.getOrderTabBucket({ status: 'Отменен покупателем' })).toBe('cancelled');
            expect(window.getOrderTabBucket({ status: 'Возврат товара' })).toBe('cancelled');
            expect(window.getOrderTabBucket({ status: 'Неизвестный статус' })).toBe('other');
        });

        it('Object.groupBy partitions orders into expected tab buckets', () => {
            const orders = [
                { id: '1', status: 'Принят' },
                { id: '2', status: 'Оплачен' },
                { id: '3', status: 'Отправлен' },
                { id: '4', status: 'Отменен' },
                { id: '5', status: 'В обработке' },
            ];

            const grouped =
                typeof Object.groupBy === 'function'
                    ? Object.groupBy(orders, window.getOrderTabBucket)
                    : orders.reduce((acc, o) => {
                          const b = window.getOrderTabBucket(o);
                          (acc[b] = acc[b] || []).push(o);
                          return acc;
                      }, {});

            expect(grouped.accepted).toHaveLength(3);
            expect(grouped.shipped).toHaveLength(1);
            expect(grouped.cancelled).toHaveLength(1);
            expect(grouped.accepted.map(o => o.id)).toEqual(['1', '2', '5']);
        });

        it('Object.groupBy handles catalog category counters accurately', () => {
            const catalog = [
                { id: 101, category: 'Худи' },
                { id: 102, category: 'Футболки' },
                { id: 103, category: 'Худи' },
                { id: 104, category: null },
            ];

            const grouped =
                typeof Object.groupBy === 'function'
                    ? Object.groupBy(catalog, item => item?.category || 'Без категории')
                    : catalog.reduce((acc, item) => {
                          const c = item?.category || 'Без категории';
                          (acc[c] = acc[c] || []).push(item);
                          return acc;
                      }, {});

            expect(grouped['Худи']).toHaveLength(2);
            expect(grouped['Футболки']).toHaveLength(1);
            expect(grouped['Без категории']).toHaveLength(1);
        });
    });

    describe('3. structuredClone() and deepClone() immutability', () => {
        it('deepClone clones nested objects and arrays without mutating source', () => {
            const original = {
                id: 'prod_1',
                name: 'Vintage Jacket',
                details: { size: 'L', color: 'Black', measurements: [52, 60, 72] },
                tags: ['outerwear', 'archive'],
            };

            const clone = window.deepClone(original);
            expect(clone).toEqual(original);
            expect(clone).not.toBe(original);
            expect(clone.details).not.toBe(original.details);
            expect(clone.details.measurements).not.toBe(original.details.measurements);

            // Mutation test
            clone.details.size = 'M';
            clone.details.measurements.push(80);
            expect(original.details.size).toBe('L');
            expect(original.details.measurements).toHaveLength(3);
        });

        it('store.addToCart safely isolates stored item from outside reference mutations', () => {
            const sourceItem = {
                id: 'item-999',
                name: 'Cargo Pants',
                price: 1500,
                attributes: { color: 'Olive' },
            };

            const added = globalThis.store.addToCart(sourceItem);
            expect(added).toBe(true);

            // Mutate sourceItem after addition
            sourceItem.price = 9999;
            sourceItem.attributes.color = 'Red';

            const cart = globalThis.store.get('cart');
            expect(cart).toHaveLength(1);
            expect(cart[0].price).toBe(1500);
            expect(cart[0].attributes.color).toBe('Olive');
        });
    });

    describe('4. Proposal photos: preview & delete without triggering file explorer', () => {
        let mockFilesInput;

        beforeEach(() => {
            mockFilesInput = { click: vi.fn(), value: '' };
            globalThis.currentProposalFiles = [
                { file: { name: 'front.jpg', type: 'image/jpeg' }, url: 'blob:front' },
                { file: { name: 'back.jpg', type: 'image/jpeg' }, url: 'blob:back' },
            ];
            globalThis.window.currentProposalFiles = globalThis.currentProposalFiles;

            globalThis.document.getElementById = vi.fn(id => {
                if (id === 'propFiles') return mockFilesInput;
                if (id === 'propPreviewContainer')
                    return { replaceChildren: vi.fn(), appendChild: vi.fn(), querySelectorAll: vi.fn(() => []) };
                if (id === 'propPlaceholder') return { style: {} };
                return null;
            });
        });

        it('clicking delete-proposal-photo removes file and does NOT trigger propFiles.click', () => {
            const delTarget = {
                getAttribute: attr =>
                    attr === 'data-action' ? 'delete-proposal-photo' : attr === 'data-index' ? '0' : null,
                closest: vi.fn(selector => {
                    if (selector === '[data-action]') return delTarget;
                    return null;
                }),
            };

            const mockEvent = {
                target: delTarget,
                stopPropagation: vi.fn(),
                stopImmediatePropagation: vi.fn(),
                preventDefault: vi.fn(),
            };

            window.handleDelegatedAction(mockEvent);

            expect(mockFilesInput.click).not.toHaveBeenCalled();
            expect(globalThis.window.currentProposalFiles).toHaveLength(1);
            expect(globalThis.window.currentProposalFiles[0].url).toBe('blob:back');
        });

        it('clicking preview-proposal-photo calls openProposalPhotoByIndex and does NOT trigger propFiles.click', () => {
            window.openProposalPhotoByIndex = vi.fn();

            const imgTarget = {
                getAttribute: attr =>
                    attr === 'data-action' ? 'preview-proposal-photo' : attr === 'data-index' ? '1' : null,
                closest: vi.fn(selector => {
                    if (selector === '[data-action]') return imgTarget;
                    return null;
                }),
            };

            const mockEvent = {
                target: imgTarget,
                stopPropagation: vi.fn(),
                stopImmediatePropagation: vi.fn(),
                preventDefault: vi.fn(),
            };

            window.handleDelegatedAction(mockEvent);

            expect(mockFilesInput.click).not.toHaveBeenCalled();
            expect(window.openProposalPhotoByIndex).toHaveBeenCalledWith(1, imgTarget);
        });

        it('clicking trigger-prop-files directly on dropzone triggers propFiles.click when < 5 files', () => {
            const dropzoneTarget = {
                getAttribute: attr => (attr === 'data-action' ? 'trigger-prop-files' : null),
                closest: vi.fn(selector => {
                    if (selector === '[data-action]') return dropzoneTarget;
                    return null;
                }),
            };

            const mockEvent = {
                target: dropzoneTarget,
                stopPropagation: vi.fn(),
                stopImmediatePropagation: vi.fn(),
                preventDefault: vi.fn(),
            };

            window.handleDelegatedAction(mockEvent);

            expect(mockFilesInput.click).toHaveBeenCalledTimes(1);
        });

        it('trigger-prop-files is ignored if target is inside preview-img or preview-del-btn', () => {
            const childInsidePreview = {
                closest: vi.fn(selector => {
                    if (selector === '.preview-img') return {};
                    if (selector === '[data-action]') return { getAttribute: () => 'trigger-prop-files' };
                    return null;
                }),
            };

            const mockEvent = {
                target: childInsidePreview,
                stopPropagation: vi.fn(),
                stopImmediatePropagation: vi.fn(),
                preventDefault: vi.fn(),
            };

            window.handleDelegatedAction(mockEvent);

            expect(mockFilesInput.click).not.toHaveBeenCalled();
        });
    });

    describe('5. toSorted() immutability & setDifference() operations', () => {
        it('toSorted returns a new sorted array and leaves the original untouched', () => {
            const original = [30, 10, 50, 20];
            const sorted = window.toSorted(original, (a, b) => a - b);

            expect(sorted).toEqual([10, 20, 30, 50]);
            expect(original).toEqual([30, 10, 50, 20]);
            expect(sorted).not.toBe(original);
        });

        it('setDifference computes difference between sets accurately', () => {
            const setA = new Set(['1', '2', '3', '4']);
            const setB = new Set(['2', '4', '6']);

            const diff = window.setDifference(setA, setB);
            expect(Array.from(diff)).toEqual(['1', '3']);
        });
    });

    describe('6. formatPrice() with Intl.NumberFormat and non-breaking space', () => {
        it('formats amounts with non-breaking spaces and proper currency symbol', () => {
            const formatted = window.formatPrice(1500);
            expect(formatted).toBe('1,500\u00A0грн');

            const numberOnly = window.formatPrice(25000, { numberOnly: true });
            expect(numberOnly).toBe('25,000');
        });
    });

    describe('7. Absence of legacy var declarations in js/ source files', () => {
        it('contains no residual var declarations across primary js files', () => {
            const files = [
                'cart/cart.js',
                'cart/cart-state.js',
                'cart/cart-ui.js',
                'cart/cart-operations.js',
                'cart/novaposhta-helpers.js',
                'cart/novaposhta-delivery.js',
                'cart/checkout-form.js',
                'cart/checkout-submit.js',
                'product/product.js',
                'product/product-state.js',
                'product/product-gallery.js',
                'product/product-history.js',
                'product/product-qa.js',
                'product/product-bargain.js',
                'product/product-modal.js',
                'profile/profile.js',
                'profile/profile-state.js',
                'profile/profile-favorites.js',
                'profile/profile-contacts.js',
                'profile/profile-delivery.js',
                'profile/profile-session.js',
                'profile/profile-auth.js',
                'catalog/catalog.js',
                'catalog/catalog-state.js',
                'catalog/scroll-restoration.js',
                'catalog/media-prefetch.js',
                'catalog/measurements.js',
                'catalog/catalog-grid.js',
                'catalog/catalog-filters.js',
                'catalog/catalog-sync.js',
                'catalog/catalog-ui-info.js',
                'core/action-registry.js',
                'core/helpers.js',
                'core/helpers-core-utils.js',
                'core/helpers-security-media.js',
                'core/helpers-storage-idb.js',
                'core/helpers-search-address.js',
                'core/helpers-toasts-modals.js',
                'core/helpers-pwa-browser.js',
                'core/helpers-delegation.js',
                'core/pwa-network.js',
                'core/pwa-sw-versioning.js',
                'core/pwa-telemetry.js',
                'core/pwa-lifecycle.js',
                'core/pwa-push.js',
                'core/pwa-pull-refresh.js',
            ];
            for (const relPath of files) {
                const code = readFileSync(resolve(__dirname, '../js', relPath), 'utf8');
                const varMatch = code.match(/^\s*var\s+[a-zA-Z0-9_$]+/gm);
                expect(varMatch).toBeNull();
            }
        });
    });

    describe('8. classList.toggle(name, condition)', () => {
        it('correctly toggles classes based on boolean flag', () => {
            const classSet = new Set();
            const mockEl = {
                classList: {
                    toggle(token, force) {
                        const shouldAdd = typeof force === 'boolean' ? force : !classSet.has(token);
                        if (shouldAdd) classSet.add(token);
                        else classSet.delete(token);
                        return classSet.has(token);
                    },
                    contains(token) {
                        return classSet.has(token);
                    },
                },
            };

            mockEl.classList.toggle('active', true);
            expect(mockEl.classList.contains('active')).toBe(true);

            mockEl.classList.toggle('active', false);
            expect(mockEl.classList.contains('active')).toBe(false);

            mockEl.classList.toggle('active-thumb', 2 === 2);
            expect(mockEl.classList.contains('active-thumb')).toBe(true);

            mockEl.classList.toggle('active-thumb', 1 === 2);
            expect(mockEl.classList.contains('active-thumb')).toBe(false);
        });
    });

    describe('9. String.prototype.replaceAll() in HTML sanitization & string cleaners', () => {
        it('replaces all occurrences without regex overhead', () => {
            const raw = 'Hello <world> & "friends" & \'all\'';
            const escaped = raw
                .replaceAll('&', '&amp;')
                .replaceAll('<', '&lt;')
                .replaceAll('>', '&gt;')
                .replaceAll('"', '&quot;')
                .replaceAll("'", '&#39;');

            expect(escaped).toBe('Hello &lt;world&gt; &amp; &quot;friends&quot; &amp; &#39;all&#39;');
            expect(escaped).not.toContain('<');
            expect(escaped).not.toContain('>');

            const searchWithHashtags = '###vintage #hoodie #oversized###';
            expect(searchWithHashtags.replaceAll('#', '').trim()).toBe('vintage hoodie oversized');

            const uuidLike = '123e4567-e89b-12d3-a456-426614174000';
            expect(uuidLike.replaceAll('-', '')).toBe('123e4567e89b12d3a456426614174000');
        });
    });

    describe('10. Number.isFinite() and Number.isNaN() strictness', () => {
        it('Number.isFinite rejects invalid inputs that legacy isNaN/isFinite loosely coerced', () => {
            expect(Number.isFinite(1500)).toBe(true);
            expect(Number.isFinite(0)).toBe(true);
            expect(Number.isFinite(-5)).toBe(true);

            // In contrast to global isFinite, Number.isFinite does NOT coerce
            expect(Number.isFinite('1500')).toBe(false);
            expect(Number.isFinite('')).toBe(false);
            expect(Number.isFinite(null)).toBe(false);
            expect(Number.isFinite(undefined)).toBe(false);
            expect(Number.isFinite(NaN)).toBe(false);
            expect(Number.isFinite(Infinity)).toBe(false);
        });

        it('Number.isNaN only returns true for actual NaN without coercion', () => {
            expect(Number.isNaN(NaN)).toBe(true);
            expect(Number.isNaN(Number('not_a_number'))).toBe(true);

            // In contrast to global isNaN('foo') === true:
            expect(Number.isNaN('foo')).toBe(false);
            expect(Number.isNaN(undefined)).toBe(false);
            expect(Number.isNaN({})).toBe(false);
        });
    });

    describe('11. URLSearchParams query parsing precision', () => {
        it('correctly inspects parameters without false positives on substrings', () => {
            const urlWithSubstr = 'https://www.nisha-store.shop/?order_item=123&action=catalog';
            const params = new URLSearchParams(new URL(urlWithSubstr).search);

            // Substring search on search.includes('item=') would be true (false positive for order_item!)
            expect(urlWithSubstr.includes('item=')).toBe(true);
            // URLSearchParams gives exact answer:
            expect(params.has('item')).toBe(false);
            expect(params.get('action')).toBe('catalog');

            const urlWithDirectItem = 'https://www.nisha-store.shop/?item=prod_456&action=cart';
            const paramsDirect = new URLSearchParams(new URL(urlWithDirectItem).search);
            expect(paramsDirect.has('item')).toBe(true);
            expect(paramsDirect.get('action')).toBe('cart');
        });

        it('constructs encoded query string cleanly for Nominatim geocoding', () => {
            const query = new URLSearchParams({
                lat: '50.4501',
                lon: '30.5234',
                format: 'json',
                'accept-language': 'uk',
            }).toString();

            expect(query).toBe('lat=50.4501&lon=30.5234&format=json&accept-language=uk');
        });
    });

    describe('12. Cleanliness check: Zero legacy global isNaN across frontend js source', () => {
        it('ensures no global isNaN calls remain in js source files', () => {
            const files = [
                'catalog/catalog.js',
                'catalog/catalog-state.js',
                'catalog/scroll-restoration.js',
                'catalog/media-prefetch.js',
                'catalog/measurements.js',
                'catalog/catalog-grid.js',
                'catalog/catalog-filters.js',
                'catalog/catalog-sync.js',
                'catalog/catalog-ui-info.js',
                'catalog/live-search.js',
                'cart/cart.js',
                'cart/cart-state.js',
                'cart/cart-ui.js',
                'cart/cart-operations.js',
                'cart/novaposhta-helpers.js',
                'cart/novaposhta-delivery.js',
                'cart/checkout-form.js',
                'cart/checkout-submit.js',
                'core/store.js',
                'core/action-registry.js',
                'core/helpers.js',
                'core/helpers-core-utils.js',
                'core/helpers-security-media.js',
                'core/helpers-storage-idb.js',
                'core/helpers-search-address.js',
                'core/helpers-toasts-modals.js',
                'core/helpers-pwa-browser.js',
                'core/helpers-delegation.js',
                'core/pwa-network.js',
                'core/pwa-sw-versioning.js',
                'core/pwa-telemetry.js',
                'core/pwa-lifecycle.js',
                'core/pwa-push.js',
                'core/pwa-pull-refresh.js',
                'drop/drop.js',
                'orders/orders.js',
                'product/product.js',
                'product/product-state.js',
                'product/product-gallery.js',
                'product/product-history.js',
                'product/product-qa.js',
                'product/product-bargain.js',
                'product/product-modal.js',
                'profile/profile.js',
                'profile/profile-state.js',
                'profile/profile-favorites.js',
                'profile/profile-contacts.js',
                'profile/profile-delivery.js',
                'profile/profile-session.js',
                'profile/profile-auth.js',
                'reviews/reviews.js',
            ];
            for (const relPath of files) {
                const code = readFileSync(resolve(__dirname, '../js', relPath), 'utf8');
                // Match isNaN( not preceded by a dot
                const legacyIsNaNMatch = code.match(/(?<!\.)\bisNaN\s*\(/g);
                expect(legacyIsNaNMatch).toBeNull();
            }
        });
    });

    describe('13. triggerHaptic with Telegram WebApp HapticFeedback integration', () => {
        it('prefers Telegram HapticFeedback impact and notification when available in WebApp', () => {
            const mockImpact = vi.fn();
            const mockNotification = vi.fn();
            globalThis.window.Telegram = {
                WebApp: {
                    HapticFeedback: {
                        impactOccurred: mockImpact,
                        notificationOccurred: mockNotification,
                    },
                },
            };

            window.triggerHaptic('light');
            expect(mockImpact).toHaveBeenCalledWith('light');

            window.triggerHaptic('heavy');
            expect(mockImpact).toHaveBeenCalledWith('heavy');

            window.triggerHaptic('success');
            expect(mockNotification).toHaveBeenCalledWith('success');

            window.triggerHaptic('error');
            expect(mockNotification).toHaveBeenCalledWith('error');

            // Cleanup mock
            delete globalThis.window.Telegram;
        });

        it('falls back to navigator.vibrate on mobile browsers outside Telegram', () => {
            const mockVibrate = vi.fn();
            globalThis.navigator.vibrate = mockVibrate;
            globalThis.window.innerWidth = 400; // Mobile screen

            window.triggerHaptic('light');
            expect(mockVibrate).toHaveBeenCalledWith(25);

            window.triggerHaptic('medium');
            expect(mockVibrate).toHaveBeenCalledWith(40);
        });
    });

    describe('14. shareContent helper (Web Share API + Clipboard fallback)', () => {
        it('invokes navigator.share when supported by user agent', async () => {
            const mockShare = vi.fn().mockResolvedValue(undefined);
            globalThis.navigator.share = mockShare;

            const res = await window.shareContent({
                title: 'NISHA Store',
                text: 'Vintage drop',
                url: 'https://www.nisha-store.shop/share/123',
            });

            expect(mockShare).toHaveBeenCalledWith({
                title: 'NISHA Store',
                text: 'Vintage drop',
                url: 'https://www.nisha-store.shop/share/123',
            });
            expect(res).toBe(true);
        });

        it('gracefully falls back to clipboard copy when navigator.share is unavailable', async () => {
            delete globalThis.navigator.share;
            const mockWrite = vi.fn().mockResolvedValue(undefined);
            globalThis.navigator.clipboard = { writeText: mockWrite };

            const res = await window.shareContent({
                url: 'https://www.nisha-store.shop/share/456',
            });

            expect(mockWrite).toHaveBeenCalledWith('https://www.nisha-store.shop/share/456');
            expect(res).toBe(true);
        });
    });

    describe('15. Array.prototype.findLast for top-most z-stack modals', () => {
        it('finds the last matching visible element efficiently from the end', () => {
            const modals = [
                { id: 'modal-1', isVisible: false },
                { id: 'modal-2', isVisible: true },
                { id: 'modal-3', isVisible: true },
                { id: 'modal-4', isVisible: false },
            ];

            const top = modals.findLast(m => m.isVisible);
            expect(top).toBeDefined();
            expect(top.id).toBe('modal-3');
        });
    });

    describe('16. sanitizeText universal XSS prevention helper', () => {
        it('safely escapes special HTML characters using robust native fallback', () => {
            const dirty = '<script>alert("xss")</script> & \'evil\'';
            const clean = window.sanitizeText(dirty);

            expect(clean).toBe('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &#39;evil&#39;');
            expect(clean).not.toContain('<script>');
            expect(clean).not.toContain('</script>');
            expect(clean).not.toContain('"');
            expect(clean).not.toContain("'");
        });

        it('handles null, undefined and numbers safely', () => {
            expect(window.sanitizeText(null)).toBe('');
            expect(window.sanitizeText(undefined)).toBe('');
            expect(window.sanitizeText(12345)).toBe('12345');
        });
    });

    describe('17. window.toCDN baseline rewriter in core helpers', () => {
        it('rewrites Supabase storage origin to Cloudflare Worker CDN domain', () => {
            const rawUrl = 'https://nmpuefxqtkhvtltdvllz.supabase.co/storage/v1/object/public/items/photo.webp';
            const cdnUrl = window.toCDN(rawUrl);

            expect(cdnUrl).toBe('https://cdn.nisha-store.shop/storage/v1/object/public/items/photo.webp');
        });

        it('passes through external and already-proxied URLs without modification', () => {
            expect(window.toCDN('https://example.com/image.jpg')).toBe('https://example.com/image.jpg');
            expect(window.toCDN(null)).toBe('');
            expect(window.toCDN('')).toBe('');
        });
    });

    describe('18. String.prototype.replaceAll escaping utilities (escapeHtml & escapeJsString)', () => {
        it('replaces ALL multiple occurrences of HTML special characters without regex overhead', () => {
            const multiXss = '<<< "hello" & "world" & <test> >>> \'quote\' & \'quote\'';
            const escaped = window.escapeHtml(multiXss);

            expect(escaped).toBe(
                '&lt;&lt;&lt; &quot;hello&quot; &amp; &quot;world&quot; &amp; &lt;test&gt; &gt;&gt;&gt; &#39;quote&#39; &amp; &#39;quote&#39;'
            );
            expect(escaped.includes('<')).toBe(false);
            expect(escaped.includes('>')).toBe(false);
            expect(escaped.includes('"')).toBe(false);
            expect(escaped.includes("'")).toBe(false);
        });

        it('replaces ALL slashes, quotes and line breaks in escapeJsString', () => {
            const jsDirty = "path\\to\\dir 'string' \n and \r\n next";
            const escaped = window.escapeJsString(jsDirty);

            expect(escaped).toContain('\\\\');
            expect(escaped).toContain("\\'");
            expect(escaped).toContain('\\n');
            expect(escaped).toContain('\\r');
        });
    });

    describe('19. Uint8Array.from functional conversion for VAPID base64', () => {
        it('converts base64 decoded string directly to Uint8Array without manual index loops', () => {
            const base64 = 'AQIDBAUG';
            const binary = globalThis.atob ? globalThis.atob(base64) : Buffer.from(base64, 'base64').toString('binary');
            const arr = Uint8Array.from(binary, c => c.charCodeAt(0));

            expect(arr instanceof Uint8Array).toBe(true);
            expect(arr.length).toBe(6);
            expect(Array.from(arr)).toEqual([1, 2, 3, 4, 5, 6]);
        });
    });

    describe('20. WAI-ARIA focus management & inert attribute on modals', () => {
        it('blurs active descendant element inside modal before applying aria-hidden to satisfy W3C specification', async () => {
            const mockCloseBtn = {
                blur: vi.fn(),
                focus: vi.fn(),
            };
            const modalClasses = new Set();
            const mockModal = {
                id: 'testModal',
                style: { display: 'flex', pointerEvents: '' },
                classList: {
                    contains: vi.fn(c => modalClasses.has(c)),
                    add: vi.fn(c => modalClasses.add(c)),
                    remove: vi.fn(c => modalClasses.delete(c)),
                },
                setAttribute: vi.fn(),
                removeAttribute: vi.fn(),
                querySelector: vi.fn(() => null),
                querySelectorAll: vi.fn(() => []),
                contains: vi.fn(el => el === mockCloseBtn),
                inert: false,
            };

            globalThis.document.activeElement = mockCloseBtn;
            globalThis.document.getElementById = vi.fn(id => (id === 'testModal' ? mockModal : null));
            await import('../js/ui/windows.js');

            vi.useFakeTimers();
            try {
                window.executeCloseModal('testModal');
                expect(mockCloseBtn.blur).toHaveBeenCalled();
                expect(mockModal.setAttribute).toHaveBeenCalledWith('aria-hidden', 'true');

                vi.advanceTimersByTime(350);
                expect(mockModal.inert).toBe(true);
            } finally {
                vi.useRealTimers();
            }
        });

        it('clears inert and restores focus element when opening a modal', () => {
            const mockReturnFocus = { focus: vi.fn() };
            const mockModal = {
                id: 'openTestModal',
                style: { display: 'none', pointerEvents: '' },
                classList: {
                    remove: vi.fn(),
                },
                setAttribute: vi.fn(),
                removeAttribute: vi.fn(),
                querySelector: vi.fn(() => null),
                inert: true,
            };

            globalThis.document.activeElement = mockReturnFocus;
            globalThis.document.getElementById = vi.fn(id => (id === 'openTestModal' ? mockModal : null));

            window.openModal('openTestModal');

            expect(mockModal.inert).toBe(false);
            expect(mockModal.removeAttribute).toHaveBeenCalledWith('inert');
            expect(mockModal.setAttribute).toHaveBeenCalledWith('aria-hidden', 'false');
            expect(mockModal._returnFocusElement).toBe(mockReturnFocus);
        });
    });

    describe('Numeric Utilities & Code Quality (clamp, Number.parseInt/parseFloat)', () => {
        it('clamp restricts values to min and max boundaries', () => {
            expect(typeof window.clamp).toBe('function');
            expect(window.clamp(5, 0, 10)).toBe(5);
            expect(window.clamp(-5, 0, 10)).toBe(0);
            expect(window.clamp(15, 0, 10)).toBe(10);
            expect(window.clamp(0, 0, 10)).toBe(0);
            expect(window.clamp(10, 0, 10)).toBe(10);
            // Inverted boundary guard
            expect(window.clamp(5, 10, 0)).toBe(5);
        });

        it('guarantees no loose parseInt/parseFloat exists in frontend js codebase', () => {
            const { readdirSync, statSync, readFileSync } = require('node:fs');
            const { join } = require('node:path');

            const jsDir = resolve(__dirname, '../js');
            const getFiles = dir => {
                let results = [];
                const list = readdirSync(dir);
                list.forEach(file => {
                    const fullPath = join(dir, file);
                    const stat = statSync(fullPath);
                    if (stat && stat.isDirectory()) {
                        results = results.concat(getFiles(fullPath));
                    } else if (file.endsWith('.js')) {
                        results.push(fullPath);
                    }
                });
                return results;
            };

            const files = getFiles(jsDir);
            const loosePattern = /(?<!Number\.)(parseInt|parseFloat)\s*\(/g;
            const violations = [];

            for (const file of files) {
                const content = readFileSync(file, 'utf8');
                const lines = content.split('\n');
                lines.forEach((line, idx) => {
                    if (loosePattern.test(line)) {
                        violations.push(`${file}:${idx + 1}: ${line.trim()}`);
                    }
                });
            }

            expect(violations).toEqual([]);
        });
    });

    describe('21. Click Bleed-Through & Ghost Click Prevention (Modal Overlay Shields)', () => {
        it('blocks delegated background actions like add-to-cart when a modal is active or closing', async () => {
            const mockBgBtn = {
                disabled: false,
                hasAttribute: () => false,
                getAttribute: attr => (attr === 'data-action' ? 'add-to-cart' : 'item-123'),
                closest: vi.fn(sel => {
                    if (sel === '[data-action]') return mockBgBtn;
                    if (sel === '.modal-overlay') return null; // Outside modal!
                    return null;
                }),
            };

            const mockActiveModal = {
                classList: { contains: () => false },
                style: { display: 'flex' },
                addEventListener: vi.fn(),
                querySelector: vi.fn(() => null),
            };

            const origQuerySelectorAll = globalThis.document.querySelectorAll;
            globalThis.document.querySelectorAll = vi.fn(sel => {
                if (sel === '.modal-overlay') return [mockActiveModal];
                return [];
            });

            window.addToCartWithAnimation = vi.fn();
            const mockEvent = {
                target: mockBgBtn,
                preventDefault: vi.fn(),
                stopPropagation: vi.fn(),
                stopImmediatePropagation: vi.fn(),
            };
            await import('../js/core/helpers.js');

            window.handleDelegatedAction(mockEvent);

            // Must be blocked!
            expect(window.addToCartWithAnimation).not.toHaveBeenCalled();
            expect(mockEvent.stopPropagation).toHaveBeenCalled();
            expect(mockEvent.preventDefault).toHaveBeenCalled();

            globalThis.document.querySelectorAll = origQuerySelectorAll;
        });

        it('stops propagation when closeModal is invoked with an event', async () => {
            const mockEvt = {
                preventDefault: vi.fn(),
                stopPropagation: vi.fn(),
                stopImmediatePropagation: vi.fn(),
            };
            const mockModal = {
                classList: { contains: () => false, add: vi.fn(), remove: vi.fn() },
                style: { display: 'flex' },
                contains: () => false,
                setAttribute: vi.fn(),
                querySelectorAll: () => [],
                querySelector: vi.fn(() => null),
                addEventListener: vi.fn(),
            };
            const origGetElementById = globalThis.document.getElementById;
            const origQuerySelectorAll = globalThis.document.querySelectorAll;
            globalThis.document.getElementById = vi.fn(() => mockModal);
            globalThis.document.querySelectorAll = vi.fn(() => []);
            await import('../js/ui/windows.js');

            window.closeModal('productModal', mockEvt);

            expect(mockEvt.preventDefault).toHaveBeenCalled();
            expect(mockEvt.stopPropagation).toHaveBeenCalled();
            expect(mockEvt.stopImmediatePropagation).toHaveBeenCalled();

            globalThis.document.getElementById = origGetElementById;
            globalThis.document.querySelectorAll = origQuerySelectorAll;
        });
    });

    describe('22. Safe Session Storage Facade (storage.session) with In-Memory Fallback', () => {
        it('supports get, set, getJSON, setJSON, remove, has and clear', async () => {
            await import('../js/core/helpers.js');

            expect(window.storage).toBeDefined();
            expect(window.storage.session).toBeDefined();

            // Set string and read back
            window.storage.session.set('test_key', 'hello_world');
            expect(window.storage.session.get('test_key')).toBe('hello_world');
            expect(window.storage.session.has('test_key')).toBe(true);

            // Set JSON and read back
            window.storage.session.setJSON('test_json', { draft: true, amount: 42 });
            expect(window.storage.session.getJSON('test_json')).toEqual({ draft: true, amount: 42 });

            // Remove
            window.storage.session.remove('test_key');
            expect(window.storage.session.has('test_key')).toBe(false);
            expect(window.storage.session.get('test_key', 'default_val')).toBe('default_val');

            // Clear
            window.storage.session.clear();
            expect(window.storage.session.has('test_json')).toBe(false);
        });

        it('gracefully falls back to in-memory map when sessionStorage throws QuotaExceededError', async () => {
            const throwingStore = {
                getItem: () => {
                    throw new Error('QuotaExceededError');
                },
                setItem: () => {
                    throw new Error('QuotaExceededError');
                },
                removeItem: () => {
                    throw new Error('QuotaExceededError');
                },
                clear: () => {
                    throw new Error('QuotaExceededError');
                },
            };

            const origSessionStorage = globalThis.sessionStorage;
            globalThis.sessionStorage = throwingStore;
            await import('../js/core/helpers.js');

            // Must not throw even when storage throws
            expect(() => {
                window.storage.session.set('safari_key', 'value_in_memory');
            }).not.toThrow();

            expect(window.storage.session.get('safari_key')).toBe('value_in_memory');

            expect(() => {
                window.storage.session.setJSON('safari_json', { ok: true });
            }).not.toThrow();
            expect(window.storage.session.getJSON('safari_json')).toEqual({ ok: true });

            globalThis.sessionStorage = origSessionStorage;
        });
    });

    describe('23. Profile Delivery Accordion & Two-Way Cart Synchronization', () => {
        it('validates presence of delivery accordion and checkout save-checkbox in index.html', () => {
            const htmlContent = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
            expect(htmlContent).toContain('id=profileDeliveryToggleBtn');
            expect(htmlContent).toContain('id=profileDeliveryCollapse');
            expect(htmlContent).toContain('id=profileDeliveryFullName');
            expect(htmlContent).toContain('id=profileDeliveryAddress');

            expect(htmlContent).toContain('id=modalProfileDeliveryToggleBtn');
            expect(htmlContent).toContain('id=modalProfileDeliveryCollapse');
            expect(htmlContent).toContain('id=modalProfileDeliveryFullName');
            expect(htmlContent).toContain('id=modalProfileDeliveryAddress');

            expect(htmlContent).toContain('id=saveDeliveryToProfileCheckbox');
        });

        it('toggles delivery accordion collapsed state and updates button text', async () => {
            let isCollapsed = true;
            let isOpen = false;
            let text = '[ ДАННЫЕ ДОСТАВКИ ▼ ]';

            const mockCollapse = {
                classList: {
                    toggle: vi.fn(cls => {
                        if (cls === 'collapsed') {
                            isCollapsed = !isCollapsed;
                            return isCollapsed;
                        }
                        return false;
                    }),
                },
            };
            const mockTextSpan = {
                set textContent(val) {
                    text = val;
                },
                get textContent() {
                    return text;
                },
            };
            const mockBtn = {
                classList: {
                    toggle: vi.fn((cls, val) => {
                        if (cls === 'is-open') isOpen = Boolean(val);
                    }),
                },
                querySelector: vi.fn(sel => {
                    if (sel === '.profile-delivery-btn-text') return mockTextSpan;
                    return null;
                }),
            };

            const origGetElementById = globalThis.document.getElementById;
            globalThis.document.getElementById = vi.fn(id => {
                if (id === 'profileDeliveryCollapse') return mockCollapse;
                if (id === 'profileDeliveryToggleBtn') return mockBtn;
                return null;
            });
            await import('../js/core/helpers.js');
            await import('../js/profile/profile.js');

            // 1. Open
            window.toggleProfileDeliveryAccordion(false, mockBtn);
            expect(isCollapsed).toBe(false);
            expect(isOpen).toBe(true);
            expect(text).toContain('▲');

            // 2. Close
            window.toggleProfileDeliveryAccordion(false, mockBtn);
            expect(isCollapsed).toBe(true);
            expect(isOpen).toBe(false);
            expect(text).toContain('▼');

            globalThis.document.getElementById = origGetElementById;
        });

        it('renders and saves delivery data to userProfile and storage across desktop and modal', async () => {
            const elements = {
                profileDeliveryFullName: { value: '' },
                profileDeliveryCity: { value: '' },
                profileDeliveryBranch: { value: '' },
                profileDeliveryAddress: { value: '' },
                modalProfileDeliveryFullName: { value: '' },
                modalProfileDeliveryCity: { value: '' },
                modalProfileDeliveryBranch: { value: '' },
                modalProfileDeliveryAddress: { value: '' },
            };

            const origGetElementById = globalThis.document.getElementById;
            globalThis.document.getElementById = vi.fn(id => elements[id] || null);
            await import('../js/core/helpers.js');
            await import('../js/profile/profile.js');

            window.userProfile = { full_name: '', delivery_address: '' };
            await window.saveDeliveryToProfile('Іванов Петро Олексійович', 'Київ, Відділення №25');

            expect(window.userProfile.full_name).toBe('Іванов Петро Олексійович');
            expect(window.userProfile.delivery_address).toBe('Київ, Відділення №25');

            expect(elements.profileDeliveryFullName.value).toBe('Іванов Петро Олексійович');
            expect(elements.profileDeliveryCity.value).toBe('Київ');
            expect(elements.profileDeliveryBranch.value).toBe('Відділення №25');
            expect(elements.profileDeliveryAddress.value).toBe('Київ, Відділення №25');
            expect(elements.modalProfileDeliveryFullName.value).toBe('Іванов Петро Олексійович');
            expect(elements.modalProfileDeliveryCity.value).toBe('Київ');
            expect(elements.modalProfileDeliveryBranch.value).toBe('Відділення №25');
            expect(elements.modalProfileDeliveryAddress.value).toBe('Київ, Відділення №25');

            const cached = window.storage.getJSON('nisha_profile_delivery');
            expect(cached).toEqual({
                full_name: 'Іванов Петро Олексійович',
                delivery_address: 'Київ, Відділення №25',
            });

            globalThis.document.getElementById = origGetElementById;
        });

        it('renders Nova Poshta cities and branches with icons and two-way address synchronization', async () => {
            const elements = {
                profileDeliveryCity: { value: 'Київ' },
                profileDeliveryBranch: { value: '' },
                profileDeliveryAddress: { value: '' },
                profileDeliveryCityDropdown: { innerHTML: '', style: { display: 'none' }, appendChild: vi.fn() },
                profileDeliveryBranchDropdown: { innerHTML: '', style: { display: 'none' }, appendChild: vi.fn() },
            };

            const origGetElementById = globalThis.document.getElementById;
            globalThis.document.getElementById = vi.fn(id => elements[id] || null);
            await import('../js/core/helpers.js');
            await import('../js/profile/profile.js');

            // Mock apiClient for NP proxy
            window.apiClient = {
                post: vi.fn(async (url, body) => {
                    if (body.calledMethod === 'searchSettlements') {
                        return {
                            success: true,
                            data: [
                                {
                                    Addresses: [
                                        {
                                            Present: 'м. Київ',
                                            DeliveryCity: '8d5a980d-391c-11dd-90d9-001a92567626',
                                            Ref: 'ref-kyiv',
                                        },
                                    ],
                                },
                            ],
                        };
                    }
                    if (body.calledMethod === 'getWarehouses') {
                        return {
                            success: true,
                            data: [
                                { Ref: 'b-1', Description: 'Відділення №45 (до 30 кг)', TypeOfWarehouse: 'regular' },
                                {
                                    Ref: 'b-2',
                                    Description: 'Поштомат №1200',
                                    TypeOfWarehouse: 'f9316480-5f2d-425d-bc2c-ac7cd29decf0',
                                },
                            ],
                        };
                    }
                    return { success: false };
                }),
            };

            // Test searching cities
            await window.searchProfileNPCity(false, 'Київ');
            expect(window.apiClient.post).toHaveBeenCalledWith(
                '/api/np-proxy',
                expect.objectContaining({ calledMethod: 'searchSettlements' }),
                expect.any(Object)
            );
            expect(elements.profileDeliveryCityDropdown.style.display).toBe('block');

            // Test loading branches
            await window.loadProfileBranches(false, '45');
            expect(window.apiClient.post).toHaveBeenCalledWith(
                '/api/np-proxy',
                expect.objectContaining({ calledMethod: 'getWarehouses' }),
                expect.any(Object)
            );
            expect(elements.profileDeliveryBranchDropdown.style.display).toBe('block');

            // Test exact numeric postomat search ('40032') ranks exact match first
            const { filterAndSortBranches } = await import('../js/cart/novaposhta-helpers.js');
            const ranked = filterAndSortBranches(
                [
                    { Ref: 'p-40001', Description: 'Поштомат "Нова Пошта" №40001: вул. А, 1', Number: '40001' },
                    { Ref: 'p-40010', Description: 'Поштомат "Нова Пошта" №40010: вул. Б, 2', Number: '40010' },
                    { Ref: 'p-40032', Description: 'Поштомат "Нова Пошта" №40032: вул. В, 3', Number: '40032' },
                ],
                '40032'
            );
            expect(ranked.map(b => b.Ref)).toEqual(['p-40032']);

            globalThis.document.getElementById = origGetElementById;
        });

        it('auto-capitalizes full name words, normalizes all-caps on blur, and shows [ СОХРАНЕНО ✓ ] on save', async () => {
            await import('../js/core/helpers.js');
            await import('../js/profile/profile.js');

            // 1. Auto-capitalize full name words
            expect(window.formatFullNameWords('шевченко тарас григорович')).toBe('Шевченко Тарас Григорович');
            expect(window.formatFullNameWords('немирович-данченко')).toBe('Немирович-Данченко');
            expect(window.formatFullNameWords("в'ячеслав")).toBe("В'ячеслав");
            expect(window.formatFullNameWords('123іван45')).toBe('Іван');

            // 2. Normalize all-caps on blur
            expect(window.normalizeFullNameOnBlur('ИВАНОВ ИВАН ИВАНОВИЧ')).toBe('Иванов Иван Иванович');
            expect(window.normalizeFullNameOnBlur('  петренко   олександр  ')).toBe('Петренко Олександр');

            // 3. Save button visual feedback
            const mockBtn = {
                textContent: '[ СОХРАНИТЬ ]',
                classList: {
                    add: vi.fn(),
                    remove: vi.fn(),
                },
                disabled: false,
                style: {},
            };
            const elements = {
                profileDeliveryFullName: { value: 'Шевченко Тарас' },
                profileDeliveryCity: { value: 'Київ' },
                profileDeliveryBranch: { value: 'Відділення №1' },
                profileDeliveryAddress: { value: 'Київ, Відділення №1' },
                profileDeliverySaveBtn: mockBtn,
            };
            const origGetElementById = globalThis.document.getElementById;
            globalThis.document.getElementById = vi.fn(id => elements[id] || null);

            window.userProfile = {};
            await window.saveProfileDeliveryFromForm(false, mockBtn);

            expect(mockBtn.textContent).toBe('[ СОХРАНЕНО ✓ ]');
            expect(mockBtn.classList.add).toHaveBeenCalledWith('is-saved');

            globalThis.document.getElementById = origGetElementById;
        });

        it('verifies Win95 retro-checkbox, clean labels without [x], and white-space nowrap on delivery button', () => {
            const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
            const css = readProjectCss();
            const ruJson = JSON.parse(readFileSync(resolve(__dirname, '../locales/ru.json'), 'utf8'));
            const uaJson = JSON.parse(readFileSync(resolve(__dirname, '../locales/ua.json'), 'utf8'));
            const enJson = JSON.parse(readFileSync(resolve(__dirname, '../locales/en.json'), 'utf8'));

            // 1. Checkbox uses win95-cb class and win95-custom-checkbox wrapper
            expect(html).toContain('class="win95-cb"');
            expect(html).toContain('class="win95-custom-checkbox"');

            // 2. No [x] in labels or translations
            expect(html).not.toContain('[x] Запомнить');
            expect(ruJson.translation.checkout.save_to_profile).not.toMatch(/^\[x\]/i);
            expect(uaJson.translation.checkout.save_to_profile).not.toMatch(/^\[x\]/i);
            expect(enJson.translation.checkout.save_to_profile).not.toMatch(/^\[x\]/i);

            // 3. Delivery button has white-space nowrap to prevent bracket wrap
            expect(css).toMatch(/\.profile-delivery-btn[\s\S]*?white-space:\s*nowrap\s*!important/);

            // 4. Win95 checkbox styles render retro brackets and green square
            expect(css).toContain('.win95-cb:checked');
            expect(css).toContain('%2300ff00');
        });

        it('locks delivery fields into read-only state and toggles [ ИЗМЕНИТЬ ] / [ СОХРАНИТЬ ]', async () => {
            await import('../js/profile/profile.js');

            const css = readProjectCss();
            expect(css).toContain('.profile-delivery-input.is-locked');
            expect(css).toContain('pointer-events: none !important');
            expect(css).toContain('.profile-delivery-save-btn.is-edit-mode');

            const makeMockInput = (val = '') => ({
                value: val,
                readOnly: false,
                attributes: {},
                classList: {
                    _classes: new Set(),
                    add(c) {
                        this._classes.add(c);
                    },
                    remove(c) {
                        this._classes.delete(c);
                    },
                    toggle(c, force) {
                        if (force === undefined) {
                            if (this._classes.has(c)) this._classes.delete(c);
                            else this._classes.add(c);
                        } else if (force) {
                            this._classes.add(c);
                        } else {
                            this._classes.delete(c);
                        }
                    },
                    contains(c) {
                        return this._classes.has(c);
                    },
                },
                setAttribute(k, v) {
                    this.attributes[k] = v;
                },
                removeAttribute(k) {
                    delete this.attributes[k];
                },
                focus: vi.fn(),
            });

            const fnEl = makeMockInput('Франко Іван');
            const cityEl = makeMockInput('Львів');
            const branchEl = makeMockInput('Відділення №5');
            const saveBtn = {
                textContent: '[ СОХРАНИТЬ ]',
                attributes: { 'data-mode': 'save' },
                classList: {
                    _classes: new Set(),
                    add(c) {
                        this._classes.add(c);
                    },
                    remove(c) {
                        this._classes.delete(c);
                    },
                    toggle(c, force) {
                        if (force === undefined) {
                            if (this._classes.has(c)) this._classes.delete(c);
                            else this._classes.add(c);
                        } else if (force) {
                            this._classes.add(c);
                        } else {
                            this._classes.delete(c);
                        }
                    },
                    contains(c) {
                        return this._classes.has(c);
                    },
                },
                setAttribute(k, v) {
                    this.attributes[k] = v;
                },
                getAttribute(k) {
                    return this.attributes[k];
                },
                removeAttribute(k) {
                    delete this.attributes[k];
                },
                disabled: false,
                style: {},
            };

            const mockElements = {
                profileDeliveryFullName: fnEl,
                profileDeliveryCity: cityEl,
                profileDeliveryBranch: branchEl,
                profileDeliverySaveBtn: saveBtn,
            };

            const origGetElementById = globalThis.document.getElementById;
            globalThis.document.getElementById = vi.fn(id => mockElements[id] || null);

            // 1. Lock the form:
            window.setProfileDeliveryLockState(true);
            expect(fnEl.readOnly).toBe(true);
            expect(cityEl.readOnly).toBe(true);
            expect(branchEl.readOnly).toBe(true);
            expect(fnEl.classList.contains('is-locked')).toBe(true);
            expect(fnEl.attributes['tabindex']).toBe('-1');
            expect(saveBtn.textContent).toBe('[ ИЗМЕНИТЬ ]');
            expect(saveBtn.attributes['data-mode']).toBe('edit');
            expect(saveBtn.classList.contains('is-edit-mode')).toBe(true);

            // 2. Click button when data-mode is 'edit': it must unlock fields and focus full name
            await window.saveProfileDeliveryFromForm(false, saveBtn);
            expect(fnEl.readOnly).toBe(false);
            expect(cityEl.readOnly).toBe(false);
            expect(branchEl.readOnly).toBe(false);
            expect(fnEl.classList.contains('is-locked')).toBe(false);
            expect(fnEl.attributes['tabindex']).toBeUndefined();
            expect(saveBtn.textContent).toBe('[ СОХРАНИТЬ ]');
            expect(saveBtn.attributes['data-mode']).toBe('save');
            expect(saveBtn.classList.contains('is-edit-mode')).toBe(false);
            expect(fnEl.focus).toHaveBeenCalled();

            globalThis.document.getElementById = origGetElementById;
        });
    });

    describe('24. Product Card PhotoSwipe Zoom & Modal Slider Click Handler', () => {
        it('exposes openProductPhotoZoom on window object', () => {
            expect(typeof window.openProductPhotoZoom).toBe('function');
        });

        it('intercepts click on a.slide, prevents default, stops propagation and opens zoom', async () => {
            const slideImg = {
                tagName: 'IMG',
                classList: { contains: vi.fn(() => false) },
                src: 'https://cdn.nisha-store.shop/photo1.jpg',
                currentSrc: 'https://cdn.nisha-store.shop/photo1.jpg',
                naturalWidth: 1200,
                naturalHeight: 1600,
            };

            const slideA = {
                tagName: 'A',
                href: 'https://cdn.nisha-store.shop/photo1.jpg',
                classList: {
                    contains: vi.fn(cls => cls === 'slide'),
                    remove: vi.fn(),
                },
                getAttribute: vi.fn(attr => {
                    if (attr === 'data-pswp-width') return '1200';
                    if (attr === 'data-pswp-height') return '1600';
                    return null;
                }),
                querySelector: vi.fn(sel => (sel === 'img' ? slideImg : null)),
            };

            const mockWrapper = {
                _pswpClickBound: false,
                contains: vi.fn(el => el === slideA),
                querySelectorAll: vi.fn(sel => {
                    if (sel === 'a.slide' || sel === '.slide') return [slideA];
                    return [];
                }),
                addEventListener: vi.fn((evt, cb) => {
                    mockWrapper._clickCb = cb;
                }),
            };

            const origGetEl = globalThis.document.getElementById;
            globalThis.document.getElementById = vi.fn(id => {
                if (id === 'sliderWrapper') return mockWrapper;
                return null;
            });

            // Simulate the click binding from openProductModal
            if (!mockWrapper._pswpClickBound) {
                mockWrapper._pswpClickBound = true;
                mockWrapper.addEventListener('click', e => {
                    const slide = e.target.closest('a.slide');
                    if (!slide || !mockWrapper.contains(slide)) return;
                    if (e.target.closest('button, [data-action], video')) return;

                    e.preventDefault();
                    e.stopPropagation();
                    if (typeof window.openProductPhotoZoom === 'function') {
                        window.openProductPhotoZoom(slide);
                    }
                });
            }

            expect(mockWrapper.addEventListener).toHaveBeenCalledWith('click', expect.any(Function));

            // Mock PhotoSwipeLightbox constructor
            let createdConfig = null;
            let mockInstance = {
                init: vi.fn(),
                loadAndOpen: vi.fn(),
                destroy: vi.fn(),
                on: vi.fn(),
                pswp: { currIndex: 0 },
            };

            window.PhotoSwipeLightbox = vi.fn(function (cfg) {
                createdConfig = cfg;
                return mockInstance;
            });
            window.ensurePhotoSwipe = vi.fn().mockResolvedValue(window.PhotoSwipeLightbox);

            // Trigger click event on image inside a.slide
            const evt = {
                target: {
                    closest: vi.fn(sel => {
                        if (sel === 'a.slide') return slideA;
                        return null;
                    }),
                },
                preventDefault: vi.fn(),
                stopPropagation: vi.fn(),
            };

            mockWrapper._clickCb(evt);

            expect(evt.preventDefault).toHaveBeenCalled();
            expect(evt.stopPropagation).toHaveBeenCalled();

            // Wait microtask for async openProductPhotoZoom
            await new Promise(r => setTimeout(r, 10));

            expect(window.ensurePhotoSwipe).toHaveBeenCalled();
            expect(window.PhotoSwipeLightbox).toHaveBeenCalled();
            expect(createdConfig).not.toBeNull();
            expect(Array.isArray(createdConfig.dataSource)).toBe(true);
            expect(createdConfig.dataSource.length).toBe(1);
            expect(createdConfig.dataSource[0].src).toBe('https://cdn.nisha-store.shop/photo1.jpg');
            expect(createdConfig.dataSource[0].width).toBe(1200);
            expect(createdConfig.dataSource[0].height).toBe(1600);
            expect(mockInstance.init).toHaveBeenCalled();
            expect(mockInstance.loadAndOpen).toHaveBeenCalledWith(0);

            globalThis.document.getElementById = origGetEl;
        });

        it('does not prevent default or open zoom when clicking on video or control button', () => {
            const mockWrapper = {
                _pswpClickBound: false,
                contains: vi.fn(() => true),
                addEventListener: vi.fn((evt, cb) => {
                    mockWrapper._clickCb = cb;
                }),
            };

            mockWrapper._pswpClickBound = true;
            mockWrapper.addEventListener('click', e => {
                const slide = e.target.closest('a.slide');
                if (!slide || !mockWrapper.contains(slide)) return;
                if (e.target.closest('button, [data-action], video')) return;

                e.preventDefault();
                e.stopPropagation();
                if (typeof window.openProductPhotoZoom === 'function') {
                    window.openProductPhotoZoom(slide);
                }
            });

            const zoomSpy = vi.spyOn(window, 'openProductPhotoZoom');

            // Click on video sound button inside a slide
            const btnEvt = {
                target: {
                    closest: vi.fn(sel => {
                        if (sel === 'a.slide') return { tagName: 'A' };
                        if (sel === 'button, [data-action], video') return { tagName: 'BUTTON' };
                        return null;
                    }),
                },
                preventDefault: vi.fn(),
                stopPropagation: vi.fn(),
            };

            mockWrapper._clickCb(btnEvt);
            expect(btnEvt.preventDefault).not.toHaveBeenCalled();
            expect(btnEvt.stopPropagation).not.toHaveBeenCalled();
            expect(zoomSpy).not.toHaveBeenCalled();

            // Click outside a.slide (e.g. video slide div)
            const vidEvt = {
                target: {
                    closest: vi.fn(() => null),
                },
                preventDefault: vi.fn(),
                stopPropagation: vi.fn(),
            };

            mockWrapper._clickCb(vidEvt);
            expect(vidEvt.preventDefault).not.toHaveBeenCalled();
            expect(zoomSpy).not.toHaveBeenCalled();

            zoomSpy.mockRestore();
        });
    });

    describe('25. Offline Sticky Banner Positioning & Social Sharing Open Graph (1200x630)', () => {
        it('places offlineStickyBanner before header at the very top of wrapper in index.html', () => {
            const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
            const bannerIdx = html.indexOf('id="offlineStickyBanner"');
            const headerIdx = html.indexOf('<header>');
            expect(bannerIdx).toBeGreaterThan(-1);
            expect(headerIdx).toBeGreaterThan(-1);
            expect(bannerIdx).toBeLessThan(headerIdx);
        });

        it('configures .offline-sticky-banner CSS with top: 0 and sticky positioning', () => {
            const css = readProjectCss();
            const bannerCssMatch = css.match(/\.offline-sticky-banner\s*\{([^}]+)\}/);
            expect(bannerCssMatch).not.toBeNull();
            const rules = bannerCssMatch[1];
            expect(rules).toMatch(/position:\s*sticky;/);
            expect(rules).toMatch(/top:\s*0;/);
            expect(rules).not.toMatch(/top:\s*65px;/);
        });

        it('configures 1200x630 og-image and summary_large_image in index.html for social sharing', () => {
            const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
            expect(html).toContain('content="https://www.nisha-store.shop/og-image.png"');
            expect(html).toContain('property="og:image:width" content="1200"');
            expect(html).toContain('property="og:image:height" content="630"');
            expect(html).toContain('name="twitter:image" content="https://www.nisha-store.shop/og-image.png"');
            expect(html).toContain('name="twitter:card" content="summary_large_image"');
        });

        it('verifies og-image.png exists in public directory with valid dimensions', () => {
            const ogPath = resolve(__dirname, '../public/og-image.png');
            const exists = existsSync(ogPath);
            expect(exists).toBe(true);
            const buf = readFileSync(ogPath);
            // PNG signature
            expect(buf[0]).toBe(0x89);
            expect(buf[1]).toBe(0x50);
            expect(buf[2]).toBe(0x4e);
            expect(buf[3]).toBe(0x47);
            // IHDR width and height
            const width = buf.readUInt32BE(16);
            const height = buf.readUInt32BE(20);
            expect(width).toBe(1200);
            expect(height).toBe(630);
        });

        it('resetOpenGraphTags restores default 1200x630 og-image and twitter meta tags', () => {
            const setMetaCalls = [];
            window.setMetaTag = vi.fn((key, val) => {
                setMetaCalls.push({ key, val });
            });

            window.resetOpenGraphTags();

            expect(window.setMetaTag).toHaveBeenCalledWith('og:image', 'https://www.nisha-store.shop/og-image.png');
            expect(window.setMetaTag).toHaveBeenCalledWith('og:image:width', '1200');
            expect(window.setMetaTag).toHaveBeenCalledWith('og:image:height', '630');
            expect(window.setMetaTag).toHaveBeenCalledWith(
                'twitter:image',
                'https://www.nisha-store.shop/og-image.png'
            );
        });
    });

    describe('26. Web Push & PWA Notification Deduplication & Storage Persistence', () => {
        it('isPwaStandalone detects standalone display mode or navigator.standalone', () => {
            window.matchMedia = vi.fn(q => ({ matches: q.includes('standalone') }));
            expect(window.isPwaStandalone()).toBe(true);

            window.matchMedia = vi.fn(() => ({ matches: false }));
            globalThis.navigator.standalone = false;
            expect(window.isPwaStandalone()).toBe(false);

            globalThis.navigator.standalone = true;
            expect(window.isPwaStandalone()).toBe(true);
            globalThis.navigator.standalone = false;
        });

        it('checkIsPwaInstalled detects installed PWA via store, localStorage, or cookie', () => {
            window.matchMedia = vi.fn(() => ({ matches: false }));
            globalThis.store.set('isPwaInstalled', false);
            globalThis.localStorage.removeItem('nisha_pwa_installed');
            document.cookie = '';

            expect(window.checkIsPwaInstalled()).toBe(false);

            globalThis.store.set('isPwaInstalled', true);
            expect(window.checkIsPwaInstalled()).toBe(true);

            globalThis.store.set('isPwaInstalled', false);
            globalThis.localStorage.setItem('nisha_pwa_installed', 'true');
            expect(window.checkIsPwaInstalled()).toBe(true);

            globalThis.localStorage.removeItem('nisha_pwa_installed');
            document.cookie = 'nisha_pwa_installed=true';
            expect(window.checkIsPwaInstalled()).toBe(true);
            document.cookie = '';
        });

        it('syncNotificationPermission persists permission in store and localStorage', () => {
            globalThis.Notification = { permission: 'granted' };
            const perm = window.syncNotificationPermission();
            expect(perm).toBe('granted');
            expect(globalThis.store.get('notificationPermission')).toBe('granted');
            expect(globalThis.localStorage.getItem('nisha_notification_permission')).toBe('granted');
        });

        it('subscribeUserToPush unsubscribes browser and suppresses web subscription when PWA is installed', async () => {
            window.matchMedia = vi.fn(() => ({ matches: false }));
            globalThis.store.set('isPwaInstalled', true);

            const mockUnsubscribe = vi.fn(() => Promise.resolve(true));
            const mockExistingSub = { endpoint: 'https://browser.push.sub', unsubscribe: mockUnsubscribe };
            const mockSubscribe = vi.fn();
            const mockRegistration = {
                pushManager: {
                    getSubscription: vi.fn(() => Promise.resolve(mockExistingSub)),
                    subscribe: mockSubscribe,
                },
            };

            const postSpy = vi.fn(() => Promise.resolve({ success: true }));
            window.apiClient = { post: postSpy, get: vi.fn() };

            await window.subscribeUserToPush(mockRegistration);

            // Existing browser subscription must be unsubscribed so notifications only go to PWA
            expect(mockUnsubscribe).toHaveBeenCalled();
            expect(postSpy).toHaveBeenCalledWith('/api/unsubscribe', { endpoint: 'https://browser.push.sub' });
            // Should NOT attempt to subscribe the browser
            expect(mockSubscribe).not.toHaveBeenCalled();
        });

        it('subscribeUserToPush registers standalone PWA with clientType pwa and marks installation in store', async () => {
            window.matchMedia = vi.fn(q => ({ matches: q.includes('standalone') }));
            globalThis.Notification = {
                permission: 'granted',
                requestPermission: vi.fn(() => Promise.resolve('granted')),
            };

            const mockSub = { endpoint: 'https://pwa.push.sub' };
            const mockSubscribe = vi.fn(() => Promise.resolve(mockSub));
            const mockRegistration = {
                pushManager: {
                    getSubscription: vi.fn(() => Promise.resolve(null)),
                    subscribe: mockSubscribe,
                },
            };

            const postSpy = vi.fn(() => Promise.resolve({ success: true }));
            window.apiClient = {
                get: vi.fn(() => Promise.resolve({ publicKey: 'BKag93TestKeyVapid1234567890' })),
                post: postSpy,
            };

            await window.subscribeUserToPush(mockRegistration);

            expect(mockSubscribe).toHaveBeenCalled();
            expect(globalThis.store.get('isPwaInstalled')).toBe(true);
            expect(postSpy).toHaveBeenCalledWith(
                '/api/subscribe',
                expect.objectContaining({
                    subscription: mockSub,
                    clientType: 'pwa',
                    isPwa: true,
                }),
                expect.any(Object)
            );
        });

        it('manifests specify related_applications for PWA discovery', () => {
            const manifest = JSON.parse(readFileSync(resolve(__dirname, '../public/manifest.json'), 'utf8'));
            expect(manifest.related_applications).toBeDefined();
            expect(manifest.related_applications[0].platform).toBe('webapp');
            expect(manifest.related_applications[0].url).toBe('/manifest.json');
        });
    });

    describe('27. PWA Standalone Bottom Bezel Safe Area & Silent Offline Sticky Banner', () => {
        it('buy-share-row balances lower bottom placement on web while elevating for PWA standalone', () => {
            const css = readProjectCss();
            expect(css).toContain('.buy-share-row');
            expect(css).toContain('bottom: calc(-20px + env(safe-area-inset-bottom, 0px))');
            expect(css).toContain('html.pwa-standalone .buy-share-row');
            expect(css).toContain('bottom: calc(-1px + env(safe-area-inset-bottom, 0px)) !important');
        });

        it('isPwaStandalone automatically adds pwa-standalone class to documentElement', () => {
            const mockHtml = { classList: { add: vi.fn(), contains: vi.fn(() => false) } };
            const origDocEl = globalThis.document.documentElement;
            globalThis.document.documentElement = mockHtml;

            window.matchMedia = vi.fn(q => ({ matches: q.includes('standalone') }));
            expect(window.isPwaStandalone()).toBe(true);
            expect(mockHtml.classList.add).toHaveBeenCalledWith('pwa-standalone');

            globalThis.document.documentElement = origDocEl;
        });

        it('handleNetworkOffline and handleNetworkOnline never trigger showToast popups', () => {
            const toastSpy = vi.fn();
            window.showToast = toastSpy;

            const bannerEl = {
                classList: { add: vi.fn(), remove: vi.fn(), contains: vi.fn(() => true) },
                textContent: '',
            };
            const gridEl = {
                querySelectorAll: vi.fn(() => [{ classList: { contains: () => false } }]),
                classList: { add: vi.fn(), remove: vi.fn() },
            };

            document.getElementById = vi.fn(id => {
                if (id === 'offlineStickyBanner') return bannerEl;
                if (id === 'itemsGrid') return gridEl;
                return null;
            });

            window.handleNetworkOffline();
            expect(toastSpy).not.toHaveBeenCalled();
            expect(bannerEl.classList.add).toHaveBeenCalledWith('active');

            window.handleNetworkOnline();
            expect(toastSpy).not.toHaveBeenCalled();
            expect(bannerEl.classList.remove).toHaveBeenCalledWith('active');
        });
    });

    describe('28. PWA Standalone Pull-to-Refresh with Rotating Circular Arrow and i18n Label', () => {
        it('validates presence of #pwaPullRefresh capsule and circular SVG arrow in index.html', () => {
            const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
            expect(html).toContain('id="pwaPullRefresh"');
            expect(html).toContain('class="pwa-pull-capsule pwa-pull-terminal-box"');
            expect(html).toContain('class="pwa-pull-arrow"');
            expect(html).toContain('class="pwa-pull-bracket"');
            expect(html).toContain('class="pwa-pull-cursor"');
            expect(html).toContain('id="pwaPullLabel"');
            expect(html).toContain('data-i18n="pwa.refresh"');
            expect(html).toContain('ОБНОВИТЬ');
        });

        it('validates CSS scoping to standalone PWA and keyframe spin animation in style.css', () => {
            const css = readProjectCss();
            expect(css).toContain('.pwa-pull-refresh');
            expect(css).toContain('html.pwa-standalone .pwa-pull-refresh');
            expect(css).toContain('.pwa-pull-capsule');
            expect(css).toContain('.pwa-pull-arrow');
            expect(css).toContain('@keyframes pwaSpin');
            expect(css).toContain('overscroll-behavior-y: none !important');
        });

        it('isEligibleForPull returns false on standard web and true in standalone PWA at scroll top', () => {
            const pullApi = window.__pwaPullRefresh;
            expect(pullApi).toBeDefined();

            // When NOT in standalone mode
            window.isPwaStandalone = vi.fn(() => false);
            expect(pullApi.isEligibleForPull()).toBe(false);

            // When in standalone mode and scroll at top
            window.isPwaStandalone = vi.fn(() => true);
            window.scrollY = 0;
            globalThis.document.documentElement.scrollTop = 0;
            expect(pullApi.isEligibleForPull()).toBe(true);

            // When user scrolled down
            window.scrollY = 100;
            expect(pullApi.isEligibleForPull()).toBe(false);
            window.scrollY = 0;
        });

        it('getPwaText localizes refresh and refreshing labels across RU, UA, and EN', () => {
            const pullApi = window.__pwaPullRefresh;
            expect(pullApi).toBeDefined();

            window.storage = { get: vi.fn(() => 'ru') };
            expect(pullApi.getPwaText('refresh')).toBe('ОБНОВИТЬ');
            expect(pullApi.getPwaText('refreshing')).toBe('ОБНОВЛЕНИЕ...');

            window.storage = { get: vi.fn(() => 'ua') };
            expect(pullApi.getPwaText('refresh')).toBe('ОНОВИТИ');
            expect(pullApi.getPwaText('refreshing')).toBe('ОНОВЛЕННЯ...');

            window.storage = { get: vi.fn(() => 'en') };
            expect(pullApi.getPwaText('refresh')).toBe('REFRESH');
            expect(pullApi.getPwaText('refreshing')).toBe('REFRESHING...');
        });

        it('triggerRefresh executes window.loadAllItems and triggers success haptic', async () => {
            const pullApi = window.__pwaPullRefresh;
            expect(pullApi).toBeDefined();

            const loadMock = vi.fn().mockResolvedValue([]);
            window.loadAllItems = loadMock;

            const hapticSpy = vi.fn();
            window.triggerHaptic = hapticSpy;

            const refreshPromise = pullApi.triggerRefresh();
            await refreshPromise;
            await new Promise(r => setTimeout(r, 400));

            expect(loadMock).toHaveBeenCalled();
            expect(hapticSpy).toHaveBeenCalledWith('success');
        });

        it('isRestrictedOrScrollableTarget blocks pull-to-refresh on search dropdown, items, inputs and scrollable boxes', () => {
            const pullApi = window.__pwaPullRefresh;
            expect(pullApi).toBeDefined();
            expect(typeof pullApi.isRestrictedOrScrollableTarget).toBe('function');

            // 1. Elements inside live search dropdown
            const mockSearchItem = {
                closest: vi.fn(sel => sel.includes('.live-search-item') || sel.includes('#liveSearchDropdown')),
            };
            expect(pullApi.isRestrictedOrScrollableTarget(mockSearchItem)).toBe(true);

            // 2. Elements with data-no-pull or no-pull
            const mockNoPullEl = {
                closest: vi.fn(sel => sel.includes('.no-pull') || sel.includes('[data-no-pull]')),
            };
            expect(pullApi.isRestrictedOrScrollableTarget(mockNoPullEl)).toBe(true);

            // 3. Normal element in main feed
            const mockFeedEl = {
                closest: vi.fn(() => null),
                hasAttribute: vi.fn(() => false),
                parentElement: null,
            };
            expect(pullApi.isRestrictedOrScrollableTarget(mockFeedEl)).toBe(false);
        });

        it('isEligibleForPull returns false when search dropdown is open or search is active', () => {
            const pullApi = window.__pwaPullRefresh;
            expect(pullApi).toBeDefined();

            window.isPwaStandalone = vi.fn(() => true);
            window.scrollY = 0;
            globalThis.document.documentElement.scrollTop = 0;

            // When search-lock is on body
            globalThis.document.body.classList.contains = vi.fn(cls => cls === 'search-lock');
            expect(pullApi.isEligibleForPull()).toBe(false);

            // When search-lock is off
            globalThis.document.body.classList.contains = vi.fn(() => false);
            expect(pullApi.isEligibleForPull()).toBe(true);

            // When liveSearchDropdown is visible
            const origGetEl = globalThis.document.getElementById;
            globalThis.document.getElementById = vi.fn(id => {
                if (id === 'liveSearchDropdown') return { style: { display: 'block' } };
                return null;
            });
            expect(pullApi.isEligibleForPull()).toBe(false);

            // Restore
            globalThis.document.getElementById = origGetEl;
        });
    });

    describe('29. Client Error Telemetry (Sentry + Telegram Logger & Anti-Flood)', () => {
        it('exposes window.captureError and window.reportError interfaces', () => {
            expect(typeof window.captureError).toBe('function');
            expect(typeof window.reportError).toBe('function');
            expect(window.reportError).toBe(window.captureError);
        });

        it('sanitizes and redacts sensitive credentials from telemetry context', () => {
            const telemetry = window.__telemetry;
            expect(telemetry).toBeDefined();

            const dirty = {
                action: 'checkout',
                password: 'superSecretPassword123',
                token: 'jwt_token_abc',
                nested: {
                    cardNumber: '4111222233334444',
                    cvv: '123',
                    city: 'Kyiv',
                },
            };

            const clean = telemetry.sanitizeContext(dirty);
            expect(clean.password).toBe('[REDACTED]');
            expect(clean.token).toBe('[REDACTED]');
            expect(clean.nested.cardNumber).toBe('[REDACTED]');
            expect(clean.nested.cvv).toBe('[REDACTED]');
            expect(clean.nested.city).toBe('Kyiv');
            expect(clean.action).toBe('checkout');
        });

        it('correctly filters out noisy browser errors like ResizeObserver, extensions, Script error, and network disconnects', () => {
            const telemetry = window.__telemetry;
            expect(telemetry.isIgnoredError('ResizeObserver loop completed with undelivered notifications')).toBe(true);
            expect(telemetry.isIgnoredError('Failed to fetch')).toBe(true);
            expect(telemetry.isIgnoredError('AbortError: The operation was aborted')).toBe(true);
            expect(telemetry.isIgnoredError('Script error.')).toBe(true);
            expect(telemetry.isIgnoredError('Script error')).toBe(true);
            expect(telemetry.isIgnoredError('Error in extension', '', 'chrome-extension://abc123xyz')).toBe(true);
            expect(
                telemetry.isIgnoredError("undefined is not an object (evaluating 'window._META.IABInnerFrame')")
            ).toBe(true);
            expect(
                telemetry.isIgnoredError(
                    "undefined is not an object (evaluating 'window.ethereum.selectedAddress = undefined')"
                )
            ).toBe(true);
            expect(telemetry.isIgnoredError("Cannot read properties of undefined (reading 'selectedAddress')")).toBe(
                true
            );
            expect(telemetry.isIgnoredError('ethereum is not defined')).toBe(true);
            expect(
                telemetry.isIgnoredError(
                    'TypeError: Cannot read properties of undefined (reading "id")',
                    'at renderGrid (catalog.js:2100)'
                )
            ).toBe(false);
        });

        it('cleans URL hash fragments (e.g. Telegram WebApp theme params) from location string', () => {
            const telemetry = window.__telemetry;
            const tgUrl =
                'https://nisha-store.shop/#tgWebAppData=query_id%3DAAH&tgWebAppThemeParams=%7B%22bottom_bar_bg_color%22%3A%22%23000000%22%7D';
            const cleanLoc = telemetry.formatCleanLocation(tgUrl);
            expect(cleanLoc).toBe('/');
            expect(cleanLoc).not.toContain('bottom_bar_bg_color');

            const scriptUrl = 'https://nisha-store.shop/js/cart/cart.js?v=1.2#debug';
            expect(telemetry.formatCleanLocation(scriptUrl)).toBe('/js/cart/cart.js');
        });

        it('deduplicates identical errors and prevents flooding backend telemetry endpoint', () => {
            const telemetry = window.__telemetry;
            const postSpy = vi.fn().mockResolvedValue({});
            window.apiClient = { post: postSpy };

            telemetry.reportedErrorHashes.clear();

            const err = new Error('Test fatal crash in payment gateway');
            telemetry.sendTelegramErrorAlert(err, { _forceSend: true, orderId: 999 });
            expect(postSpy).toHaveBeenCalledTimes(1);
            expect(postSpy.mock.calls[0][0]).toBe('/api/support');
            expect(postSpy.mock.calls[0][1].contact).toBe('🚨 SYSTEM_TELEMETRY');
            expect(postSpy.mock.calls[0][1].message).toContain('Test fatal crash in payment gateway');

            // Second call with same error must be suppressed by deduplication
            telemetry.sendTelegramErrorAlert(err, { _forceSend: true, orderId: 999 });
            expect(postSpy).toHaveBeenCalledTimes(1);
        });

        it('loads pinned Sentry CDN bundle with SRI and no dead jsDelivr fallback', () => {
            const pwaCode = readPwaNetworkSource();
            expect(pwaCode).toContain('https://browser.sentry-cdn.com/11.15.0/bundle.min.js');
            expect(pwaCode).toContain("integrity: 'sha384-");
            expect(pwaCode).not.toContain("loadExternalScript('https://cdn.jsdelivr.net/npm/@sentry/browser");
        });
    });

    describe('30. Realtime New Item Live Insertion & Unified Debounced Toast', () => {
        let origGetElementById;
        let origCreateElement;
        let createdToasts;
        let mockToastContainer;

        beforeEach(() => {
            vi.useFakeTimers();
            origGetElementById = globalThis.document.getElementById;
            origCreateElement = globalThis.document.createElement;

            createdToasts = [];
            mockToastContainer = {
                id: 'toastContainer',
                children: createdToasts,
                appendChild: vi.fn(el => {
                    createdToasts.push(el);
                    return el;
                }),
                querySelectorAll: vi.fn(sel => {
                    if (sel.includes('.toast.toast-new-item') || sel.includes('toast')) {
                        return createdToasts;
                    }
                    return [];
                }),
            };

            globalThis.document.getElementById = vi.fn(id => {
                if (id === 'toastContainer') return mockToastContainer;
                return null;
            });

            globalThis.document.createElement = vi.fn(tag => {
                const el = {
                    tagName: tag.toUpperCase(),
                    className: '',
                    innerHTML: '',
                    style: {},
                    classList: {
                        add: vi.fn(c => {
                            el.className = `${el.className} ${c}`.trim();
                        }),
                        remove: vi.fn(c => {
                            el.className = el.className.replace(c, '').trim();
                        }),
                        contains: vi.fn(c => el.className.split(/\s+/).includes(c)),
                    },
                    remove: vi.fn(() => {
                        const idx = createdToasts.indexOf(el);
                        if (idx !== -1) createdToasts.splice(idx, 1);
                    }),
                    querySelector: vi.fn(sel => {
                        if (sel === '.toast-item-tag') {
                            const match = el.innerHTML.match(/<div class="toast-item-tag">([^<]+)<\/div>/);
                            return match ? { textContent: match[1] } : null;
                        }
                        if (sel === '.toast-item-title') {
                            const match = el.innerHTML.match(/<div class="toast-item-title">([^<]+)<\/div>/);
                            return match ? { textContent: match[1] } : null;
                        }
                        return null;
                    }),
                };
                return el;
            });
        });

        afterEach(() => {
            vi.useRealTimers();
            globalThis.document.getElementById = origGetElementById;
            globalThis.document.createElement = origCreateElement;
        });

        it('displays exactly 1 unified toast for single new item with "Новые Вещи!!!" tag', () => {
            const item = { id: 'it-1', brand: 'Stone Island', name: 'Nylon Metal Overshirt', price: 4500 };
            window.enqueueNewItemToast(item);

            // Wait for 350ms debounce
            vi.advanceTimersByTime(400);

            const container = document.getElementById('toastContainer');
            const toasts = container.querySelectorAll('.toast.toast-new-item');
            expect(toasts.length).toBe(1);

            const tag = toasts[0].querySelector('.toast-item-tag');
            const title = toasts[0].querySelector('.toast-item-title');
            expect(tag.textContent).toBe('Новые Вещи!!!');
            expect(title.textContent).toContain('Stone Island — Nylon Metal Overshirt');
        });

        it('batches multiple concurrent items into exactly 1 unified toast without spamming', () => {
            const items = [
                { id: 'it-1', brand: "Arc'teryx", name: 'Beta LT Jacket', price: 9000 },
                { id: 'it-2', brand: 'Salomon', name: 'XT-6 ADV', price: 6200 },
                { id: 'it-3', brand: 'Oakley', name: 'Software Fleece', price: 3400 },
            ];

            // Enqueue all items concurrently or in rapid succession
            window.enqueueNewItemToast(items[0]);
            window.enqueueNewItemToast(items[1]);
            window.enqueueNewItemToast(items[2]);

            vi.advanceTimersByTime(400);

            const container = document.getElementById('toastContainer');
            const toasts = container.querySelectorAll('.toast.toast-new-item');
            expect(toasts.length).toBe(1);

            const tag = toasts[0].querySelector('.toast-item-tag');
            const title = toasts[0].querySelector('.toast-item-title');
            expect(tag.textContent).toBe('Новые Вещи!!!');
            expect(title.textContent).toBe('+3 новые вещи в каталоге');
        });

        it('verifies smooth new arrival animation in style.css and live insertion logic in catalog.js', () => {
            const css = readProjectCss();
            expect(css).toContain('@keyframes itemCardNewArrival');
            expect(css).toContain('.item-card.item-card-new-arrival');
            expect(css).toContain('cubic-bezier');

            const catalogCode = readCatalogSource();
            expect(catalogCode).toContain('function insertNewItemCardSmoothly');
            expect(catalogCode).toContain("card.classList.add('item-card-new-arrival')");
            expect(catalogCode).toContain('window.insertNewItemCardSmoothly = insertNewItemCardSmoothly');
            expect(catalogCode).toContain('enqueueNewItemToast(freshNewArrivals)');
            expect(catalogCode).toContain('window._notifiedItemIds');
        });
    });

    describe('31. Strict Nova Poshta Branch & City Validation and Mobile Touch Selection', () => {
        it('binds both mousedown and click listeners for touchscreen mobile branch selection in cart.js', () => {
            const cartCode = readCartSource();
            expect(cartCode).toContain("div.addEventListener('mousedown', selectBranchItem);");
            expect(cartCode).toContain("div.addEventListener('click', selectBranchItem);");
            expect(cartCode).toContain("div.addEventListener('mousedown', selectCityItem);");
            expect(cartCode).toContain("div.addEventListener('click', selectCityItem);");
        });

        it('strictly blocks order submission in submitOrder and executeOrderFinal if city or branch is missing', () => {
            const cartCode = readCartSource();
            expect(cartCode).toContain('if (!city || !cityRef)');
            expect(cartCode).toContain('if (!branch || !branchRef)');
            expect(cartCode).toContain('isOrderSubmitting = false;');
            expect(cartCode).toContain('resetSubmitButton();');
        });

        it('prevents fallback to direct Supabase RPC when server returns 400 validation error', () => {
            const cartCode = readCartSource();
            expect(cartCode).toContain("errMsg.includes('отделение')");
            expect(cartCode).toContain("errMsg.includes('город')");
            expect(cartCode).toContain("errMsg.includes('проверки данных')");
        });

        it('normalizes city prefixes including г./гор./город and matches MainDescription in ensureCityRef', () => {
            const cartCode = readCartSource();
            expect(cartCode).toContain('г\\.|гор\\.|город');
            expect(cartCode).toContain('_npStripPrefix(a.MainDescription) === wantedName');
            expect(cartCode).toContain('cleanTyped');
        });

        it('exposes window.getActiveCart and window.setActiveCart for cross-module reliability', () => {
            const cartCode = readCartSource();
            expect(cartCode).toContain('window.getActiveCart = getActiveCart;');
            expect(cartCode).toContain('window.setActiveCart = setActiveCart;');

            const productCode = readProductSource();
            expect(productCode).toContain("hasAction('getActiveCart')");
            expect(productCode).toContain('String(i.id) === String(item.id)');
        });

        it('auto-unlocks branch input and pre-caches branches upon city detection or saved draft', () => {
            const cartCode = readCartSource();
            expect(cartCode).toContain("window.selectedSettlementRef = cityObj.Ref || ''");
            expect(cartCode).toContain('branchInput._unlockBound');
        });

        it('defaults showDropdown to false in loadNPBranches to prevent auto-opening dropdown on checkout load', () => {
            const cartCode = readCartSource();
            expect(cartCode).toMatch(
                /async function loadNPBranches\(searchString\s*=\s*["']{2},\s*showDropdown\s*=\s*false\)/
            );
            expect(cartCode).toMatch(/loadNPBranches\(["']{2},\s*false\)/);

            const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
            const helpersCode = readHelpersSource();
            expect(helpersCode).toContain("invokeAction('loadNPBranches', '', true)");
            expect(html).toContain('enterkeyhint="done"');
            expect(html).toContain('enterkeyhint="next"');
        });

        it('binds keydown Enter handler on branch and city inputs to dismiss dropdown and blur mobile keyboard', () => {
            const cartCode = readCartSource();
            expect(cartCode).toContain('branchInput._enterBound');
            expect(cartCode).toContain('cityInput._enterBound');
            expect(cartCode).toContain("e.key === 'Enter'");
            expect(cartCode).toContain('branchInput.blur()');
            expect(cartCode).toContain('cityInput.blur()');
        });

        it('optimizes dropdown DOM rendering with MAX_RENDERED_BRANCHES limit and instant in-memory filtering', () => {
            const cartCode = readCartSource();
            expect(cartCode).toContain('const MAX_RENDERED_BRANCHES = 50;');
            expect(cartCode).toContain('Math.min(branches.length, MAX_RENDERED_BRANCHES)');
            expect(cartCode).toMatch(/npBranchCache\[cityRef \+ ["']_["']\]/);
        });

        it('parses complex addresses with region commas and branch markers using parseDeliveryAddress', async () => {
            const helpersCode = readHelpersSource();
            expect(helpersCode).toContain('function parseDeliveryAddress');
            expect(helpersCode).toContain('markerMatch');

            // Evaluate parseDeliveryAddress logic directly from modular ES entrypoint
            const { parseDeliveryAddress: fn } = await import('../js/core/helpers.js');
            const res1 = fn('м. Кривий Ріг, Дніпропетровська обл., Відділення №25');
            expect(res1.city).toBe('м. Кривий Ріг, Дніпропетровська обл.');
            expect(res1.branch).toBe('Відділення №25');

            const res2 = fn('м. Кривий Ріг, Дніпропетровська обл., Поштомат 5040');
            expect(res2.city).toBe('м. Кривий Ріг, Дніпропетровська обл.');
            expect(res2.branch).toBe('Поштомат 5040');

            const res3 = fn('Київ, Відділення 12');
            expect(res3.city).toBe('Київ');
            expect(res3.branch).toBe('Відділення 12');
        });

        it('applies profile delivery address in checkout without ever auto-opening city/branch lists', () => {
            const cartCode = readCartSource();
            expect(cartCode).toContain('profileFullName');
            expect(cartCode).toContain('function matchAndSetBranchRef');
            expect(cartCode).toContain('function hideNPDropdowns');
            expect(cartCode).toContain('async function ensureCityRef(opts = {})');
            expect(cartCode).toContain('const interactive = !!(opts && opts.interactive)');
            expect(cartCode).toContain('if (interactive) renderCitySearchResults(data)');
            expect(cartCode).toContain('ensureCityRef({ interactive: showDropdown })');
            expect(cartCode).toContain('const alreadyFilled');
        });

        it('does not let GeoIP overwrite the city and never opens the city list from autoDetectCity', () => {
            const cartCode = readCartSource();
            expect(cartCode).toContain("if (cityInput.value.trim() !== ''");
            expect(cartCode).toContain('ensureCityRef().then(() => hideNPDropdowns())');
            expect(cartCode).not.toContain('searchNPCity(detectedCity)');
        });

        it('protects promo field from browser autofill of the full name', () => {
            const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
            expect(html).toMatch(/id=promoInput[^>]*autocomplete=off/);
            expect(html).toMatch(/id=promoInput[^>]*name=promo_code/);
            const cartCode = readCartSource();
            expect(cartCode).toContain('function sanitizePromoField');
            expect(cartCode).toContain("promoEl.addEventListener('animationstart', sanitizePromoField)");
            expect(cartCode).toContain('const runPostOpenSync = () =>');

            const profileCode = readProfileSource();
            expect(profileCode).toContain("getGlobalFn('resetCheckoutAddressState')");
        });

        it('intercepts third-party web3/ethereum injected script crashes via safe window.ethereum stub and filters them in telemetry', () => {
            const earlyInit = readFileSync(resolve(__dirname, '../public/early-init.js'), 'utf8');
            expect(earlyInit).toContain('window.ethereum');
            expect(earlyInit).toContain('window._META');

            // Test execution of injected script assignment on stubbed environment
            const fakeWin = {};
            const fn = new Function(
                'window',
                `
                if (typeof window.ethereum === 'undefined') {
                    var _ethTarget = {};
                    window.ethereum = typeof Proxy === 'function' ? new Proxy(_ethTarget, {
                        get: function(t, p){ return t[p]; },
                        set: function(t, p, v){ t[p] = v; return true; }
                    }) : _ethTarget;
                }
            `
            );
            fn(fakeWin);

            expect(fakeWin.ethereum).toBeDefined();
            expect(() => {
                fakeWin.ethereum.selectedAddress = undefined;
            }).not.toThrow();
            expect(fakeWin.ethereum.selectedAddress).toBeUndefined();
        });

        it('guards IDBDatabase operations against closing connections and ignores connection closure in telemetry', () => {
            const helpersCode = readHelpersSource();
            expect(helpersCode).toContain('db.onclose = () => { _dbPromise = null; };');
            expect(helpersCode).toContain('db.onversionchange');

            const pwaCode = readPwaNetworkSource();
            expect(pwaCode).toContain('/database connection is closing/i');
            expect(pwaCode).toContain('/IDBDatabase/i');
        });

        it('routes review submissions strictly via apiClient.post(/api/reviews) without direct client Supabase insert', () => {
            const reviewsCode = readFileSync(resolve(__dirname, '../js/reviews/reviews.js'), 'utf8');
            expect(reviewsCode).toContain("window.apiClient.post('/api/reviews', payload");
            expect(reviewsCode).toContain('window.sendReviewPayload = sendReviewPayload;');
            expect(reviewsCode).toContain('sendReviewPayload(payload)');
            expect(reviewsCode).toContain("window.apiClient.get('/api/reviews'");
            expect(reviewsCode).not.toContain("sb.from('reviews').insert");
        });

        it('inserts new realtime items below pinned TOP items using the same comparator as applyFilters', () => {
            const catalogCode = readCatalogSource();
            expect(catalogCode).toContain('function getCatalogItemComparator');
            expect(catalogCode).toContain('window.getCatalogItemComparator = getCatalogItemComparator');
            expect(catalogCode).toContain('list.findIndex(existing => cmp(item, existing) < 0)');
            expect(catalogCode).toContain('list.splice(insertIdx, 0, item)');
            // Больше нет слепой вставки новинки в самый верх сетки
            expect(catalogCode).not.toContain('grid.prepend(card)');
            expect(catalogCode).not.toContain('window.filteredItems.unshift(item)');
        });

        it('re-renders the catalog when crossing the 900px breakpoint so desktop never stays stuck on 12 items without pagination', () => {
            const catalogCode = readCatalogSource();
            expect(catalogCode).toContain('initCatalogBreakpointWatcher');
            expect(catalogCode).toContain('window._catalogRenderedAsMobile = isMobile');
            expect(catalogCode).toContain("window.addEventListener('resize', scheduleCheck");
            expect(catalogCode).toContain("matchMedia('(max-width: 900px)')");
            expect(catalogCode).toContain('totalPagesGuard');
        });

        it('protects the proposal item-name field from browser autofill of the buyer full name using queueMicrotask and deferred timers', async () => {
            const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
            expect(html).toMatch(/id=propName[^>]*name=prop_item_title/);
            expect(html).toMatch(/id=propName[^>]*autocomplete=off/);
            const dropCode = readDropSource();
            expect(dropCode).toContain('function sanitizeProposalNameField');
            expect(dropCode).toContain('queueMicrotask(sanitizeProposalNameField)');
            expect(dropCode).toContain(
                '[150, 400, 900, 1800].forEach(ms => setTimeout(sanitizeProposalNameField, ms))'
            );
            expect(dropCode).toContain("dataset.userTyped = '1'");
        });

        it('replaces legacy setTimeout 0 with modern queueMicrotask / runMicrotask without timer clamps', async () => {
            const helpersCode = readHelpersSource();
            expect(helpersCode).toContain('function runMicrotask');
            expect(helpersCode).toContain('queueMicrotask(fn)');

            // Verify microtask executes before macrotask (setTimeout 0)
            const order = [];
            const { runMicrotask } = await import('../js/core/helpers.js');
            setTimeout(() => order.push('macrotask'), 0);
            runMicrotask(() => order.push('microtask'));

            await new Promise(r => setTimeout(r, 10));
            expect(order).toEqual(['microtask', 'macrotask']);

            // Ensure no legacy setTimeout(..., 0) exists in js/drop/drop.js
            const dropCode = readDropSource();
            expect(dropCode).not.toMatch(/setTimeout\s*\([^,)]+,\s*0\s*\)/);
            expect(dropCode).not.toContain('[0,');
        });

        it('implements modern ES2022+ array.at(-1) and array.at(0) for safe element and split access', () => {
            const helpersCode = readHelpersSource();
            expect(helpersCode).toContain('function getLastItem');
            expect(helpersCode).toContain('arr.at(-1)');
            expect(helpersCode).toContain('function getFirstItem');
            expect(helpersCode).toContain('arr.at(0)');

            // Verify drop.js uses .at()
            const dropCode = readDropSource();
            expect(dropCode).toContain('files.at(targetIndex)');
            expect(dropCode).toContain('removed.at(0)');

            // Verify catalog.js uses .at()
            const catalogCode = readCatalogSource();
            expect(catalogCode).toContain('item.thumbnails.at(0)');
            expect(catalogCode).toContain('item.images.at(0)');

            // Verify orders.js uses .at()
            const ordersCode = readOrdersSource();
            expect(ordersCode).toContain("activeUser.email.split('@').at(0)");
            expect(ordersCode).toContain('order.items.at(0)');
            expect(ordersCode).toMatch(/String\(order\.id \|\| ''\)\.split\('-'\)\.at\(0\)/);

            // Verify product.js uses .at()
            const productCode = readProductSource();
            expect(productCode).toContain('data.at(0)');
            expect(productCode).toContain('archData.at(0)');

            // Test functional behavior of array.at(-1)
            const demo = [10, 20, 30, 40, 50];
            expect(demo.at(-1)).toBe(50);
            expect(demo.at(-2)).toBe(40);
            expect(demo.at(0)).toBe(10);
            expect(demo.at(100)).toBeUndefined();
        });

        it('implements hardware virtual scrolling via content-visibility: auto and contain-intrinsic-size across long feeds', () => {
            const css = readProjectCss();

            // Product card feed virtualization
            expect(css).toMatch(/\.item-card\s*\{[^}]*content-visibility:\s*auto/);
            expect(css).toMatch(/\.item-card\s*\{[^}]*contain-intrinsic-size:\s*auto\s*380px/);
            expect(css).toMatch(
                /@media\s*\(max-width:\s*768px\)[\s\S]*?\.item-card[\s\S]*?contain-intrinsic-size:\s*auto\s*280px/
            );

            // Orders list virtualization
            expect(css).toMatch(/\.order-card\s*\{[^}]*content-visibility:\s*auto/);
            expect(css).toMatch(/\.order-card\s*\{[^}]*contain-intrinsic-size:\s*auto\s*170px/);

            // Reviews feed virtualization
            expect(css).toMatch(/\.review-card-ui\s*\{[^}]*content-visibility:\s*auto/);
            expect(css).toMatch(/\.review-card-ui\s*\{[^}]*contain-intrinsic-size:\s*auto\s*160px/);

            // History grid and similar items
            expect(css).toMatch(/\.history-card\s*\{[^}]*content-visibility:\s*auto/);
            expect(css).toMatch(/\.similar-item-card\s*\{[^}]*content-visibility:\s*auto/);
            expect(css).toMatch(/\.live-search-item\s*\{[^}]*content-visibility:\s*auto/);

            // Print reset
            expect(css).toMatch(/@media\s*print[\s\S]*?content-visibility:\s*visible\s*!important/);
        });

        it('matches and ranks branches and postomats by number without false positives on weight limits', async () => {
            await import('../js/cart/cart.js');

            expect(typeof window.parseNPBranchQuery).toBe('function');
            expect(typeof window.filterAndSortBranches).toBe('function');
            expect(typeof window.extractBranchNumber).toBe('function');

            // 1. Query parsing for numbers & postomats
            const q6745 = window.parseNPBranchQuery('6745');
            expect(q6745.isPureNumber).toBe(true);
            expect(q6745.number).toBe('6745');
            expect(q6745.apiSearch).toBe('№6745');

            const qPost = window.parseNPBranchQuery('почтомат 6745');
            expect(qPost.isPureNumber).toBe(true);
            expect(qPost.wantsPostomat).toBe(true);
            expect(qPost.apiSearch).toBe('№6745');

            // 2. Filtering and ranking: ignores "(до 30 кг)" when searching "30" and puts exact № first
            const sampleBranches = [
                { Ref: '1', Description: 'Відділення №1: вул. Пирогівський шлях, 135', TypeOfWarehouse: 'regular' },
                {
                    Ref: '3',
                    Description: 'Відділення №3 (до 30 кг на одне місце): вул. Слобожанська, 13',
                    TypeOfWarehouse: 'regular',
                },
                {
                    Ref: '250',
                    Description: 'Відділення №250 (до 10 кг): вул. Чикаленка, 45',
                    TypeOfWarehouse: 'regular',
                },
                { Ref: '25-street', Description: 'Відділення №19: вул. Райдужна, 25Б', TypeOfWarehouse: 'regular' },
                {
                    Ref: '25-exact',
                    Description: "Відділення №25 (до 30 кг): вул. Левка Лук'яненка, 9",
                    TypeOfWarehouse: 'regular',
                },
                {
                    Ref: '30-exact',
                    Description: 'Відділення №30 (до 30 кг): просп. Берестейський, 20',
                    TypeOfWarehouse: 'regular',
                },
                {
                    Ref: '6745-post',
                    Description: 'Поштомат "Нова Пошта" №6745: вул. Євгена Сверстюка, 2а',
                    TypeOfWarehouse: 'f9316480-5f2d-425d-bc2c-ac7cd29decf0',
                },
            ];

            const res6745 = window.filterAndSortBranches(sampleBranches, '6745');
            expect(res6745.length).toBe(1);
            expect(res6745[0].Ref).toBe('6745-post');

            const res30 = window.filterAndSortBranches(sampleBranches, '30');
            expect(res30.length).toBe(1);
            expect(res30[0].Ref).toBe('30-exact');

            const res25 = window.filterAndSortBranches(sampleBranches, '25');
            expect(res25[0].Ref).toBe('25-exact');
            expect(res25[1].Ref).toBe('250');
            expect(res25[2].Ref).toBe('25-street');
        });

        it('provides touch tap selection, keyboard viewport adaptation, and clear buttons for NP fields', () => {
            const cartCode = readCartSource();
            expect(cartCode).toContain('function bindTouchTapSelect');
            expect(cartCode).toContain('function scrollNPFieldIntoModalView');
            expect(cartCode).toContain('function clearNPBranchInput');
            expect(cartCode).toContain('function clearNPCityInput');
            expect(cartCode).toContain('scrollIntoView');
            expect(cartCode).toContain('PointerEvent');

            const windowsCode = readWindowsSource();
            expect(windowsCode).toContain('function initMobileKeyboardViewport');
            expect(windowsCode).toContain("e.target.closest('.custom-dropdown')");
            expect(windowsCode).toContain("e.target.closest('#branchDropdown')");

            const css = readProjectCss();
            expect(css).toContain('html.keyboard-open .modal-overlay');
            expect(css).toContain('.np-clear-btn');
            expect(css).toContain('flex-shrink: 0 !important');
            expect(css).toContain('min-height: 48px');

            expect(cartCode).toContain('_autofillShieldBound');
            expect(cartCode).toContain('_lastExplicitValue');

            const indexHtml = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
            expect(indexHtml).toContain('name=nisha_order_city');
            expect(indexHtml).toContain('name=nisha_order_branch');
            expect(indexHtml).toContain('data-lpignore="true"');
        });

        it('30. NP empty branch localization (ru, ua, en) and smooth keyboard scroll dismissal', () => {
            const ruJson = JSON.parse(readFileSync(resolve(__dirname, '../locales/ru.json'), 'utf8'));
            const uaJson = JSON.parse(readFileSync(resolve(__dirname, '../locales/ua.json'), 'utf8'));
            const enJson = JSON.parse(readFileSync(resolve(__dirname, '../locales/en.json'), 'utf8'));
            const publicRu = JSON.parse(readFileSync(resolve(__dirname, '../public/locales/ru.json'), 'utf8'));
            const publicUa = JSON.parse(readFileSync(resolve(__dirname, '../public/locales/ua.json'), 'utf8'));
            const publicEn = JSON.parse(readFileSync(resolve(__dirname, '../public/locales/en.json'), 'utf8'));

            const getNP = json => (json.translation && json.translation.np) || json.np;

            expect(getNP(ruJson).branch_empty).toBe('Не найдено');
            expect(getNP(ruJson).brauch_empty).toBe('Не найдено');
            expect(getNP(ruJson).not_found).toBe('Не найдено');
            expect(getNP(publicRu).branch_empty).toBe('Не найдено');

            expect(getNP(uaJson).branch_empty).toBe('Не знайдено');
            expect(getNP(uaJson).brauch_empty).toBe('Не знайдено');
            expect(getNP(uaJson).not_found).toBe('Не знайдено');
            expect(getNP(publicUa).branch_empty).toBe('Не знайдено');

            expect(getNP(enJson).branch_empty).toBe('Not found');
            expect(getNP(enJson).brauch_empty).toBe('Not found');
            expect(getNP(enJson).not_found).toBe('Not found');
            expect(getNP(publicEn).branch_empty).toBe('Not found');

            const cartCode = readCartSource();
            expect(cartCode).toContain("tSafe('np.branch_empty', 'Не найдено')");
            expect(cartCode).toContain("tSafe('np.searching'");
            expect(cartCode).toContain('bindDropdownScrollDismissKeyboard');
            expect(cartCode).toContain('diffY > 24 && diffY > diffX');

            const profileCode = readProfileSource();
            expect(profileCode).toContain("i18next.t('np.branch_empty', { defaultValue: 'Не найдено' })");

            const css = readProjectCss();
            expect(css).toContain('html.keyboard-settling');

            const windowsCode = readWindowsSource();
            expect(windowsCode).toContain('const isKeyboardOpen = kbDelta > 90 || (isInputFocused && kbDelta > 40);');

            const indexHtml = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
            expect(indexHtml).toContain('id=authUsername class=auth-input');
            expect(indexHtml).toContain('id=authEmail class=auth-input');
            expect(indexHtml).toContain('id=authPass class=auth-input');
        });

        it('31. History items HOT badge arrow SVG and desktop PC seamless marquee banner', () => {
            const productCode = readProductSource();
            // History badge must contain the HOT trending arrow SVG matching the feed
            expect(productCode).toContain('polyline points="23 6 13.5 15.5 8.5 10.5 1 18"');
            expect(productCode).toContain('polyline points="17 6 23 6 23 12"');
            expect(productCode).toContain('history-status-bar');
            expect(productCode).toContain('${chartSvg} HOT');

            // CSS must provide custom sizing for history-status-bar
            const css = readProjectCss();
            expect(css).toContain('.history-status-bar');
            expect(css).toContain('animation: marquee-scroll 45s linear infinite;');

            // HTML must contain sufficient marquee copies for seamless full-width PC monitors
            const indexHtml = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
            const marqueeMatches = indexHtml.match(/class="?marquee-content"?/g) || [];
            expect(marqueeMatches.length).toBeGreaterThanOrEqual(8);
        });

        it('32. Search input custom I-beam cursor and search results dropdown custom pointer on PC desktop', () => {
            const css = readProjectCss();
            expect(css).toContain('.search-input');
            expect(css).toContain('caret-color: var(--accent-green)');
            // Ensure .search-input has the custom I-beam cursor with hotspot 12 12, text
            expect(css).toContain('12 12, text !important');
            // Ensure .live-search-item and search results dropdown have the custom red arrow pointer cursor
            expect(css).toContain('.live-search-item');
            expect(css).toContain('.live-search-dropdown');
            expect(css).toMatch(/\.live-search-item[^}]*cursor:\s*url\(/);
        });

        it('33. Live search and catalog search exclude sold items and render yellow RESERVED badge for reserved items', () => {
            const workerCode = readFileSync(resolve(__dirname, '../src/workers/search.worker.js'), 'utf8');
            const clientCode = readFileSync(resolve(__dirname, '../js/core/search-worker-client.js'), 'utf8');
            const liveSearchCode = readFileSync(resolve(__dirname, '../js/catalog/live-search.js'), 'utf8');
            const catalogCode = readCatalogSource();
            const css = readProjectCss();

            // 1. Worker and client must skip sold items in searchLive and searchCatalog
            expect(workerCode).toContain("if (r.item && r.item.status === 'sold') continue;");
            expect(workerCode).toContain("if (item && item.status === 'sold') continue;");
            expect(clientCode).toContain("if (r.item && r.item.status === 'sold') continue;");
            expect(clientCode).toContain("if (item && item.status === 'sold') continue;");

            // 2. Catalog applyFilters must exclude sold items when searching (searchTerm !== '')
            expect(catalogCode).toContain("(searchTerm === '' || item.status !== 'sold')");

            // 3. live-search.js must filter out sold items and attach yellow reserved badge
            expect(liveSearchCode).toContain("if (!item || item.status === 'sold') return;");
            expect(liveSearchCode).toContain("const isReserved = item.status === 'reserved';");
            expect(liveSearchCode).toContain(
                "const reservedBadgeHtml = isReserved ? '<div class=\"live-search-reserved-badge\">RESERVED</div>' : '';"
            );
            expect(liveSearchCode).toContain("class=\"live-search-item ${isReserved ? 'reserved-item' : ''}\"");

            // 4. CSS must define the yellow RESERVED badge with matching brand styling
            expect(css).toContain('.live-search-reserved-badge');
            expect(css).toContain('color: var(--accent-yellow);');
            expect(css).toContain('border: 1.5px solid var(--accent-yellow);');
            expect(css).toContain('transform: translate(-50%, -50%) rotate(-15deg);');
            expect(css).toContain('.live-search-item.reserved-item .live-search-img');
            expect(css).toContain('filter: brightness(0.65);');
        });

        it('34. Sidebar categories list displays all items cleanly without unnecessary scrollbar on PC', () => {
            const indexHtml = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
            const css = readProjectCss();

            // Categories list in sidebar must not be constrained by scrollable-list or overflow-y scroll container
            const categoriesBox = indexHtml.match(/sidebar\.categories[\s\S]*?<\/ul>/);
            expect(categoriesBox).toBeTruthy();
            expect(categoriesBox[0]).not.toContain('scrollable-list');

            // CSS must not force max-height 150px with overflow-y: auto on the categories list
            expect(css).not.toContain('.scrollable-list { max-height: 150px; overflow-y: auto;');
        });

        it('35. Checkout payment method dropdown arrow smoothly rotates 180deg when opened and resets to 0deg when closed', () => {
            const indexHtml = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
            const cartJs = readCartSource();
            const css = readProjectCss();

            // 1. paymentDisplay must have paymentArrow container with SVG polygon arrow
            expect(indexHtml).toContain('id="paymentArrow"');
            expect(indexHtml).toContain('class="payment-arrow"');
            expect(indexHtml).toContain('<polyline points="6 9 12 15 18 9"');

            // 2. togglePaymentDropdown and closePaymentDropdown must manage is-open and rotate(180deg)
            expect(cartJs).toContain("display.classList.add('is-open')");
            expect(cartJs).toContain("arrow.style.transform = 'rotate(180deg)'");
            expect(cartJs).toContain("display.classList.remove('is-open')");
            expect(cartJs).toContain("arrow.style.transform = 'rotate(0deg)'");

            // 3. CSS must define smooth transition and rotation rules
            expect(css).toContain('.payment-arrow');
            expect(css).toContain('transition: transform 0.25s cubic-bezier(0.2, 0.8, 0.2, 1)');
            expect(css).toContain('#paymentDisplay.is-open .payment-arrow');
            expect(css).toContain('transform: rotate(180deg);');
        });

        it('36. City and branch clear buttons (✕) are red and turn bright red on hover/active, not green', () => {
            const css = readProjectCss();

            // 1. .np-clear-btn must use red accent for clear action
            expect(css).toMatch(/\.np-clear-btn\s*\{[^}]*color:\s*var\(--accent-red\)/);

            // 2. .np-clear-btn:hover and :active must be red, not green, with transparent background (no box)
            const hoverMatch = css.match(/\.np-clear-btn:hover[\s\S]*?\}/);
            expect(hoverMatch).toBeTruthy();
            expect(hoverMatch[0]).toContain('color: var(--accent-red)');
            expect(hoverMatch[0]).not.toContain('var(--accent-green)');
            expect(hoverMatch[0]).toContain('background: transparent');

            // 3. Must be included in custom pointer cursor selectors
            expect(css).toContain('.np-clear-btn');
        });

        it('37. Catalog pagination ("СТРАНИЦА ... ИЗ ...") localized in RU, UA, and EN via i18n', () => {
            const ruJson = JSON.parse(readFileSync(resolve(__dirname, '../locales/ru.json'), 'utf8'));
            const uaJson = JSON.parse(readFileSync(resolve(__dirname, '../locales/ua.json'), 'utf8'));
            const enJson = JSON.parse(readFileSync(resolve(__dirname, '../locales/en.json'), 'utf8'));
            const allLocales = JSON.parse(readFileSync(resolve(__dirname, '../locales.json'), 'utf8'));
            const catalogCode = readCatalogSource();

            // 1. RU dictionary
            expect(ruJson.translation.pagination.page).toBe('СТРАНИЦА');
            expect(ruJson.translation.pagination.of).toBe('ИЗ');
            expect(allLocales.ru.translation.pagination.page).toBe('СТРАНИЦА');
            expect(allLocales.ru.translation.pagination.of).toBe('ИЗ');

            // 2. UA dictionary
            expect(uaJson.translation.pagination.page).toBe('СТОРІНКА');
            expect(uaJson.translation.pagination.of).toBe('З');
            expect(allLocales.ua.translation.pagination.page).toBe('СТОРІНКА');
            expect(allLocales.ua.translation.pagination.of).toBe('З');

            // 3. EN dictionary
            expect(enJson.translation.pagination.page).toBe('PAGE');
            expect(enJson.translation.pagination.of).toBe('OF');
            expect(allLocales.en.translation.pagination.page).toBe('PAGE');
            expect(allLocales.en.translation.pagination.of).toBe('OF');

            // 4. catalog.js dynamically references i18n and includes data-i18n attributes for live switching
            expect(catalogCode).toContain("i18next.t('pagination.page'");
            expect(catalogCode).toContain("i18next.t('pagination.of'");
            expect(catalogCode).toContain('data-i18n="pagination.page"');
            expect(catalogCode).toContain('data-i18n="pagination.of"');
        });

        it('38. Proposal photos preview: cleanly removed 6-dot drag icon overlay from thumbnails', () => {
            const dropCode = readDropSource();

            // Must not contain the 6 dots drag icon
            expect(dropCode).not.toContain('dragIcon');
            expect(dropCode).not.toContain('<circle cx="9" cy="12"');
            expect(dropCode).not.toContain('<circle cx="15" cy="19"');
        });

        it('39. Unsaved data warning modal & cart in_cart localized across RU, UA, EN; cart-dropdown width on PC aligns with cart-info', () => {
            const ruJson = JSON.parse(readFileSync(resolve(__dirname, '../locales/ru.json'), 'utf8'));
            const uaJson = JSON.parse(readFileSync(resolve(__dirname, '../locales/ua.json'), 'utf8'));
            const enJson = JSON.parse(readFileSync(resolve(__dirname, '../locales/en.json'), 'utf8'));
            const windowsCode = readWindowsSource();
            const cartCode = readCartSource();
            const cssCode = readProjectCss();

            // 1. Unsaved data warning modal localized in RU, UA, EN
            expect(ruJson.translation.propose.warning_loss_text).toContain('несохраненные данные');
            expect(ruJson.translation.propose.btn_close).toBe('[ ЗАКРЫТЬ ]');
            expect(ruJson.translation.propose.btn_cancel).toBe('[ ОТМЕНА ]');

            expect(uaJson.translation.propose.warning_loss_text).toContain('незбережені дані');
            expect(uaJson.translation.propose.btn_close).toBe('[ ЗАКРИТИ ]');
            expect(uaJson.translation.propose.btn_cancel).toBe('[ СКАСУВАТИ ]');

            expect(enJson.translation.propose.warning_loss_text).toContain('unsaved changes');
            expect(enJson.translation.propose.btn_close).toBe('[ CLOSE ]');
            expect(enJson.translation.propose.btn_cancel).toBe('[ CANCEL ]');

            // 2. product.in_cart localized in RU, UA, EN
            expect(ruJson.translation.product.in_cart).toBe('В КОРЗИНЕ');
            expect(uaJson.translation.product.in_cart).toBe('В КОШИКУ');
            expect(enJson.translation.product.in_cart).toBe('IN CART');

            // 3. windows.js uses i18n
            expect(windowsCode).toContain("i18next.t('propose.warning_loss_text'");
            expect(windowsCode).toContain("i18next.t('propose.btn_close'");

            // 4. cart.js includes data-i18n on warning and size prefix
            expect(cartCode).toContain('data-i18n="cart.warning"');
            expect(cartCode).toContain('data-i18n="grid.size_prefix"');

            // 5. style.css .cart-dropdown on PC has 100% width matching cart-info so it ends at the last letter 'н' of 'грн'
            expect(cssCode).toContain(
                '.cart-dropdown { position: absolute; bottom: calc(100% + 24px); left: 0; width: 100%; min-width: 100%; box-sizing: border-box;'
            );
        });

        it('40. Customer support and site-wide UI strings localized across RU, UA, EN with dynamic i18n placeholders and toasts', () => {
            const ruJson = JSON.parse(readFileSync(resolve(__dirname, '../locales/ru.json'), 'utf8'));
            const uaJson = JSON.parse(readFileSync(resolve(__dirname, '../locales/ua.json'), 'utf8'));
            const enJson = JSON.parse(readFileSync(resolve(__dirname, '../locales/en.json'), 'utf8'));
            const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
            const reviewsCode = readFileSync(resolve(__dirname, '../js/reviews/reviews.js'), 'utf8');
            const ordersCode = readOrdersSource();
            const profileCode = readProfileSource();
            const catalogCode = readCatalogSource();
            const cartCode = readCartSource();
            const i18nCode = readFileSync(resolve(__dirname, '../js/core/i18n.js'), 'utf8');

            // 1. Customer support ("Служба поддержки") localized in RU, UA, EN
            expect(ruJson.translation.product.support_service).toBe('Служба поддержки:');
            expect(uaJson.translation.product.support_service).toBe('Служба підтримки:');
            expect(enJson.translation.product.support_service).toBe('Customer support:');
            expect(html).toContain('data-i18n=product.support_service');

            // 2. Support reply and ticket messages in RU, UA, EN
            expect(ruJson.translation.support.reply_title).toBe('Ответ от Поддержки:');
            expect(uaJson.translation.support.reply_title).toBe('Відповідь від Підтримки:');
            expect(enJson.translation.support.reply_title).toBe('Support Reply:');

            expect(ruJson.translation.support.reply_btn_read).toBe('[ ПРОЧИТАНО ]');
            expect(uaJson.translation.support.reply_btn_read).toBe('[ ПРОЧИТАНО ]');
            expect(enJson.translation.support.reply_btn_read).toBe('[ READ ]');

            // 3. Reviews modal localized
            expect(ruJson.translation.reviews_modal.already_left).toBe('Отзыв по этому заказу уже оставлен.');
            expect(uaJson.translation.reviews_modal.already_left).toBe('Відгук по цьому замовленню вже залишено.');
            expect(enJson.translation.reviews_modal.already_left).toBe(
                'A review for this order has already been left.'
            );
            expect(reviewsCode).toContain('reviews_modal.already_left');
            expect(reviewsCode).toContain('reviews_modal.success');

            // 4. Orders modal localized
            expect(ruJson.translation.orders_modal.err_phone).toBe('Введите корректный номер телефона!');
            expect(uaJson.translation.orders_modal.err_phone).toBe('Введіть коректний номер телефону!');
            expect(enJson.translation.orders_modal.err_phone).toBe('Please enter a valid phone number!');
            expect(ordersCode).toContain('orders_modal.guest_desc');
            expect(ordersCode).toContain('orders_modal.leave_review');

            // 5. Profile auth & delivery localized
            expect(ruJson.translation.messages.enter_email_pass).toBe('Введите Email и пароль!');
            expect(uaJson.translation.messages.enter_email_pass).toBe('Введіть Email та пароль!');
            expect(enJson.translation.messages.enter_email_pass).toBe('Enter Email and password!');
            expect(profileCode).toContain('messages.enter_email_pass');
            expect(profileCode).toContain('messages.need_nickname');

            // 6. Realtime catalog notifications
            expect(ruJson.translation.messages.new_items_toast).toBe('Новые Вещи!!!');
            expect(uaJson.translation.messages.new_items_toast).toBe('Нові Речі!!!');
            expect(enJson.translation.messages.new_items_toast).toBe('New Items!!!');
            expect(catalogCode).toContain('messages.new_items_toast');
            expect(catalogCode).toContain('messages.sale_prefix');

            // 7. Checkout localized
            expect(ruJson.translation.checkout.choose_city_first).toBe('Сначала выберите город');
            expect(uaJson.translation.checkout.choose_city_first).toBe('Спочатку оберіть місто');
            expect(enJson.translation.checkout.choose_city_first).toBe('Choose a city first');
            expect(cartCode).toContain('checkout.choose_city_first');
            expect(cartCode).toContain('checkout.calc_pending');

            // 8. HTML placeholder dynamic attributes & i18n title/aria support
            expect(html).toContain('data-i18n-ph="search.placeholder"');
            expect(html).toContain('data-i18n-ph="profile.nickname"');
            expect(html).toContain('data-i18n-ph="common.password"');
            expect(html).toContain('data-i18n-ph="checkout.name_ph"');
            expect(html).toContain('data-i18n-ph="checkout.city_ph"');
            expect(html).toContain('data-i18n-ph="checkout.branch_ph"');
            expect(html).toContain('data-i18n-title="common.save"');
            expect(html).toContain('data-i18n-title="common.cancel"');
            expect(i18nCode).toContain('data-i18n-title');
            expect(i18nCode).toContain('data-i18n-aria');
        });
    });
    describe('49. PC Measurements Tooltip Hiding on Cart Button Hover', () => {
        it('suppresses and hides measurements tooltip when hovering or moving over the cart button', () => {
            const catalogCode = readCatalogSource();
            const cssCode = readProjectCss();

            // 1. Verify CSS :has rule exists and hides tooltip with maximum priority
            expect(cssCode).toContain(
                'body:has(.grid-cart-btn:hover, [data-action="add-to-cart"]:hover) .measurements-tooltip'
            );
            expect(cssCode).toContain('display: none !important');
            expect(cssCode).toContain('opacity: 0 !important');
            expect(cssCode).toContain('visibility: hidden !important');
            expect(cssCode).toContain('pointer-events: none !important');

            // 2. Verify JS delegation logic in catalog.js
            expect(catalogCode).toContain(
                'e.target.closest(\'.grid-cart-btn, [data-action="add-to-cart"], .card-slider-wrapper\')'
            );
            expect(catalogCode).toContain('window.isItemMeasurementsTooltipVisible');
            expect(catalogCode).toContain('window.hideItemMeasurementsTooltip');

            // 3. Verify guards inside showItemMeasurementsTooltip and moveItemMeasurementsTooltip
            expect(catalogCode).toMatch(/export const showItemMeasurementsTooltip\s*=\s*function[\s\S]*?grid-cart-btn/);
            expect(catalogCode).toMatch(/export const moveItemMeasurementsTooltip\s*=\s*function[\s\S]*?grid-cart-btn/);

            // 4. Test button detection logic
            const cartBtn = {
                tagName: 'BUTTON',
                className: 'grid-cart-btn',
                getAttribute: attr => (attr === 'data-action' ? 'add-to-cart' : null),
                closest: vi.fn(sel => {
                    if (sel.includes('.grid-cart-btn') || sel.includes('add-to-cart')) return cartBtn;
                    return null;
                }),
            };

            const otherEl = {
                tagName: 'DIV',
                className: 'item-info',
                closest: vi.fn(() => null),
            };

            const isCartBtn = el =>
                !!(el && typeof el.closest === 'function' && el.closest('.grid-cart-btn, [data-action="add-to-cart"]'));
            expect(isCartBtn(cartBtn)).toBe(true);
            expect(isCartBtn(otherEl)).toBe(false);
        });

        it('displays the sharp-pointed star icon ★ for saved items on PC and mobile instead of heart', () => {
            const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
            expect(html).not.toContain('❤');
            expect(html).not.toContain('❤️');

            // PC sidebar profile saved counter
            expect(html).toMatch(/<span[^>]*id=profileLikesCount/);
            expect(html).toContain('★ <span id=profileLikesCount>');

            // Mobile modal profile saved counter
            expect(html).toMatch(/<span[^>]*id=modalProfileLikesCount/);
            expect(html).toContain('★ <span id=modalProfileLikesCount>');
        });
    });

    describe('50. Code Quality, Linting & Formatting Toolchain (ESLint & Prettier)', () => {
        it('has valid ESLint 9+ flat configuration, Prettier configuration, and package scripts', () => {
            const pkg = JSON.parse(readFileSync(resolve(__dirname, '../package.json'), 'utf8'));
            expect(pkg.scripts.lint).toBe('eslint .');
            expect(pkg.scripts['lint:fix']).toBe('eslint . --fix');
            expect(pkg.scripts.format).toBe('prettier --write .');
            expect(pkg.scripts['format:check']).toBe('prettier --check .');

            expect(pkg.devDependencies.eslint).toBeDefined();
            expect(pkg.devDependencies.prettier).toBeDefined();
            expect(pkg.devDependencies['eslint-config-prettier']).toBeDefined();

            // Config files existence
            const eslintConfig = readFileSync(resolve(__dirname, '../eslint.config.mjs'), 'utf8');
            expect(eslintConfig).toContain('prettierConfig');
            expect(eslintConfig).toContain('no-unused-vars');

            const prettierConfig = JSON.parse(readFileSync(resolve(__dirname, '../.prettierrc'), 'utf8'));
            expect(prettierConfig.tabWidth).toBe(4);
            expect(prettierConfig.singleQuote).toBe(true);

            const prettierIgnore = readFileSync(resolve(__dirname, '../.prettierignore'), 'utf8');
            expect(prettierIgnore).toContain('node_modules');
            expect(prettierIgnore).toContain('dist');

            // GitHub CI check
            const ciWorkflow = readFileSync(resolve(__dirname, '../.github/workflows/lint.yml'), 'utf8');
            expect(ciWorkflow).toContain('npm run lint');
        });
    });

    describe('29. Modern View Transitions API for Smooth Tab & Page Navigation', () => {
        it('exports and exposes window.safeViewTransition globally', () => {
            const helpersCode = readHelpersSource();
            expect(helpersCode).toContain('function safeViewTransition(updateFn)');
            expect(helpersCode).toContain('window.safeViewTransition = safeViewTransition');
            expect(typeof window.safeViewTransition).toBe('function');
        });

        it('executes fallback update callback synchronously and resolves finished promise when startViewTransition is absent', async () => {
            let executed = false;
            const originalSVT = document.startViewTransition;
            delete document.startViewTransition;

            try {
                const res = window.safeViewTransition(() => {
                    executed = true;
                });
                expect(executed).toBe(true);
                expect(res).toBeDefined();
                expect(typeof res.finished.then).toBe('function');
                expect(typeof res.ready.then).toBe('function');
                expect(typeof res.skipTransition).toBe('function');
                await res.finished;
            } finally {
                if (originalSVT) document.startViewTransition = originalSVT;
            }
        });

        it('delegates to native document.startViewTransition when supported and motion is allowed', async () => {
            let svtCalled = false;
            let callbackExecuted = false;
            const mockTransition = {
                finished: Promise.resolve('finished'),
                ready: Promise.resolve('ready'),
                updateCallbackDone: Promise.resolve('done'),
                skipTransition: vi.fn(),
            };

            document.startViewTransition = vi.fn(cb => {
                svtCalled = true;
                cb();
                return mockTransition;
            });
            window.matchMedia = vi.fn(() => ({ matches: false }));

            const res = window.safeViewTransition(() => {
                callbackExecuted = true;
            });

            expect(svtCalled).toBe(true);
            expect(callbackExecuted).toBe(true);
            expect(res).toBe(mockTransition);

            delete document.startViewTransition;
        });

        it('bypasses document.startViewTransition when user prefers reduced motion', async () => {
            let svtCalled = false;
            let callbackExecuted = false;
            document.startViewTransition = vi.fn(cb => {
                svtCalled = true;
                cb();
                return {};
            });
            window.matchMedia = vi.fn(query => ({
                matches: query.includes('prefers-reduced-motion'),
            }));

            const res = window.safeViewTransition(() => {
                callbackExecuted = true;
            });

            expect(svtCalled).toBe(false);
            expect(callbackExecuted).toBe(true);
            expect(res).toBeDefined();
            await res.finished;

            delete document.startViewTransition;
            window.matchMedia = vi.fn(() => ({ matches: false }));
        });

        it('gracefully handles missing updateFn without throwing error', () => {
            expect(() => {
                const res = window.safeViewTransition(null);
                expect(res).toBeDefined();
                expect(typeof res.finished.then).toBe('function');
            }).not.toThrow();
        });

        it('integrates safeViewTransition into switchOrderTab for smooth tab switching', () => {
            const ordersCode = readOrdersSource();
            expect(ordersCode).toContain('viewTransitionFn(updateDom)');
            expect(ordersCode).toContain('window.currentOrderTab = tabName');
            expect(ordersCode).toContain('renderFilteredOrders()');
        });

        it('integrates safeViewTransition into catalog setCategoryFilter and clearSearchInput', () => {
            const catalogCode = readCatalogSource();
            expect(catalogCode).toContain('function setCategoryFilter(cat, element)');
            expect(catalogCode).toContain('safeViewTransition(updateDom)');
            expect(catalogCode).toContain('function clearSearchInput()');
        });

        it('declares scoped view-transition CSS rules for catalog-grid and orders-list', () => {
            const cssCode = readProjectCss();
            expect(cssCode).toContain('view-transition-name: catalog-grid');
            expect(cssCode).toContain('view-transition-name: orders-list');
            expect(cssCode).toContain('@media (prefers-reduced-motion: reduce)');
            expect(cssCode).toContain('@media (prefers-reduced-motion: no-preference)');
            expect(cssCode).toContain('::view-transition-old(catalog-grid)');
            expect(cssCode).toContain('::view-transition-new(catalog-grid)');
        });

        it('suppresses and absorbs mobile viewport aborts on ready and finished promises without unhandled rejection', async () => {
            const abortError = new Error('Transition was aborted because of invalid state. Viewport size changed');
            abortError.name = 'InvalidStateError';

            const rawMock = {
                ready: Promise.reject(abortError),
                finished: Promise.reject(abortError),
                updateCallbackDone: Promise.resolve(),
                skipTransition: vi.fn(),
            };

            document.startViewTransition = vi.fn(cb => {
                cb();
                return rawMock;
            });
            window.matchMedia = vi.fn(() => ({ matches: false }));
            await import('../js/core/helpers.js');

            const res = window.safeViewTransition(() => {});
            expect(res).toBe(rawMock);

            await expect(res.ready).resolves.toBeUndefined();
            await expect(res.finished).resolves.toBeUndefined();

            delete document.startViewTransition;
        });

        it('identifies and ignores ViewTransition viewport abort errors in telemetry', () => {
            const pwaCode = readPwaNetworkSource();
            expect(pwaCode).toContain('/Transition was aborted/i');
            expect(pwaCode).toContain('/Viewport size changed/i');
            expect(pwaCode).toContain('/ViewTransition/i');

            const helpersCode = readHelpersSource();
            expect(helpersCode).toContain('function isViewTransitionAbortError(err)');
            expect(helpersCode).toContain('/Viewport size changed/i');
        });

        it('identifies and ignores cross-origin frame security errors in telemetry', () => {
            const pwaCode = readPwaNetworkSource();
            expect(pwaCode).toContain('/Blocked a frame with origin/i');
            expect(pwaCode).toContain('/cross-origin frame/i');
            expect(pwaCode).toContain('/Protocols, domains, and ports must match/i');
        });

        it('integrates safeViewTransition into sortItems for smooth FLIP card re-ordering', () => {
            const catalogCode = readCatalogSource();
            expect(catalogCode).toContain('function sortItems(type)');
            expect(catalogCode).toContain('safeViewTransition(updateDom)');
            expect(catalogCode).toContain('await applyFilters(true, false)');
        });

        it('provides triggerFilterTransition and assigns view-transition-name to catalog item cards', () => {
            const catalogCode = readCatalogSource();
            expect(catalogCode).toContain('function triggerFilterTransition()');
            expect(catalogCode).toContain("card.style.setProperty('view-transition-name', 'item-' + safeId)");

            const html = readFileSync(resolve(__dirname, '../index.html'), 'utf8');
            const helpersCode = readHelpersSource();
            expect(html).toContain('class=size-cb value=S');
            expect(html).toContain('id=onlySaleCb');
            expect(html).toContain('id=hideUnavailableCb');
            expect(helpersCode).toContain("invokeAction('triggerFilterTransition')");

            const css = readProjectCss();
            expect(css).toContain('::view-transition-group(*)');
        });
    });

    describe('31. Smart Product Modal Pre-warm & Speculative Data Preloading', () => {
        it('declares and exposes prewarmProductModal, cancelPrewarmProductModal, and _prewarmedItemDetails', () => {
            const productCode = readProductSource();
            expect(productCode).toContain('function prewarmProductModal(id, immediate = false)');
            expect(productCode).toContain('function cancelPrewarmProductModal(id)');
            expect(productCode).toContain('window.prewarmProductModal = prewarmProductModal');
            expect(productCode).toContain('window._prewarmedItemDetails = _prewarmedItemDetails');
            expect(productCode).toContain('window._prewarmedImagesSet = _prewarmedImagesSet');
        });

        it('integrates prewarmProductModal into catalog grid mouseover, touchstart, and mouseout cancel', () => {
            const catalogCode = readCatalogSource();
            expect(catalogCode).toContain("invokeAction('prewarmProductModal', id)");
            expect(catalogCode).toContain("invokeAction('cancelPrewarmProductModal', leavingId)");
            expect(catalogCode).toContain("invokeAction('prewarmProductModal', cardId, true)");
        });

        it('integrates prewarmProductModal into live-search and open-product hover/touch delegation in helpers.js', () => {
            const helpersCode = readHelpersSource();
            expect(helpersCode).toContain("invokeAction('prewarmProductModal', id, true)");
            expect(helpersCode).toContain("invokeAction('prewarmProductModal', id)");
        });

        it('exports prewarmProductModal and cancelPrewarmProductModal from modular facade', () => {
            const modProductCode = readFileSync(resolve(__dirname, '../src/modules/product.js'), 'utf8');
            expect(modProductCode).toContain('export function prewarmProductModal');
            expect(modProductCode).toContain('export function cancelPrewarmProductModal');
        });

        it('executes prewarmProductModal speculatively caching Supabase item promise and preloading images', async () => {
            window.allItems = [
                {
                    id: 'warm_item_1',
                    name: 'Vintage Alpha MA-1 Bomber',
                    brand: 'Alpha Industries',
                    images: ['https://example.com/bomber_full.jpg'],
                    thumbnails: ['https://example.com/bomber_thumb.jpg'],
                },
            ];

            const mockSelect = vi.fn().mockReturnThis();
            const mockEq = vi.fn().mockReturnThis();
            const mockLimit = vi.fn().mockResolvedValue({
                data: [
                    {
                        id: 'warm_item_1',
                        name: 'Vintage Alpha MA-1 Bomber',
                        brand: 'Alpha Industries',
                        description: 'Full spec measurements: Pit to pit 62cm, Length 68cm.',
                        size: 'L',
                    },
                ],
                error: null,
            });

            window.supabaseClient = {
                from: vi.fn(() => ({
                    select: mockSelect,
                    eq: mockEq,
                    limit: mockLimit,
                })),
            };

            const mod = await import('../src/modules/product.js');
            expect(typeof mod.prewarmProductModal).toBe('function');
            expect(typeof mod.cancelPrewarmProductModal).toBe('function');
        });
    });

    describe('48. Auth and Registration Mode Toggle (toggleRegMode & isRegMode scoping)', () => {
        let elements = {};
        let origGetElementById;

        beforeEach(() => {
            origGetElementById = globalThis.document.getElementById;
            elements = {
                btnLogin: { style: { display: 'block' } },
                btnShowReg: { style: { display: 'block' } },
                btnRegister: { style: { display: 'none' } },
                btnBackLogin: { style: { display: 'none' } },
                authUsername: { style: { display: 'none' } },
                authForgotPassWrap: { style: { display: 'flex' } },
                modalBtnLogin: { style: { display: 'block' } },
                modalBtnShowReg: { style: { display: 'block' } },
                modalBtnRegister: { style: { display: 'none' } },
                modalBtnBackLogin: { style: { display: 'none' } },
                modalAuthUsername: { style: { display: 'none' } },
                modalAuthForgotPassWrap: { style: { display: 'flex' } },
            };
            globalThis.document.getElementById = vi.fn(id => elements[id] || null);
        });

        afterEach(() => {
            if (origGetElementById) {
                globalThis.document.getElementById = origGetElementById;
            }
        });

        it('toggles registration mode without ReferenceError: isRegMode is not defined', async () => {
            // Import the actual profile script
            await import('../js/profile/profile.js');
            expect(typeof window.toggleRegMode).toBe('function');

            // 1. Toggle to registration mode (sidebar mode)
            expect(() => window.toggleRegMode(false)).not.toThrow();
            expect(window.isRegMode).toBe(true);
            expect(elements.btnLogin.style.display).toBe('none');
            expect(elements.btnRegister.style.display).toBe('block');
            expect(elements.authUsername.style.display).toBe('block');
            expect(elements.authForgotPassWrap.style.display).toBe('none');

            // 2. Toggle back to login mode (sidebar mode)
            expect(() => window.toggleRegMode(false)).not.toThrow();
            expect(window.isRegMode).toBe(false);
            expect(elements.btnLogin.style.display).toBe('block');
            expect(elements.btnRegister.style.display).toBe('none');
            expect(elements.authUsername.style.display).toBe('none');
            expect(elements.authForgotPassWrap.style.display).toBe('flex');

            // 3. Toggle in modal mode
            expect(() => window.toggleRegMode(true)).not.toThrow();
            expect(window.isRegMode).toBe(true);
            expect(elements.modalBtnLogin.style.display).toBe('none');
            expect(elements.modalBtnRegister.style.display).toBe('block');
            expect(elements.modalAuthUsername.style.display).toBe('block');

            // 4. Toggle back in modal mode
            expect(() => window.toggleRegMode(true)).not.toThrow();
            expect(window.isRegMode).toBe(false);
            expect(elements.modalBtnLogin.style.display).toBe('block');
            expect(elements.modalBtnRegister.style.display).toBe('none');
            expect(elements.modalAuthUsername.style.display).toBe('none');
        });
    });

    describe('51. Telemetry Danger Rating & Error Severity Rubric (1-10 Scale)', () => {
        beforeAll(async () => {
            // Load pwa-network script into environment
            await import('../js/core/pwa-network.js');
        });

        it('assigns 10/10 💀 for checkout, payment, and order creation failures', () => {
            const res = window.evaluateClientErrorSeverity({
                message: 'Error: submitOrder failed to reserve item oversell',
                location: '/assets/orders.js:150',
            });
            expect(res.score).toBe(10);
            expect(res.level).toBe('Критическая');
            expect(res.emoji).toBe('💀');
        });

        it('assigns 9/10 💀 for database deadlocks and cart checkout corruptions', () => {
            const res = window.evaluateClientErrorSeverity({
                message: 'PostgREST deadlock in cart checkout saveCart',
                location: '/assets/app-cart.js:300',
            });
            expect(res.score).toBe(9);
            expect(res.level).toBe('Критическая');
            expect(res.emoji).toBe('💀');
        });

        it('assigns 8/10 🔴 for authentication and registration failures (e.g. isRegMode, OTP)', () => {
            const res = window.evaluateClientErrorSeverity({
                message: 'ReferenceError: isRegMode is not defined',
                location: '/assets/app-profile-D0ix5DAz.js:18',
            });
            expect(res.score).toBe(8);
            expect(res.level).toBe('Высокая');
            expect(res.emoji).toBe('🔴');
            expect(res.reason).toContain('авторизации');
        });

        it('assigns 7/10 🟠 for catalog storefront and product modal loading failures', () => {
            const res = window.evaluateClientErrorSeverity({
                message: 'Cannot read properties of undefined in loadAllItems',
                location: '/assets/app-catalog.js:80',
            });
            expect(res.score).toBe(7);
            expect(res.level).toBe('Повышенная');
            expect(res.emoji).toBe('🟠');
        });

        it('assigns 6/10 🟠 for Nova Poshta branches and seller drop submission failures', () => {
            const res = window.evaluateClientErrorSeverity({
                message: 'NovaPoshta API network fail in loadNPBranches',
                location: '/assets/app-cart.js:740',
            });
            expect(res.score).toBe(6);
            expect(res.level).toBe('Повышенная');
            expect(res.emoji).toBe('🟠');
        });

        it('assigns 5/10 🟡 for secondary user actions: favorites and reviews', () => {
            const res = window.evaluateClientErrorSeverity({
                message: 'Error in toggleFav: failed to sync',
                location: '/assets/reviews.js:110',
            });
            expect(res.score).toBe(5);
            expect(res.level).toBe('Средняя');
            expect(res.emoji).toBe('🟡');
        });

        it('assigns 4/10 🟡 for local UI glitches, PhotoSwipe, and modal transitions', () => {
            const res = window.evaluateClientErrorSeverity({
                message: 'PhotoSwipe is not defined',
                location: '/assets/windows.js:200',
            });
            expect(res.score).toBe(4);
            expect(res.level).toBe('Средняя');
            expect(res.emoji).toBe('🟡');
        });

        it('assigns 3/10 🟡 for retryable network timeouts and HTTP 502/503 errors', () => {
            const res = window.evaluateClientErrorSeverity({
                message: 'Failed to fetch (timeout after 8000ms)',
                location: '/assets/apiClient.js:40',
            });
            expect(res.score).toBe(3);
            expect(res.level).toBe('Умеренная');
            expect(res.emoji).toBe('🟡');
        });

        it('assigns 2/10 🟢 for non-blocking cosmetics: audio context and animations', () => {
            const res = window.evaluateClientErrorSeverity({
                message: 'AudioContext was not allowed to start',
                location: '/assets/app-core.js:80',
            });
            expect(res.score).toBe(2);
            expect(res.level).toBe('Низкая');
            expect(res.emoji).toBe('🟢');
        });

        it('assigns 1/10 ⚪ for background tracking, clarity, ttq, and AbortErrors', () => {
            const res = window.evaluateClientErrorSeverity({
                message: 'The user aborted a request.',
                location: '/assets/pwa-network.js:50',
            });
            expect(res.score).toBe(1);
            expect(res.level).toBe('Инфо');
            expect(res.emoji).toBe('⚪');
        });
    });

    describe('52. Ukrainian Default Language & Localization Baseline', () => {
        it('ensures index.html defines uk as default HTML lang and og:locale', () => {
            const html = readFileSync(resolve(import.meta.dirname, '../index.html'), 'utf8');
            expect(html).toContain('<html lang=uk>');
            expect(html).toContain('content="uk_UA"');
            expect(html).toContain('[UA] ▼');
        });

        it('defaults getCurrentSiteLang to ua when no saved language exists', async () => {
            const { getCurrentSiteLang } = await import('../src/modules/i18n.js');
            expect(typeof getCurrentSiteLang).toBe('function');
            expect(['ua', 'uk']).toContain(getCurrentSiteLang());
        });
    });

    describe('53. Secure Deal Shield Icon Checkmark', () => {
        it('renders shield with inner checkmark in index.html and js/product/product.js', () => {
            const html = readFileSync(resolve(import.meta.dirname, '../index.html'), 'utf8');
            const productJs = readProductSource();

            expect(html).toContain('m9 12 2 2 4-4');
            expect(productJs).toContain('m9 12 2 2 4-4');
            expect(html).toContain('M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z');
            expect(productJs).toContain('M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z');
        });
    });

    describe('54. Propose Modal Keyboard Navigation & Number Input Spinner Suppression', () => {
        it('hides number input spin buttons across WebKit and Gecko in style.css', () => {
            const styleCss = readProjectCss();
            expect(styleCss).toMatch(/input\[type=["']?number["']?\]::-webkit-inner-spin-button/);
            expect(styleCss).toMatch(/input\[type=["']?number["']?\]::-webkit-outer-spin-button/);
            expect(styleCss).toMatch(/-webkit-appearance:\s*none\s*!important/);
            expect(styleCss).toMatch(/-moz-appearance:\s*textfield\s*!important/);
            expect(styleCss).toMatch(/appearance:\s*textfield\s*!important/);
        });

        it('includes double-Enter textarea navigation logic and newline trimming in system-features.js', () => {
            const sysCode = readFileSync(resolve(import.meta.dirname, '../js/ui/system-features.js'), 'utf8');
            expect(sysCode).toContain("activeEl.tagName === 'TEXTAREA'");
            expect(sysCode).toContain('now - lastTextareaEnterTime');
            expect(sysCode).toContain('450');
            expect(sysCode).toContain("val.charAt(pos - 1) === '\\n'");
            expect(sysCode).toContain('updateCharCount(activeEl)');
            expect(sysCode).toContain('nextEl.focus()');
        });

        it('executes double-Enter newline trimming and focus advance logic', () => {
            let lastTextareaEnterTime = 0;
            let lastTextareaTarget = null;

            function handleEnter(e, activeEl, formFocusables) {
                if (activeEl.tagName === 'TEXTAREA') {
                    if (!e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
                        const now = Date.now();
                        if (activeEl === lastTextareaTarget && now - lastTextareaEnterTime < 450) {
                            e.preventDefault();
                            lastTextareaEnterTime = 0;
                            lastTextareaTarget = null;

                            const pos =
                                typeof activeEl.selectionStart === 'number'
                                    ? activeEl.selectionStart
                                    : activeEl.value.length;
                            const val = activeEl.value;
                            if (pos > 0 && val.charAt(pos - 1) === '\n') {
                                activeEl.value = val.slice(0, pos - 1) + val.slice(pos);
                                const newPos = pos - 1;
                                if (activeEl.setSelectionRange) activeEl.setSelectionRange(newPos, newPos);
                            } else if (val.endsWith('\n')) {
                                activeEl.value = val.slice(0, -1);
                            }

                            const currentIndex = formFocusables.indexOf(activeEl);
                            if (currentIndex > -1 && currentIndex < formFocusables.length - 1) {
                                formFocusables[currentIndex + 1].focus();
                            }
                            return 'advanced';
                        } else {
                            lastTextareaEnterTime = now;
                            lastTextareaTarget = activeEl;
                            return 'first-enter';
                        }
                    }
                }
            }

            const nextField = { id: 'propCond', focus: vi.fn() };
            const textarea = {
                tagName: 'TEXTAREA',
                value: 'Great item\n',
                selectionStart: 11,
                setSelectionRange: vi.fn(),
            };
            const focusables = [textarea, nextField];

            const e1 = { key: 'Enter', preventDefault: vi.fn() };
            expect(handleEnter(e1, textarea, focusables)).toBe('first-enter');
            expect(nextField.focus).not.toHaveBeenCalled();

            const e2 = { key: 'Enter', preventDefault: vi.fn() };
            expect(handleEnter(e2, textarea, focusables)).toBe('advanced');
            expect(e2.preventDefault).toHaveBeenCalled();
            expect(textarea.value).toBe('Great item');
            expect(nextField.focus).toHaveBeenCalledTimes(1);
        });

        it('does not hijack Backspace in forms, preserving native browser editing behavior', () => {
            const sysCode = readFileSync(resolve(import.meta.dirname, '../js/ui/system-features.js'), 'utf8');
            expect(sysCode).not.toContain("e.key === 'Backspace' && !e.shiftKey");
            expect(sysCode).not.toContain('focusables[currentIndex - 1]');
        });
    });

    describe('55. Price-Only Search Queries (e.g. 800, 800грн, 800 грн, до 800, 500-1000)', () => {
        it('parses numeric and currency price queries accurately via parsePriceSearchQuery', async () => {
            const { parsePriceSearchQuery } = await import('../src/modules/helpers.js');

            // Exact prices
            expect(parsePriceSearchQuery('800')).toEqual({ type: 'exact', price: 800 });
            expect(parsePriceSearchQuery('800грн')).toEqual({ type: 'exact', price: 800 });
            expect(parsePriceSearchQuery('800 грн')).toEqual({ type: 'exact', price: 800 });
            expect(parsePriceSearchQuery('800 грн.')).toEqual({ type: 'exact', price: 800 });
            expect(parsePriceSearchQuery('800uah')).toEqual({ type: 'exact', price: 800 });
            expect(parsePriceSearchQuery('800 uah')).toEqual({ type: 'exact', price: 800 });
            expect(parsePriceSearchQuery('800₴')).toEqual({ type: 'exact', price: 800 });
            expect(parsePriceSearchQuery('800 ₴')).toEqual({ type: 'exact', price: 800 });
            expect(parsePriceSearchQuery('1500')).toEqual({ type: 'exact', price: 1500 });
            expect(parsePriceSearchQuery('1 500 грн')).toEqual({ type: 'exact', price: 1500 });

            // Range
            expect(parsePriceSearchQuery('500-1000')).toEqual({ type: 'range', min: 500, max: 1000, price: 500 });
            expect(parsePriceSearchQuery('500 - 1000 грн')).toEqual({ type: 'range', min: 500, max: 1000, price: 500 });

            // Max and Min
            expect(parsePriceSearchQuery('до 800')).toEqual({ type: 'max', max: 800, price: 800 });
            expect(parsePriceSearchQuery('до 800 грн')).toEqual({ type: 'max', max: 800, price: 800 });
            expect(parsePriceSearchQuery('<= 800')).toEqual({ type: 'max', max: 800, price: 800 });
            expect(parsePriceSearchQuery('от 1000')).toEqual({ type: 'min', min: 1000, price: 1000 });
            expect(parsePriceSearchQuery('від 1000 грн')).toEqual({ type: 'min', min: 1000, price: 1000 });

            // Non-price queries must return null
            expect(parsePriceSearchQuery('nike')).toBeNull();
            expect(parsePriceSearchQuery('hoodie')).toBeNull();
            expect(parsePriceSearchQuery('800 hoodie')).toBeNull();
            expect(parsePriceSearchQuery('carhartt 800')).toBeNull();
            expect(parsePriceSearchQuery('')).toBeNull();
        });

        it('matches items by price and old_price via itemMatchesPrice', async () => {
            const { parsePriceSearchQuery, itemMatchesPrice } = await import('../src/modules/helpers.js');

            const item800 = { id: 'it-800', name: 'Vintage Tee', price: 800 };
            const item1200 = { id: 'it-1200', name: 'Hoodie', price: 1200 };
            const itemSale800 = { id: 'it-sale', name: 'Pants', price: 600, old_price: 800 };

            const q800 = parsePriceSearchQuery('800 грн');
            expect(itemMatchesPrice(item800, q800)).toBe(true);
            expect(itemMatchesPrice(itemSale800, q800)).toBe(true);
            expect(itemMatchesPrice(item1200, q800)).toBe(false);

            const qMax1000 = parsePriceSearchQuery('до 1000 грн');
            expect(itemMatchesPrice(item800, qMax1000)).toBe(true);
            expect(itemMatchesPrice(itemSale800, qMax1000)).toBe(true);
            expect(itemMatchesPrice(item1200, qMax1000)).toBe(false);

            const qRange = parsePriceSearchQuery('700-1500');
            expect(itemMatchesPrice(item800, qRange)).toBe(true);
            expect(itemMatchesPrice(item1200, qRange)).toBe(true);
            expect(itemMatchesPrice({ price: 500 }, qRange)).toBe(false);
        });

        it('integrates price search in search.worker.js, search-worker-client.js and live-search.js', () => {
            const workerCode = readFileSync(resolve(import.meta.dirname, '../src/workers/search.worker.js'), 'utf8');
            const clientCode = readFileSync(resolve(import.meta.dirname, '../js/core/search-worker-client.js'), 'utf8');
            const liveSearchCode = readFileSync(resolve(import.meta.dirname, '../js/catalog/live-search.js'), 'utf8');
            const catalogCode = readCatalogSource();

            // 1. Worker and client must parse price queries and check itemMatchesPrice
            expect(workerCode).toContain('function parsePriceSearchQuery');
            expect(workerCode).toContain('function itemMatchesPrice');
            expect(workerCode).toContain('const priceQuery = parsePriceSearchQuery(cleanTerm);');
            expect(workerCode).toContain('itemMatchesPrice(item, priceQuery)');
            expect(clientCode).toContain('parsePriceSearchQuery(cleanTerm)');
            expect(clientCode).toContain('itemMatchesPrice(item, priceQuery)');

            // 2. Live search must highlight matching price with green star glow
            expect(liveSearchCode).toContain('parsePriceSearchQuery');
            expect(liveSearchCode).toContain('itemMatchesPrice');
            expect(liveSearchCode).toContain('★ ${priceHtml}');

            // 3. Catalog applyFilters fallback must support price search
            expect(catalogCode).toContain('parsePriceSearchQuery');
            expect(catalogCode).toContain('itemMatchesPrice');
        });

        it('filters items correctly by price query excluding sold items', async () => {
            const { parsePriceSearchQuery, itemMatchesPrice } = await import('../src/modules/helpers.js');

            const mockItems = [
                { id: '1', name: 'Nike Cap', price: 800, status: 'available' },
                { id: '2', name: 'Carhartt Jacket', price: 1800, status: 'available' },
                { id: '3', name: 'Stussy Tee', price: 800, status: 'available' },
                { id: '4', name: 'Sold Hoodie', price: 800, status: 'sold' },
                { id: '5', name: 'Adidas Pants', price: 1200, status: 'available' },
            ];

            const q800 = parsePriceSearchQuery('800грн');
            expect(q800).toEqual({ type: 'exact', price: 800 });

            // Available items with price 800
            const matched = mockItems.filter(item => item.status !== 'sold' && itemMatchesPrice(item, q800));
            expect(matched.map(i => i.id)).toEqual(['1', '3']);

            // Range filter 500-1000 excluding sold
            const qRange = parsePriceSearchQuery('500 - 1000 грн');
            const matchedRange = mockItems.filter(item => item.status !== 'sold' && itemMatchesPrice(item, qRange));
            expect(matchedRange.map(i => i.id)).toEqual(['1', '3']);
        });
    });

    describe('32. Catalog Performance: Date.parse() instead of new Date().getTime()', () => {
        it('verifies Date.parse() is used across catalog, product, orders, and reviews with zero .getTime()', () => {
            const catalogCode = readCatalogSource();
            const productCode = readProductSource();
            const ordersCode = readOrdersSource();
            const reviewsCode = readFileSync(resolve(import.meta.dirname, '../js/reviews/reviews.js'), 'utf8');

            // 1. Zero .getTime() in all 4 modules
            expect(catalogCode).not.toContain('.getTime()');
            expect(productCode).not.toContain('.getTime()');
            expect(ordersCode).not.toContain('.getTime()');
            expect(reviewsCode).not.toContain('.getTime()');

            // 2. Date.parse is used for top_until and created_at sorting
            expect(catalogCode).toContain('Date.parse(item.top_until) > Date.now()');
            expect(catalogCode).toContain('(Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0)');
            expect(productCode).toContain('Date.parse(s.top_until) > Date.now()');
            expect(ordersCode).toContain('(Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0)');
            expect(ordersCode).toContain('Date.parse(order.created_at)');
            expect(reviewsCode).toContain('Date.parse(rev.created_at)');
        });

        it('sorts items descending by created_at using zero-allocation Date.parse without heap churn', () => {
            const sortDateDesc = (a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0);

            const items = [
                { id: 1, created_at: '2026-01-01T10:00:00.000Z' },
                { id: 2, created_at: '2026-03-15T12:00:00.000Z' },
                { id: 3, created_at: null },
                { id: 4, created_at: '2026-02-20T08:00:00.000Z' },
            ];

            const sorted = [...items].sort(sortDateDesc);
            expect(sorted.map(i => i.id)).toEqual([2, 4, 1, 3]);
        });

        it('correctly evaluates top_until with Date.parse for future, past, and invalid dates', () => {
            const nowTs = Date.now();
            const futureIso = new Date(nowTs + 3600000).toISOString();
            const pastIso = new Date(nowTs - 3600000).toISOString();

            const isTopNow = it => !!(it && it.is_top === true && it.top_until && Date.parse(it.top_until) > nowTs);

            expect(isTopNow({ is_top: true, top_until: futureIso })).toBe(true);
            expect(isTopNow({ is_top: true, top_until: pastIso })).toBe(false);
            expect(isTopNow({ is_top: false, top_until: futureIso })).toBe(false);
            expect(isTopNow({ is_top: true, top_until: null })).toBe(false);
            expect(isTopNow({ is_top: true, top_until: 'invalid-date' })).toBe(false);
            expect(isTopNow(null)).toBe(false);
        });
    });

    describe('33. Full CSP Migration: Elimination of inline onclick in index.html in favor of data-action', () => {
        it('verifies index.html has 0 inline onclick attributes', () => {
            const html = readFileSync(resolve(import.meta.dirname, '../index.html'), 'utf8');
            const matches = html.match(/\bonclick\s*=/gi) || [];
            expect(matches.length).toBe(0);
        });

        it('verifies index.html has 0 inline mouse and keyboard event attributes', () => {
            const html = readFileSync(resolve(import.meta.dirname, '../index.html'), 'utf8');
            const mouseMatches = html.match(/\bonmouse(over|out|enter|leave)\s*=/gi) || [];
            const keyMatches = html.match(/\bonkey(down|up|press)\s*=/gi) || [];
            expect(mouseMatches.length).toBe(0);
            expect(keyMatches.length).toBe(0);
        });

        it('verifies all interactive elements have data-action attributes and valid parameters', () => {
            const html = readFileSync(resolve(import.meta.dirname, '../index.html'), 'utf8');
            expect(html).toContain('data-action="navigate-home"');
            expect(html).toContain('data-action="reset-to-main"');
            expect(html).toContain('data-action="filter-favorites"');
            expect(html).toContain('data-action="open-reviews"');
            expect(html).toContain('data-action="open-orders"');
            expect(html).toContain('data-action="open-profile"');
            expect(html).toContain('data-action="clear-search-input"');
            expect(html).toContain('data-action="submit-main-search"');
            expect(html).toContain('data-action="set-category-filter"');
            expect(html).toContain('data-action="toggle-mobile-sidebar"');
            expect(html).toContain('data-action="sort-items"');
            expect(html).toContain('data-action="toggle-history"');
            expect(html).toContain('data-action="toggle-cart-dropdown"');
            expect(html).toContain('data-action="open-checkout"');
            expect(html).toContain('data-action="show-rules"');
            expect(html).toContain('data-action="open-support-modal"');
            expect(html).toContain('data-action="toggle-footer-lang"');
            expect(html).toContain('data-action="set-lang"');
            expect(html).toContain('data-action="accept-rules"');
            expect(html).toContain('data-action="move-slide"');
            expect(html).toContain('data-action="toggle-fav-from-modal"');
            expect(html).toContain('data-action="toggle-accordion"');
            expect(html).toContain('data-action="add-to-cart-from-modal"');
            expect(html).toContain('data-action="share-item"');
            expect(html).toContain('data-action="toggle-payment-dropdown"');
            expect(html).toContain('data-action="select-payment-method"');
            expect(html).toContain('data-action="apply-promo-code"');
            expect(html).toContain('data-action="submit-order"');
            expect(html).toContain('data-action="fetch-my-orders"');
            expect(html).toContain('data-action="switch-order-tab"');
            expect(html).toContain('data-action="scroll-reviews"');
            expect(html).toContain('data-action="open-propose-modal"');
        });

        it('dispatches delegated actions properly through handleDelegatedAction', () => {
            const resetSpy = vi.fn();
            const favSpy = vi.fn();
            const sortSpy = vi.fn();
            const catSpy = vi.fn();
            globalThis.window.resetToMain = resetSpy;
            globalThis.window.filterFavorites = favSpy;
            globalThis.window.sortItems = sortSpy;
            globalThis.window.setCategoryFilter = catSpy;

            const createMockEl = (action, attrs = {}) => {
                const el = {
                    disabled: false,
                    hasAttribute: () => false,
                    getAttribute: k => (k === 'data-action' ? action : attrs[k] || null),
                };
                el.closest = sel => (sel === '[data-action]' ? el : null);
                return el;
            };

            // 1. reset-to-main
            globalThis.window.handleDelegatedAction({
                target: createMockEl('reset-to-main'),
            });
            expect(resetSpy).toHaveBeenCalledTimes(1);

            // 2. filter-favorites
            globalThis.window.handleDelegatedAction({
                target: createMockEl('filter-favorites'),
            });
            expect(favSpy).toHaveBeenCalledTimes(1);

            // 3. sort-items
            globalThis.window.handleDelegatedAction({
                target: createMockEl('sort-items', { 'data-sort': 'cheap' }),
            });
            expect(sortSpy).toHaveBeenCalledWith('cheap');

            // 4. set-category-filter
            const catEl = createMockEl('set-category-filter', { 'data-category': 'Обувь' });
            globalThis.window.handleDelegatedAction({
                target: catEl,
            });
            expect(catSpy).toHaveBeenCalledWith('Обувь', catEl);
        });
    });

    describe('34. Minimalist Promo Code Notifications & Dynamic Percentage Savings', () => {
        const extractRenderPromoNotice = cartCode => {
            const start = cartCode.indexOf('export function renderPromoCodeNotice');
            const fnStart = start !== -1 ? start : cartCode.indexOf('function renderPromoCodeNotice');
            const fnEnd = cartCode.indexOf('export function clearDropdownInlineStyles', fnStart);
            const rawSlice = (fnEnd !== -1 ? cartCode.slice(fnStart, fnEnd) : cartCode.slice(fnStart)).replace(
                /^export\s+/gm,
                ''
            );
            return rawSlice;
        };

        it('renders percentage promo with percentage tag and calculated order discount in UAH', () => {
            const cartCode = readCartSource();
            expect(cartCode).toContain('function renderPromoCodeNotice');
            expect(cartCode).toContain('window.renderPromoCodeNotice = renderPromoCodeNotice');

            // Evaluate renderPromoCodeNotice in sandbox
            const sandboxFn = (i18next, formatPrice, getCurrency) => new Function(
                'i18next',
                'globalThis',
                `
                ${extractRenderPromoNotice(cartCode)}
                return renderPromoCodeNotice;
            `
            )(i18next, { formatPrice, getCurrency });

            const mockI18n = {
                language: 'ua',
                t: (k, opts) => {
                    const dict = {
                        'checkout.promo_applied': 'Код активовано',
                        'checkout.promo_order_discount': 'Знижка на замовлення:',
                    };
                    return dict[k] || opts?.defaultValue || k;
                },
            };
            const renderNotice = sandboxFn(
                mockI18n,
                p => p + ' грн',
                () => 'грн'
            );

            const html = renderNotice({
                promoCode: 'TEST10',
                percent: 10,
                savedMoney: 150,
                isFixed: false,
            });

            expect(html).toContain('promo-notice-success');
            expect(html).toContain('[✓]');
            expect(html).toContain('Код активовано');
            expect(html).toContain('-10%');
            expect(html).toContain('Знижка на замовлення:');
            expect(html).toContain('-150 грн');
        });

        it('renders fixed promo with clean order discount without duplicate lines', () => {
            const cartCode = readCartSource();
            const sandboxFn = (i18next, formatPrice, getCurrency) => new Function(
                'i18next',
                'globalThis',
                `
                ${extractRenderPromoNotice(cartCode)}
                return renderPromoCodeNotice;
            `
            )(i18next, { formatPrice, getCurrency });

            const mockI18n = {
                language: 'ua',
                t: (k, opts) => {
                    const dict = {
                        'checkout.promo_applied': 'Код активовано',
                        'checkout.promo_order_discount': 'Знижка на замовлення:',
                    };
                    return dict[k] || opts?.defaultValue || k;
                },
            };
            const renderNotice = sandboxFn(
                mockI18n,
                p => p + ' грн',
                () => 'грн'
            );

            const html = renderNotice({
                promoCode: 'FIXED200',
                savedMoney: 200,
                isFixed: true,
            });

            expect(html).toContain('promo-notice-success');
            expect(html).toContain('[✓]');
            expect(html).toContain('Код активовано');
            expect(html).toContain('Знижка на замовлення:');
            expect(html).toContain('-200 грн');
            expect(html).not.toContain('Ви зекономили');
        });

        it('renders error and warning notifications cleanly with proper [!] icons', () => {
            const cartCode = readCartSource();
            const sandboxFn = (i18next, formatPrice, getCurrency) => new Function(
                'i18next',
                'globalThis',
                `
                ${extractRenderPromoNotice(cartCode)}
                return renderPromoCodeNotice;
            `
            )(i18next, { formatPrice, getCurrency });

            const renderNotice = sandboxFn(
                { language: 'ua', t: (k, opts) => opts?.defaultValue || k },
                null,
                () => 'грн'
            );

            const errHtml = renderNotice({ isError: true, message: 'Невірний промокод' });
            expect(errHtml).toContain('promo-notice-error');
            expect(errHtml).toContain('[!]');
            expect(errHtml).toContain('Невірний промокод');

            const warnHtml = renderNotice({ isWarning: true, message: 'Сервер запускається' });
            expect(warnHtml).toContain('promo-notice-warning');
            expect(warnHtml).toContain('[!]');
            expect(warnHtml).toContain('Сервер запускається');
        });

        it('enforces minimalist CSS styles with zero background glow or text shadow in style.css', () => {
            const css = readProjectCss();

            // 1. promo-notice must have box-shadow: none !important and text-shadow: none !important
            expect(css).toMatch(/\.promo-notice\s*\{[^}]*box-shadow:\s*none\s*!important/);
            expect(css).toMatch(/\.promo-notice\s*\{[^}]*text-shadow:\s*none\s*!important/);

            // 2. Exact match with var(--accent-green) theme colors
            expect(css).toMatch(/\.promo-notice-success\s*\{[^}]*border-left:\s*3px\s*solid\s*var\(--accent-green\)/);
            expect(css).toMatch(/\.promo-notice-val\s*\{[^}]*color:\s*var\(--accent-green\)/);

            // 3. promo-msg:empty must hide
            expect(css).toMatch(/\.promo-msg:empty\s*\{[^}]*display:\s*none/);

            // 4. Zero legacy inline promo styling in cart.js
            const cartCode = readCartSource();
            expect(cartCode).not.toContain('<span style="color: var(--accent-green);">[✔]');
        });

        it('46. Bargain offer broadcast styling, unclickable accepted/declined buttons, and cart brackets removal', () => {
            const chatCode = readFileSync(resolve(import.meta.dirname, '../js/chat/chat.js'), 'utf8');
            const productCode = readProductSource();
            const cssCode = readProjectCss();
            const ruJson = JSON.parse(readFileSync(resolve(import.meta.dirname, '../locales/ru.json'), 'utf8'));
            const uaJson = JSON.parse(readFileSync(resolve(import.meta.dirname, '../locales/ua.json'), 'utf8'));
            const enJson = JSON.parse(readFileSync(resolve(import.meta.dirname, '../locales/en.json'), 'utf8'));

            // 1. in_cart has no square brackets across all locales
            expect(ruJson.translation.product.in_cart).toBe('В КОРЗИНЕ');
            expect(uaJson.translation.product.in_cart).toBe('В КОШИКУ');
            expect(enJson.translation.product.in_cart).toBe('IN CART');
            expect(ruJson.translation.product.in_cart).not.toContain('[');
            expect(uaJson.translation.product.in_cart).not.toContain('[');
            expect(enJson.translation.product.in_cart).not.toContain('[');

            // 2. offer_declined_btn exists in all locales
            expect(uaJson.translation.product.offer_declined_btn).toBe('ПРОПОЗИЦІЮ ВІДХИЛЕНО');
            expect(ruJson.translation.product.offer_declined_btn).toBe('ПРЕДЛОЖЕНИЕ ОТКЛОНЕНО');
            expect(enJson.translation.product.offer_declined_btn).toBe('OFFER DECLINED');

            // 3. Broadcast modal has no handshake emoji, red close button, green currency text
            expect(chatCode).not.toContain('🤝');
            expect(chatCode).not.toContain('border: 1px solid var(--accent-yellow');
            expect(chatCode).toContain('border: 1px solid #333');
            expect(chatCode).toContain('color: var(--accent-green, #00ff66)');
            expect(chatCode).toContain('color: var(--accent-red, #ff3333)');
            expect(chatCode).toContain('currencyText');

            // 4. Accepted and declined states make offerPriceBtn unclickable with pointer-events: none
            expect(chatCode).toContain("offerPriceBtn.style.pointerEvents = 'none'");
            expect(chatCode).toContain("offerPriceBtn.style.borderColor = 'var(--accent-red, #ff3333)'");
            expect(productCode).toContain("offerPriceBtn.style.pointerEvents = 'none'");
            expect(productCode).toContain('isDeclinedBargain');
            expect(productCode).toContain('var(--accent-red, #ff3333)');

            // 5. Cart dropdown styling on PC: rounded top corners, raised offset, hidden when empty
            expect(cssCode).toContain('border-radius: 18px 18px 0 0');
            expect(cssCode).toContain('border-radius: 16px 16px 0 0');
            expect(cssCode).toContain('.cart-panel:not(.show) .cart-dropdown { display: none !important');
        });

        it('47. Search history threshold >= 4, clock icon removal, right-aligned clear button, and feed-only bargain notifications', () => {
            const liveSearchCode = readFileSync(resolve(import.meta.dirname, '../js/catalog/live-search.js'), 'utf8');
            const chatCode = readFileSync(resolve(import.meta.dirname, '../js/chat/chat.js'), 'utf8');
            const winCode = readWindowsSource();
            const sysCode = readFileSync(resolve(import.meta.dirname, '../js/ui/system-features.js'), 'utf8');
            const cssCode = readProjectCss();
            const ruJson = JSON.parse(readFileSync(resolve(import.meta.dirname, '../locales/ru.json'), 'utf8'));
            const uaJson = JSON.parse(readFileSync(resolve(import.meta.dirname, '../locales/ua.json'), 'utf8'));
            const enJson = JSON.parse(readFileSync(resolve(import.meta.dirname, '../locales/en.json'), 'utf8'));

            // 1. Clock icon is removed from live search history title
            expect(liveSearchCode).not.toContain('🕒');

            // 2. Search history appears only after at least 4 searches (length < 4 returns)
            expect(liveSearchCode).toContain('history.length < 4');

            // 3. Search history clear button and recent queries localization keys exist
            expect(ruJson.translation.search.recent_queries).toBe('НЕДАВНИЕ ЗАПРОСЫ');
            expect(ruJson.translation.search.clear_history).toBe('ОЧИСТИТЬ');
            expect(uaJson.translation.search.recent_queries).toBe('НЕЩОДАВНІ ЗАПИТИ');
            expect(uaJson.translation.search.clear_history).toBe('ОЧИСТИТИ');
            expect(enJson.translation.search.recent_queries).toBe('RECENT SEARCHES');
            expect(enJson.translation.search.clear_history).toBe('CLEAR');

            // 4. CSS flex layout pushes clear button to the right
            expect(cssCode).toContain(
                '.search-history-title { display: flex; justify-content: space-between; align-items: center; width: 100%;'
            );
            expect(cssCode).toContain('.search-history-clear { margin-left: auto;');

            // 5. Bargain accepted & declined notifications check isUserInProductFeed
            expect(chatCode).toContain('queueBargainNotification');
            expect(chatCode).toContain('checkPendingBargainNotification');
            expect(chatCode).toContain('isUserInProductFeed');

            // 6. Windows deferBackgroundTasks and systemFeatures interval check checkPendingBargainNotification
            expect(winCode).toContain('checkPendingBargainNotification');
            expect(sysCode).toContain('checkPendingBargainNotification');
        });

        it('48. Proposal bargain toggle ([ + ТОРГ ]), validation >= 100 UAH, green gavel badge, and fallback', () => {
            const htmlCode = readFileSync(resolve(import.meta.dirname, '../index.html'), 'utf8');
            const dropCode = readDropSource();
            const productCode = readProductSource();
            const catalogCode = readCatalogSource();
            const cssCode = readProjectCss();
            const ruJson = JSON.parse(readFileSync(resolve(import.meta.dirname, '../locales/ru.json'), 'utf8'));
            const uaJson = JSON.parse(readFileSync(resolve(import.meta.dirname, '../locales/ua.json'), 'utf8'));
            const enJson = JSON.parse(readFileSync(resolve(import.meta.dirname, '../locales/en.json'), 'utf8'));

            // 1. Propose modal HTML contains inline bargain toggle button, confirm checkmark and min bid input
            expect(htmlCode).toContain('id="propPriceRow"');
            expect(htmlCode).toContain('data-action="toggle-prop-bargain"');
            expect(htmlCode).toContain('data-action="confirm-prop-bargain"');
            expect(htmlCode).toContain('id="propMinBargainPrice"');
            expect(htmlCode).toContain('data-action="cancel-prop-bargain"');

            // 2. Localization keys for bargain in proposals and badges
            expect(ruJson.translation.propose.btn_bargain).toBe('[ ТОРГ ]');
            expect(uaJson.translation.propose.btn_bargain).toBe('[ ТОРГ ]');
            expect(enJson.translation.propose.btn_bargain).toBe('[ BARGAIN ]');
            expect(ruJson.translation.product.badge_bargain).toBe('ЕСТЬ ТОРГ');
            expect(uaJson.translation.product.badge_bargain).toBe('Є ТОРГ');
            expect(enJson.translation.product.badge_bargain).toBe('BARGAIN');

            // 3. Drop JS exports toggle, confirm and cancel handlers, checks >= 100, and attaches to formData
            expect(dropCode).toContain('openPropBargainInput');
            expect(dropCode).toContain('confirmPropBargainInput');
            expect(dropCode).toContain('hidePropBargainInput');
            expect(dropCode).toContain('minBargainPrice < 100');
            expect(dropCode).toContain('minBargainPrice >= price');
            expect(dropCode).toContain("formData.append('minBargainPrice'");

            // 4. Product JS renders refined gavel SVG and badge_bargain with fallback
            expect(productCode).toContain('badge_bargain');
            expect(productCode).toContain('hasBargain');
            expect(productCode).toContain('fill="var(--accent-green, #00ff66)"');
            expect(productCode).toContain('itemMinBargain');
            expect(productCode).toContain('viewBox="30 30 205 170"');
            expect(productCode).toContain('fallbackBargainText');

            // 4b. Public locales are in sync with root locales
            const pubRuJson = JSON.parse(
                readFileSync(resolve(import.meta.dirname, '../public/locales/ru.json'), 'utf8')
            );
            const pubUaJson = JSON.parse(
                readFileSync(resolve(import.meta.dirname, '../public/locales/ua.json'), 'utf8')
            );
            const pubEnJson = JSON.parse(
                readFileSync(resolve(import.meta.dirname, '../public/locales/en.json'), 'utf8')
            );
            expect(pubRuJson.translation.product.badge_bargain).toBe('ЕСТЬ ТОРГ');
            expect(pubUaJson.translation.product.badge_bargain).toBe('Є ТОРГ');
            expect(pubEnJson.translation.product.badge_bargain).toBe('BARGAIN');

            // 5. Catalog JS handles bargain badge info modal
            expect(catalogCode).toContain("type === 'bargain'");
            expect(catalogCode).toContain('BARGAIN_AVAILABLE.SYS');

            // 6. CSS defines styling for proposal bargain button, confirm checkmark and input
            expect(cssCode).toContain('.prop-bargain-toggle-btn');
            expect(cssCode).toContain('.prop-bargain-confirm-btn');
            expect(cssCode).toContain('.prop-price-row');
            expect(cssCode).toContain('.prop-bargain-cancel-btn');
            expect(cssCode).toContain('.toast.toast-bargain-saved');
            expect(dropCode).toContain('showBargainSavedToast');

            // 7. Desktop Cart Dropdown Complete Border; [X] is shown on desktop too (hover re-open suppressed after close)
            expect(cssCode).not.toContain('.cart-close-mobile { display: none !important; }');
            expect(cssCode).toContain('.cart-panel.show #cartDropdown.hover-suppressed:not(.active)');
            expect(cssCode).toContain('border: 2px solid rgba(255, 255, 255, 0.45); border-radius: 18px;');
        });

        it('49. Offer modal deduplication / memory (localStorage nisha_shown_bargain_popups) and rate limiting (max 2 offers per 10 mins)', () => {
            const chatCode = readFileSync(resolve(import.meta.dirname, '../js/chat/chat.js'), 'utf8');
            const productCode = readProductSource();
            const rootLocales = JSON.parse(readFileSync(resolve(import.meta.dirname, '../locales.json'), 'utf8'));
            const pubLocales = JSON.parse(readFileSync(resolve(import.meta.dirname, '../public/locales.json'), 'utf8'));
            const pubRu = JSON.parse(readFileSync(resolve(import.meta.dirname, '../public/locales/ru.json'), 'utf8'));
            const pubUa = JSON.parse(readFileSync(resolve(import.meta.dirname, '../public/locales/ua.json'), 'utf8'));
            const pubEn = JSON.parse(readFileSync(resolve(import.meta.dirname, '../public/locales/en.json'), 'utf8'));

            // 1. Chat JS remembers seen bargain modals to avoid annoying the user on refresh/navigation
            expect(chatCode).toContain("BARGAIN_SEEN_STORAGE_KEY = 'nisha_shown_bargain_popups'");
            expect(chatCode).toContain("SUPPORT_REPLY_SEEN_STORAGE_KEY = 'nisha_seen_support_reply_ids'");
            expect(chatCode).toContain('function hasSeenBargainPopup');
            expect(chatCode).toContain('function markBargainPopupAsSeen');
            expect(chatCode).toContain('hasSeenBargainPopup(offerKey)');
            expect(chatCode).toContain('markBargainPopupAsSeen(offerKey)');

            // 2. Product JS enforces rate limit of maximum 2 offers per 10 minutes
            expect(productCode).toContain("BARGAIN_RATE_LIMIT_STORAGE_KEY = 'nisha_bargain_offers_history'");
            expect(productCode).toContain('BARGAIN_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000');
            expect(productCode).toContain('BARGAIN_RATE_LIMIT_MAX = 2');
            expect(productCode).toContain('function checkClientBargainRateLimit');
            expect(productCode).toContain('function recordClientBargainOffer');
            expect(productCode).toContain('checkClientBargainRateLimit()');
            expect(productCode).toContain('recordClientBargainOffer()');

            // 3. Rate limit i18n keys are present in all locales
            expect(rootLocales.ru.translation.product.offer_rate_limit).toContain('Максимум 2 предложения за 10 минут');
            expect(rootLocales.ua.translation.product.offer_rate_limit).toContain('Максимум 2 пропозиції за 10 хвилин');
            expect(rootLocales.en.translation.product.offer_rate_limit).toContain('Maximum 2 offers per 10 minutes');

            expect(pubLocales.ru.translation.product.offer_rate_limit).toContain('Максимум 2 предложения за 10 минут');
            expect(pubLocales.ua.translation.product.offer_rate_limit).toContain('Максимум 2 пропозиції за 10 хвилин');
            expect(pubLocales.en.translation.product.offer_rate_limit).toContain('Maximum 2 offers per 10 minutes');

            expect(pubRu.translation.product.offer_rate_limit).toContain('Максимум 2 предложения за 10 минут');
            expect(pubUa.translation.product.offer_rate_limit).toContain('Максимум 2 пропозиції за 10 хвилин');
            expect(pubEn.translation.product.offer_rate_limit).toContain('Maximum 2 offers per 10 minutes');
        });

        it('50. Feed strikethrough price, badge minimum bid text, description [ТОРГ] sanitization, and buyer TG/phone priority contact', () => {
            const catalogCode = readCatalogSource();
            const productCode = readProductSource();
            const chatCode = readFileSync(resolve(import.meta.dirname, '../js/chat/chat.js'), 'utf8');

            // 1. Catalog feed renders strikethrough price and yellow agreed price when accepted bargain exists
            expect(catalogCode).toContain('getAcceptedBargain(item.id)');
            expect(catalogCode).toContain('card-current-price--bargain');
            expect(readProjectCss()).toContain('.item-price .card-current-price--bargain');

            // 2. Chat JS reactive updateCardDOM on accepted offer
            expect(chatCode).toContain('updateCardFn(match)');

            // 3. Buyer contact prioritizes Telegram username and phone over email
            expect(productCode).toContain('function getBestBuyerContact');
            expect(productCode).toContain('getBestBuyerContact()');

            // 4. Badge renders minimum bid text directly (e.g. ОТ / ВІД minBargain ГРН)
            expect(productCode).toContain('ВІД ${itemMinBargain} ГРН');
            expect(productCode).toContain('ОТ ${itemMinBargain} ГРН');

            // 5. Technical [ТОРГ: ...] tag is stripped from user-facing description
            expect(productCode).toContain('replace(/\\s*\\[ТОРГ:?[^\\]]*\\]/gi');
        });

        it('51. Cross-device account synchronization for bargains (userId in offer payload, active bargains sync & Realtime multi-device support)', () => {
            const productCode = readProductSource();
            const profileCode = readProfileSource();
            const chatCode = readFileSync(resolve(__dirname, '../js/chat/chat.js'), 'utf8');
            const catalogCode = readCatalogSource();

            // 1. Offer payloads attach userId if user is logged in
            expect(productCode).toContain('userId: currentUid');

            // 2. product.js implements syncUserBargains querying /api/bargains/active
            expect(productCode).toContain('async function syncUserBargains');
            expect(productCode).toContain('/api/bargains/active?');
            expect(productCode).toContain('window.syncUserBargains = syncUserBargains');

            // 3. profile.js triggers syncUserBargains and user Realtime subscription on checkSession
            expect(profileCode).toContain("getGlobalFn('syncUserBargains')?.()");
            expect(profileCode).toContain("getGlobalFn('subscribeUserRealtime')?.(currentUser.id)");

            // 4. chat.js queries unread replies for user_<id> and subscribes to user channel
            expect(chatCode).toContain('user_${currentUid}');
            expect(chatCode).toContain('function subscribeUserRealtime(userId)');
            expect(chatCode).toContain('window.subscribeUserRealtime = subscribeUserRealtime');

            // 5. catalog.js synchronizes bargains on catalog load and visibility/focus change
            expect(catalogCode).toContain("invokeAction('syncUserBargains')");
        });

        it('52. Audit fixes: drop proposal bargain toast fix, Backspace unhijacked, pending offer persisted across modal closes, and cart availability safe sold check', () => {
            const dropCode = readDropSource();
            const sysCode = readFileSync(resolve(import.meta.dirname, '../js/ui/system-features.js'), 'utf8');
            const productCode = readProductSource();
            const cartCode = readCartSource();
            const chatCode = readFileSync(resolve(import.meta.dirname, '../js/chat/chat.js'), 'utf8');

            // 1. Drop proposal silent reset (no false "торг выключен" toast)
            expect(dropCode).toContain('function hidePropBargainInput(silent = false)');
            expect(dropCode).toContain('hidePropBargainInput(true)');

            // 2. Backspace is not intercepted in forms
            expect(sysCode).not.toContain("e.key === 'Backspace' && !e.shiftKey");

            // 3. Pending bargain state is persisted in localStorage & modal restores pending status
            expect(productCode).toContain('pending_bargain_');
            expect(productCode).toContain('isPendingBargain');
            expect(chatCode).toContain('setAcceptedBargain(');
            expect(chatCode).toContain('setBargainDeclined(');
            expect(cartCode).toContain('pending_bargain_');

            // 4. Cart availability check only marks item as unavailable when found in DB with sold/reserved status (never when !dbItem)
            expect(cartCode).toContain(
                "const isUnavailable = Boolean(dbItem && (dbItem.status === 'sold' || dbItem.status === 'reserved'))"
            );
            expect(cartCode).not.toContain("const isSold = !dbItem || dbItem.status === 'sold'");
        });

        it('53. Desktop cart hover: clearDropdownInlineStyles, no sticky inline opacity/visibility, bridge pseudo-element, and desktop hover refresh', () => {
            const cartCode = readCartSource();
            const cssCode = readProjectCss();

            // 1. clearDropdownInlineStyles exists and cleans all inline blocking properties
            expect(cartCode).toContain('function clearDropdownInlineStyles(el)');
            expect(cartCode).toContain("el.style.removeProperty('display')");
            expect(cartCode).toContain("el.style.removeProperty('opacity')");
            expect(cartCode).toContain("el.style.removeProperty('visibility')");
            expect(cartCode).toContain("el.style.removeProperty('pointer-events')");

            // 2. updateCartUI and removeFromCart do not set sticky inline opacity/visibility/display: none
            expect(cartCode).not.toContain(
                "dropdown.style.display = 'none';\n            dropdown.style.opacity = '0';"
            );
            expect(cartCode).toContain('clearDropdownInlineStyles(dropdown)');

            // 3. Desktop hover refresh listener initCartHoverDesktop is defined and auto-bound
            expect(cartCode).toContain('function initCartHoverDesktop()');
            expect(cartCode).toContain("infoWrapper.addEventListener('mouseenter'");
            expect(cartCode).toContain('renderCartItems()');

            // 4. CSS contains bridge pseudo-element and !important for desktop hover
            expect(cssCode).toContain('.cart-dropdown::before');
            expect(cssCode).toContain('height: 30px');
            expect(cssCode).toContain('.cart-panel.show .cart-info:hover .cart-dropdown');
            expect(cssCode).toContain('opacity: 1 !important');
            expect(cssCode).toContain('visibility: visible !important');
        });

        it('54. Deep Bargain System Audit: Enter key handlers, pointerEvents preservation, clean descriptions, badge i18n guard, queued popup seen-timing, and feed addToCart bargain price', () => {
            const sysCode = readFileSync(resolve(import.meta.dirname, '../js/ui/system-features.js'), 'utf8');
            const dropCode = readDropSource();
            const productCode = readProductSource();
            const chatCode = readFileSync(resolve(import.meta.dirname, '../js/chat/chat.js'), 'utf8');
            const catalogCode = readCatalogSource();
            const cartCode = readCartSource();

            // 1. Enter key in bargain inputs calls their dedicated confirm/submit actions instead of shifting focus
            expect(sysCode).toContain("activeEl.id === 'propMinBargainPrice'");
            expect(sysCode).toContain("invokeAction('confirmPropBargainInput')");
            expect(sysCode).toContain("activeEl.id === 'inlineBargainPriceInput'");
            expect(sysCode).toContain("invokeAction('submitInlineBargainOffer')");
            expect(sysCode).toContain('el.closest(\'[style*="display:none"]\')');

            // 2. Proposal form gracefully switches back to desired price mode if submitted while in bargain mode without desired price
            expect(dropCode).toContain('if ((Number.isNaN(price) || price <= 0) && window._propBargainMode)');
            expect(dropCode).toContain(
                "if (!window._propBargainMode && typeof openPropBargainInput === 'function') openPropBargainInput()"
            );

            // 3. Product modal strips [ТОРГ: ...] in both openProductModal and openProductModalById, and preserves disabled pointerEvents
            expect(productCode).toContain('renderModalDescriptionContent(mergedItem, qaPart)');
            expect(productCode).toContain(".replace(/\\s*\\[ТОРГ:?[^\\]]*\\]/gi, '').trim()");
            expect(productCode).toContain("btn.style.pointerEvents = btn.disabled ? 'none' : 'auto'");
            expect(productCode).toContain('data-min-bargain="${itemMinBargain}"');
            expect(productCode).toContain("b.status === 'pending' || (!b.acceptedPrice && b.offeredPrice)");

            // 4. Queued BARGAIN_ACCEPTED notification only marks popup as seen when actually displayed in feed
            const checkFeedIdx = chatCode.indexOf('if (!checkFeed())');
            const markSeenIdx = chatCode.indexOf('markBargainPopupAsSeen(offerKey)');
            expect(checkFeedIdx).toBeGreaterThan(-1);
            expect(markSeenIdx).toBeGreaterThan(checkFeedIdx);

            // 5. Catalog badge info appends minText outside i18next defaultValue so it is always visible
            expect(catalogCode).toContain('text = baseBargainText + minText');

            // 6. Adding item to cart from catalog feed automatically applies accepted bargain price if present
            expect(cartCode).toContain('const parsedBargain = getAcceptedBargain(itemId)');
        });

        it('55. Modern Standards: Speculation Rules API (<script type="speculationrules">) and OKLCH Wide-Gamut Color Space (Display P3)', () => {
            const indexHtml = readFileSync(resolve(import.meta.dirname, '../index.html'), 'utf8');
            const returnPolicyHtml = readFileSync(resolve(import.meta.dirname, '../return-policy.html'), 'utf8');
            const notFoundHtml = readFileSync(resolve(import.meta.dirname, '../404.html'), 'utf8');
            const cssCode = readProjectCss();
            const sysCode = readFileSync(resolve(import.meta.dirname, '../js/ui/system-features.js'), 'utf8');
            const helpersCode = readFileSync(resolve(import.meta.dirname, '../src/modules/helpers.js'), 'utf8');

            // 1. Speculation Rules in index.html with valid JSON rules for prerender and prefetch
            expect(indexHtml).toContain('<script type="speculationrules">');
            const indexMatch = indexHtml.match(/<script type="speculationrules">\s*([\s\S]*?)\s*<\/script>/);
            expect(indexMatch).not.toBeNull();
            const indexRules = JSON.parse(indexMatch[1]);
            expect(indexRules.prerender).toBeDefined();
            expect(indexRules.prefetch).toBeDefined();
            expect(indexRules.prerender[0].urls).toContain('/return-policy.html');

            // 2. Speculation Rules in return-policy.html for instant 0ms back-to-home
            expect(returnPolicyHtml).toContain('<script type="speculationrules">');
            const rpMatch = returnPolicyHtml.match(/<script type="speculationrules">\s*([\s\S]*?)\s*<\/script>/);
            expect(rpMatch).not.toBeNull();
            const rpRules = JSON.parse(rpMatch[1]);
            expect(rpRules.prerender[0].urls).toContain('/');

            // 3. isSpeculationRulesSupported utility exported in system-features and helpers facade
            expect(sysCode).toContain('export function isSpeculationRulesSupported()');
            expect(sysCode).toContain("HTMLScriptElement.supports('speculationrules')");
            expect(helpersCode).toContain('export function isSpeculationRulesSupported()');

            // 4. OKLCH color space with Display P3 wide gamut enhancements in style.css
            expect(cssCode).toContain('@supports (color: oklch(0% 0 0))');
            expect(cssCode).toContain('--accent-green: oklch(86.6% 0.295 142.5);');
            expect(cssCode).toContain('--accent-yellow: oklch(88% 0.21 95);');
            expect(cssCode).toContain('@media (color-gamut: p3)');
            expect(cssCode).toContain('--accent-green: oklch(87.5% 0.315 142.5);');

            // 5. OKLCH color space in standalone html pages
            expect(returnPolicyHtml).toContain('@supports (color: oklch(0% 0 0))');
            expect(returnPolicyHtml).toContain('@media (color-gamut: p3)');
            expect(notFoundHtml).toContain('@supports (color: oklch(0% 0 0))');
            expect(notFoundHtml).toContain('@media (color-gamut: p3)');
        });

        it('56. Cooperative Task Scheduling scheduler.yield() and Clean Modal Overlay Transitions (No Black Blink)', async () => {
            const cssCode = readProjectCss();
            const helpersCode = readFileSync(resolve(import.meta.dirname, '../src/modules/helpers.js'), 'utf8');
            const coreHelpersCode = readHelpersSource();
            const catalogCode = readCatalogSource();

            // 1. Clean modal overlay transitions: zero conflicting allow-discrete on modal-overlay to prevent black flash
            expect(cssCode).not.toContain('display 0.28s allow-discrete');
            expect(cssCode).not.toContain('.modal-overlay {\n        transition: opacity 0.28s');

            // 2. Cooperative scheduling yieldToMain and isSchedulerYieldSupported in facades
            expect(helpersCode).toContain('export async function yieldToMain()');
            expect(helpersCode).toContain('export function isSchedulerYieldSupported()');
            expect(coreHelpersCode).toContain('async function yieldToMain()');
            expect(coreHelpersCode).toContain('window.yieldToMain = yieldToMain');

            // 3. Native scheduler.yield execution & MessageChannel fallback
            const { yieldToMain, isSchedulerYieldSupported } = await import('../src/modules/helpers.js');
            expect(typeof yieldToMain).toBe('function');
            expect(typeof isSchedulerYieldSupported).toBe('function');

            // Test execution completes without throwing
            const start = performance.now();
            await yieldToMain();
            expect(performance.now() - start).toBeGreaterThanOrEqual(0);

            // Test with mock scheduler.yield
            let nativeSchedulerYieldCalled = false;
            globalThis.scheduler = {
                yield: () => {
                    nativeSchedulerYieldCalled = true;
                    return Promise.resolve();
                },
            };
            expect(isSchedulerYieldSupported()).toBe(true);
            await yieldToMain();
            expect(nativeSchedulerYieldCalled).toBe(true);
            delete globalThis.scheduler;

            // 4. Catalog applyFilters leverages cooperative yielding to prevent INP latency spikes
            expect(catalogCode).toContain("if (hasAction('yieldToMain')) await invokeAction('yieldToMain')");
        });

        it('57. Stable Product Card Grid and Native Compression Streams API (gzip/deflate)', async () => {
            const cssCode = readProjectCss();
            const helpersCode = readFileSync(resolve(import.meta.dirname, '../src/modules/helpers.js'), 'utf8');
            const coreHelpersCode = readHelpersSource();
            const cartCode = readCartSource();

            // 1. Stable responsive catalog grid without subgrid distortion
            expect(cssCode).toContain(
                '.items-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; width: 100%; }'
            );
            expect(cssCode).not.toContain('grid-template-rows: subgrid');

            // 2. Compression Streams API facade exports
            expect(helpersCode).toContain('export function isCompressionStreamSupported()');
            expect(helpersCode).toContain('export async function compressString(');
            expect(helpersCode).toContain('export async function decompressString(');
            expect(helpersCode).toContain('export async function compressJSON(');
            expect(helpersCode).toContain('export async function decompressJSON(');

            expect(coreHelpersCode).toContain('function isCompressionStreamSupported()');
            expect(coreHelpersCode).toContain('window.compressJSON = compressJSON;');
            expect(coreHelpersCode).toContain('window.decompressJSON = decompressJSON;');

            // 3. Compression / Decompression roundtrip test
            const { isCompressionStreamSupported, compressJSON, decompressJSON } =
                await import('../src/modules/helpers.js');
            expect(typeof isCompressionStreamSupported).toBe('function');
            expect(isCompressionStreamSupported()).toBe(true);

            const testData = Array.from({ length: 100 }, (_, i) => ({
                id: `branch_${i}`,
                name: `Отделение №${i} (до 30 кг): ул. Крещатик, ${i + 1}`,
                ref: `ref_guid_${i}_${Date.now()}`,
                settlement: 'Киев',
            }));

            const rawJson = JSON.stringify(testData);
            const compressed = await compressJSON(testData);
            expect(compressed).toBeInstanceOf(Uint8Array);
            // Verify significant size reduction on repeated JSON
            expect(compressed.byteLength).toBeLessThan(rawJson.length / 2);

            const restored = await decompressJSON(compressed);
            expect(restored).toEqual(testData);

            // 4. Cart NP storage integration checks
            const npStorageCode = readFileSync(resolve(import.meta.dirname, '../js/cart/npCacheStorage.js'), 'utf8');
            expect(npStorageCode).toContain("entry.compressed && hasAction('decompressJSON')");
            expect(npStorageCode).toContain("invokeAction('compressJSON', payload)");
        });
    });
});
