import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';
import { readPwaNetworkSource } from './helpers/readPwaNetworkSource.js';

describe('Service Worker & PWA Cache Automation', () => {
    const rootSwPath = resolve(process.cwd(), 'sw.js');
    const publicSwPath = resolve(process.cwd(), 'public', 'sw.js');
    const distSwPath = resolve(process.cwd(), 'dist', 'sw.js');

    it('public/sw.js exists and defines automated BUILD_ID and dynamic CACHE_NAME', () => {
        expect(existsSync(publicSwPath)).toBe(true);
        const content = readFileSync(publicSwPath, 'utf8');

        expect(content).toContain("const BUILD_ID = '__BUILD_ID__'");
        expect(content).toContain("const CACHE_NAME = 'nisha-cache-' + BUILD_ID");
        expect(content).toContain("url.hostname === 'accounts.google.com'");
        expect(content).toContain("url.pathname.startsWith('/api/')");
    });

    it('root sw.js is synchronized with public/sw.js template', () => {
        expect(existsSync(rootSwPath)).toBe(true);
        const rootContent = readFileSync(rootSwPath, 'utf8');
        const publicContent = readFileSync(publicSwPath, 'utf8');

        expect(rootContent).toBe(publicContent);
    });

    it('dist/sw.js has __BUILD_ID__ replaced with commit hash and timestamp', () => {
        if (!existsSync(distSwPath)) {
            // Если dist еще не собран в данной среде, пропускаем проверку дистрибутива
            return;
        }
        const distContent = readFileSync(distSwPath, 'utf8');

        // __BUILD_ID__ не должен оставаться сырым маркером в финальном бандле
        expect(distContent).not.toContain("'__BUILD_ID__'");
        
        // Должно начинаться с префикса git хеша или 'build-'
        const match = distContent.match(/const BUILD_ID = '([^']+)'/);
        expect(match).not.toBeNull();
        const buildId = match[1];
        expect(buildId.length).toBeGreaterThan(6);
        expect(buildId).toContain('-');
    });

    it('pwa-network.js uses APP_BUILD_ID to form dynamic cache version and SW URL', () => {
        const pwaPath = resolve(process.cwd(), 'js', 'core', 'pwa-network.js');
        expect(existsSync(pwaPath)).toBe(true);
        const pwaContent = readPwaNetworkSource();

        expect(pwaContent).toContain("const APP_BUILD_ID = (typeof __BUILD_ID__ !== 'undefined') ? __BUILD_ID__ : 'dev'");
        expect(pwaContent).toContain("const APP_SW_VERSION = 'nisha-cache-' + APP_BUILD_ID");
        expect(pwaContent).toContain("const SW_SCRIPT_URL = '/sw.js?b=' + encodeURIComponent(APP_BUILD_ID)");
    });

    it('sw.js bypasses external trackers (clarity, tiktok) and avoids AbortError controller aborts', () => {
        const content = readFileSync(publicSwPath, 'utf8');

        // Проверяем, что сторонние домены не перехватываются
        expect(content).toContain('!isSameOrigin && !isAllowedCdn && !isAllowedBackend');
        // Проверяем отсутствие AbortController и опасного re-throw в respondWith
        expect(content).not.toContain('AbortController');
        expect(content).not.toContain('throw err;');
    });

    it('sw.js ensures push notifications use square v12 icons and badge and safely rewrite any HTTP(S) target onto PROD_ORIGIN while rejecting non-HTTP schemes', () => {
        const content = readFileSync(publicSwPath, 'utf8');

        expect(content).toContain('/icon-192.png?v=12');
        expect(content).toContain('/badge.png?v=12');
        expect(content).toContain("parsed.protocol === 'https:' || parsed.protocol === 'http:'");
        expect(content).toContain('new URL(parsed.pathname + parsed.search + parsed.hash, PROD_ORIGIN).href');
    });

    it('sw.js performs parallel pre-caching of STATIC_URLS during install via Promise.allSettled', () => {
        const content = readFileSync(publicSwPath, 'utf8');

        expect(content).toContain('Promise.allSettled');
        expect(content).toContain('STATIC_URLS.map');
        expect(content).not.toMatch(/for\s*\(\s*const\s+url\s+of\s+STATIC_URLS\s*\)\s*\{\s*await\s+cache\.add/);
    });

    it('sw.js enables Navigation Preload during activate and leverages event.preloadResponse on navigate', () => {
        const content = readFileSync(publicSwPath, 'utf8');

        expect(content).toContain('self.registration.navigationPreload.enable()');
        expect(content).toContain("event.request.mode === 'navigate'");
        expect(content).toContain('event.preloadResponse');
    });

    it('sw.js covers cdn.nisha-store.shop in isAllowedBackend, isSupabaseRestApi, and isImage', () => {
        for (const swFile of [rootSwPath, publicSwPath]) {
            const content = readFileSync(swFile, 'utf8');
            const backendBlock = content.match(/const isAllowedBackend\s*=\s*\(([\s\S]*?)\);/);
            const restBlock = content.match(/const isSupabaseRestApi\s*=\s*\(([\s\S]*?)\)\s*&&/);
            const imageBlock = content.match(/const isImage\s*=\s*\(([\s\S]*?)\)\s*&&/);

            expect(backendBlock?.[1]).toContain("'cdn.nisha-store.shop'");
            expect(restBlock?.[1]).toContain("'cdn.nisha-store.shop'");
            expect(imageBlock?.[1]).toContain("'cdn.nisha-store.shop'");
        }
    });

    it('sw.js defers skipWaiting until explicit SKIP_WAITING message and bypasses stale cache on reload', () => {
        const content = readFileSync(rootSwPath, 'utf8');
        const installBlock = content.match(/self\.addEventListener\('install',\s*event\s*=>\s*\{([\s\S]*?)\n\}\);/);
        expect(installBlock?.[1]).not.toContain('self.skipWaiting()');
        expect(content).toContain("if (event.data.type === 'SKIP_WAITING')");
        expect(content).toContain("event.request.cache !== 'reload'");
    });

    it('early-init.js clears nisha-cache-* before stale-chunk reload and handles CSS fallback failure', () => {
        const earlyInitPath = resolve(process.cwd(), 'public/early-init.js');
        const content = readFileSync(earlyInitPath, 'utf8');
        expect(content).toContain("k.indexOf('nisha-cache-') === 0");
        expect(content).toContain('fallbackLink.onerror');
        expect(content).toContain('Unable to preload CSS');
    });

    it('sw.js serves brand push icons Cache-First from persistent IMAGE_CACHE and prewarms icons in push handler', () => {
        for (const swFile of [rootSwPath, publicSwPath]) {
            const content = readFileSync(swFile, 'utf8');
            expect(content).toContain('PUSH_ICON_URLS');
            expect(content).toContain('const isBrandIcon =');
            expect(content).toContain('ensurePushAssetCached(options.icon)');
            expect(content).toContain('ensurePushAssetCached(options.badge)');
        }

        const vercelConfig = JSON.parse(readFileSync(resolve(process.cwd(), 'vercel.json'), 'utf8'));
        const iconRule = vercelConfig.headers.find(h => h.source === '/(icon.*|badge.*)');
        const cacheControl = iconRule?.headers.find(h => h.key === 'Cache-Control')?.value || '';
        expect(cacheControl).toContain('max-age=86400');
        expect(cacheControl).not.toContain('max-age=0');
    });
});
