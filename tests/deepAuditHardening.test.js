import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import worker from '../scripts/cloudflare-image-worker.js';

const root = resolve(__dirname, '..');
const readRel = (rel) => readFileSync(resolve(root, rel), 'utf8');

describe('Deep Frontend Audit Hardening (Waves 1–3 Regression Suite)', () => {
    describe('Wave 1: Security, XSS, CSP, SW & Cloudflare Worker', () => {
        let mockCache;

        beforeEach(() => {
            mockCache = {
                match: vi.fn().mockResolvedValue(null),
                put: vi.fn().mockResolvedValue(undefined)
            };
            globalThis.caches = { default: mockCache };
        });

        it('sanitizeHtmlMediaUrl allows HTTP(S) and raster data:image base64 while rejecting javascript:, data:text/html, and data:image/svg+xml', async () => {
            const { sanitizeHtmlMediaUrl } = await import('../js/core/helpers-security-media.js');

            expect(sanitizeHtmlMediaUrl('https://cdn.nisha-store.shop/storage/v1/object/public/items-images/a.webp')).toContain('https://cdn.nisha-store.shop');
            expect(sanitizeHtmlMediaUrl('data:image/png;base64,iVBORw0KGgo=')).toMatch(/^data:image\/png;base64,/);
            expect(sanitizeHtmlMediaUrl('javascript:alert(1)')).toBeNull();
            expect(sanitizeHtmlMediaUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
            expect(sanitizeHtmlMediaUrl('data:image/svg+xml,<svg onload=alert(1)>')).toBeNull();
        });

        it('Cloudflare Image Worker blocks traversal, unknown buckets, strips auth headers & random cache-busting params, sandboxes SVG/HTML, and guards NaN width', async () => {
            const fetchSpy = vi.fn().mockResolvedValue(
                new Response('<svg></svg>', { status: 200, headers: { 'Content-Type': 'image/svg+xml' } })
            );
            globalThis.fetch = fetchSpy;

            // 1. Path traversal -> 403
            const travRes = await worker.fetch(
                new Request('https://cdn.nisha-store.shop/storage/v1/object/public/items-images/%2e%2e/secret.txt'),
                {},
                { waitUntil: vi.fn() }
            );
            expect(travRes.status).toBe(403);

            // 2. Non-allowlisted bucket -> 403
            const badBucketRes = await worker.fetch(
                new Request('https://cdn.nisha-store.shop/storage/v1/object/public/other-bucket/a.jpg'),
                {},
                { waitUntil: vi.fn() }
            );
            expect(badBucketRes.status).toBe(403);

            // 3. Strips Authorization/Cookie & arbitrary query params; adds CSP sandbox to SVG
            const svgReq = new Request('https://cdn.nisha-store.shop/storage/v1/object/public/items-images/logo.svg?rnd=99999&download=1', {
                headers: {
                    Authorization: 'Bearer secret-jwt',
                    Cookie: 'session=abc',
                    Accept: 'image/webp,*/*'
                }
            });
            const svgRes = await worker.fetch(svgReq, {}, { waitUntil: vi.fn() });
            expect(svgRes.status).toBe(200);
            expect(svgRes.headers.get('Content-Security-Policy')).toBe('sandbox');

            const forwardedHeaders = fetchSpy.mock.calls[0][1].headers;
            expect(forwardedHeaders.get('Authorization')).toBeNull();
            expect(forwardedHeaders.get('Cookie')).toBeNull();
            expect(forwardedHeaders.get('Accept')).toBe('image/webp,*/*');

            const cacheKeyReq = mockCache.match.mock.calls[0][0];
            expect(cacheKeyReq.url).toContain('download=1');
            expect(cacheKeyReq.url).not.toContain('rnd=99999');

            // 4. Non-numeric width does not pass NaN to cf.image
            fetchSpy.mockResolvedValueOnce(
                new Response('jpg', { status: 200, headers: { 'Content-Type': 'image/webp' } })
            );
            const nanRes = await worker.fetch(
                new Request('https://cdn.nisha-store.shop/storage/v1/object/public/items-images/1.jpg?w=abc&q=80'),
                {},
                { waitUntil: vi.fn() }
            );
            expect(nanRes.status).toBe(200);
            const cfImg = fetchSpy.mock.calls[1][1].cf.image;
            expect(cfImg.width).toBeUndefined();
        });

        it('CSP pins Supabase project host and drops unpkg/vercel.live/workers.dev wildcards across vercel.json and index.html', () => {
            const vercel = JSON.parse(readRel('vercel.json'));
            const rootHeaders = vercel.headers.find(h => h.source === '/(.*)').headers;
            const vercelCsp = rootHeaders.find(h => h.key === 'Content-Security-Policy').value;
            const htmlCsp = readRel('index.html').match(/<meta http-equiv=Content-Security-Policy content="([^"]+)">/)[1];

            for (const csp of [vercelCsp, htmlCsp]) {
                expect(csp).toContain("default-src 'self';");
                expect(csp).toContain('https://nmpuefxqtkhvtltdvllz.supabase.co');
                expect(csp).toContain('wss://nmpuefxqtkhvtltdvllz.supabase.co');
                expect(csp).toContain("form-action 'self'");
                expect(csp).not.toContain('*.supabase.co');
                expect(csp).not.toContain('*.workers.dev');
                expect(csp).not.toContain('unpkg.com');
                expect(csp).not.toContain('vercel.live');
            }
        });

        it('orders-render, terminal-modals, chat, app-runtime, and sw.js enforce XSS/RLS/PII/SW hardening contracts', () => {
            expect(readRel('js/orders/orders-render.js')).toContain("escHtml((String(order.id || '').split('-').at(0) || '').toUpperCase())");

            const termModals = readRel('js/core/helpers-terminal-modals.js');
            expect(termModals).toContain('ALLOW_DATA_ATTR: false');
            expect(termModals).not.toContain("'data-action'");
            expect(termModals).toContain('return escapeHtml(str);');

            const chatSrc = readRel('js/chat/chat.js');
            expect(chatSrc).toContain('ALLOW_DATA_ATTR: false');
            expect(chatSrc).toContain('escapeIlikeVal');

            const runtimeSrc = readRel('js/core/app-runtime.js');
            expect(runtimeSrc).toContain("localStorage.getItem('nisha_visitor_id')");
            expect(runtimeSrc).not.toContain("localStorage.getItem('nisha_client_id')");

            const swSrc = readRel('public/sw.js');
            expect(swSrc).toContain("url.hostname === 'nmpuefxqtkhvtltdvllz.supabase.co'");
            expect(swSrc).not.toContain("endsWith('.workers.dev')");
            expect(swSrc).toContain("networkResponse.type !== 'opaque'");
            expect(swSrc).toContain("parsed.protocol === 'https:' || parsed.protocol === 'http:'");

            const authSrc = readRel('js/profile/profile-auth.js');
            expect(authSrc).toContain('function clearSensitiveUserStorage');
            expect(authSrc).toContain("'nisha_drop_draft_v1'");
            expect(authSrc).toContain("'nisha_checkout_draft'");
        });
    });

    describe('Wave 2: Anti-Freeze, Memory Leaks & CSS/GPU', () => {
        it('removes invisible backdrop-filter on opaque mobile cart & card slider buttons and uses GPU scaleX toast timer', () => {
            const mobileCss = readRel('css/06-mobile.css');
            const cartBlock = mobileCss.slice(mobileCss.indexOf('.cart-dropdown {'), mobileCss.indexOf('.cart-dropdown.active'));
            expect(cartBlock).not.toContain('backdrop-filter');

            const sliderBtnLine = readRel('css/05-cart-footer-reviews-ui.css').match(/\.grid-slider-btn \{[^\n]+\}/)[0];
            expect(sliderBtnLine).not.toContain('backdrop-filter');

            const toastsCss = readRel('css/04-toasts.css');
            expect(toastsCss).toContain('@keyframes toastTimer { 0% { transform: scaleX(1); } 100% { transform: scaleX(0); } }');
        });

        it('verifies lazy-loader detaches intent listeners, pull-to-refresh checks .is-open, and catalog-sync uses limit(1000)', () => {
            const lazySrc = readRel('js/core/lazy-loader.js');
            expect(lazySrc).toContain("document.removeEventListener('pointerenter', warmModalOnIntent, true)");

            const ptrSrc = readRel('js/core/pwa-pull-refresh.js');
            expect(ptrSrc).toContain('.modal-overlay.is-open');
            expect(ptrSrc).toContain('__nishaPtrAbort');

            const syncSrc = readRel('js/catalog/catalog-sync.js');
            expect(syncSrc).toContain('.limit(1000)');
            expect(syncSrc).not.toContain('.limit(999)');

            const sessionSrc = readRel('js/profile/profile-session.js');
            expect(sessionSrc).toContain("unsubscribeUserRealtime");
            expect(sessionSrc).toContain("window.profileSelectedCityRef = { desktop: '', modal: '' }");
        });
    });

    describe('Wave 3: Logic Bugs, Race Conditions & Safari Compatibility', () => {
        it('fixes storage keys in app.js, app-broadcast.js, and pwa-push.js', () => {
            const appSrc = readRel('app.js');
            expect(appSrc).toContain("storage.getJSON('nisha_history', [])");
            expect(appSrc).not.toContain('nisha_view_history');

            const broadcastSrc = readRel('js/core/app-broadcast.js');
            expect(broadcastSrc).toContain("store.get('tourDone')");
            expect(broadcastSrc).toContain("localStorage.getItem('nisha_tour_done')");

            const pushSrc = readRel('js/core/pwa-push.js');
            expect(pushSrc).toContain("'nisha_push_sub_endpoint'");
        });

        it('enforces sequence guards and Safari fallbacks across web-locks, checkout, auth, product-modal, and product-state', async () => {
            const locksSrc = readRel('js/core/web-locks.js');
            expect(locksSrc).toContain("typeof Promise.withResolvers === 'function'");
            expect(locksSrc).toContain("window.addEventListener('pageshow'");

            const checkoutSrc = readRel('js/cart/checkout-submit.js');
            expect(checkoutSrc).toContain('errStatus >= 400 && errStatus < 500 && errStatus !== 404');
            expect(checkoutSrc).toContain("btnSubmit.style.color = ''");

            const authSrc = readRel('js/auth/auth.js');
            expect(authSrc).toContain('_phoneAuthCheckSeq');

            const modalSrc = readRel('js/product/product-modal.js');
            expect(modalSrc).toContain('_openModalReqSeq');

            globalThis.window = globalThis.window || {};
            const { productState, getActiveOpenedItem, setActiveOpenedItem } = await import('../js/product/product-state.js');
            setActiveOpenedItem({ id: 'test-1' });
            expect(getActiveOpenedItem()?.id).toBe('test-1');
            globalThis.window.currentOpenedItem = null;
            expect(getActiveOpenedItem()).toBeNull();
            expect(productState.currentOpenedItem).toBeNull();
        });
    });
});
