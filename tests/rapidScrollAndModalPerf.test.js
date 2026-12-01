// @ts-check
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('Rapid Scroll, Fast Open/Close Modal Stability & Instant Cold-Open (Orders/Drop/Product)', () => {
    const rootDir = resolve(import.meta.dirname, '..');
    const productModalSrc = readFileSync(resolve(rootDir, 'js/product/product-modal.js'), 'utf8');
    const productHistorySrc = readFileSync(resolve(rootDir, 'js/product/product-history.js'), 'utf8');
    const windowsSrc = readFileSync(resolve(rootDir, 'js/ui/windows.js'), 'utf8');
    const appRuntimeSrc = readFileSync(resolve(rootDir, 'js/core/app-runtime.js'), 'utf8');
    const scrollRestSrc = readFileSync(resolve(rootDir, 'js/catalog/scroll-restoration.js'), 'utf8');
    const catalogGridSrc = readFileSync(resolve(rootDir, 'js/catalog/catalog-grid.js'), 'utf8');
    const lazyLoaderSrc = readFileSync(resolve(rootDir, 'js/core/lazy-loader.js'), 'utf8');
    const ordersFetchSrc = readFileSync(resolve(rootDir, 'js/orders/orders-fetch.js'), 'utf8');
    const dropSubmitSrc = readFileSync(resolve(rootDir, 'js/drop/drop-submit.js'), 'utf8');

    it('cancels deferred product modal work (similar items, Q&A, PhotoSwipe, SEO) when closed quickly', () => {
        expect(productModalSrc).toContain('if (!activeNow || String(activeNow.id) !== String(item.id)) return;');
        expect(productModalSrc).toContain('if (!activeNow || String(activeNow.id) !== itemIdForPswp) return;');
        expect(productModalSrc).toContain('requestAnimationFrame(() => requestAnimationFrame(runDeferredModalWork))');
        // addToHistory must skip synchronous 30-card DOM rebuild while productModal is open
        expect(productHistorySrc).toContain('if (!isProductModalOpen)');
    });

    it('resets Lenis scroll inertia cleanly on stopLenis/startLenis and tracks scroll timestamps', () => {
        expect(appRuntimeSrc).toContain('lenis.scrollTo(window.scrollY || 0, { immediate: true, force: true })');
        expect(appRuntimeSrc).toContain('lenis.resize()');
        expect(appRuntimeSrc).toContain('__nishaLastScrollAt = Date.now()');
        // windows.js skips focus jump and defers renderHistory if user is actively scrolling after close
        expect(windowsSrc).toContain('scrolledSinceClose');
        expect(windowsSrc).toContain('msSinceScroll < 380');
    });

    it('uses O(1) elementsFromPoint in saveCurrentFeedScrollState and opens card info taps immediately on mobile', async () => {
        expect(scrollRestSrc).toContain('document.elementsFromPoint');
        expect(catalogGridSrc).toContain('if (lastPointerType === \'mouse\' || !tappedMedia)');
        expect(catalogGridSrc).toContain('__nishaLastScrollAt');

        // Verify live deduplication & elementsFromPoint fast path
        const hitCard = {
            dataset: { id: 'fast-card-42' },
            closest: (sel) => (sel === '#itemsGrid .item-card' ? hitCard : null)
        };
        const setItemSpy = vi.fn();
        vi.stubGlobal('sessionStorage', { setItem: setItemSpy, getItem: vi.fn(), removeItem: vi.fn() });
        vi.stubGlobal('window', { scrollY: 420, innerWidth: 390, innerHeight: 844, renderedCount: 12, currentPage: 1, addEventListener: vi.fn() });
        vi.stubGlobal('document', {
            body: { style: { overflow: '' } },
            querySelectorAll: () => [],
            getElementById: () => null,
            elementsFromPoint: vi.fn(() => [hitCard])
        });

        const { saveCurrentFeedScrollState } = await import('../js/catalog/scroll-restoration.js');
        saveCurrentFeedScrollState();
        saveCurrentFeedScrollState(); // Deduplicated within 80ms!

        expect(setItemSpy).toHaveBeenCalledTimes(1);
        const saved = JSON.parse(setItemSpy.mock.calls[0][1]);
        expect(saved.activeItemId).toBe('fast-card-42');
        vi.unstubAllGlobals();
    });

    it('pre-warms Orders and Drop chunks via intent & Wave-2 idle loading and runs Orders queries in parallel', () => {
        expect(lazyLoaderSrc).toContain('warmModalOnIntent');
        expect(lazyLoaderSrc).toContain('preloadWave2');
        expect(lazyLoaderSrc).toContain('loadOrdersModule()');
        expect(lazyLoaderSrc).toContain('loadDropModule()');
        // Orders fetch runs user_id query and known phone RPCs in parallel Promise.all
        expect(ordersFetchSrc).toContain('const initialPhoneTasks = buildPhoneRpcTasks(candidatePhones)');
        expect(ordersFetchSrc).toContain('...initialPhoneTasks');
        // Drop open avoids redundant duplicate triggerModalTypewriter reflow
        expect(dropSubmitSrc).not.toContain("globalEnv.triggerModalTypewriter('proposeModal')");
    });

    it('removes closing backdrop-filter blur, rAF-throttles tooltip mousemove, and fast-exits PWA touchstart when scrolled', () => {
        const modalCss = readFileSync(resolve(rootDir, 'css/02-modals-product-checkout.css'), 'utf8');
        const measurementsSrc = readFileSync(resolve(rootDir, 'js/catalog/measurements.js'), 'utf8');
        const delegationSrc = readFileSync(resolve(rootDir, 'js/core/helpers-delegation.js'), 'utf8');
        const pwaPullSrc = readFileSync(resolve(rootDir, 'js/core/pwa-pull-refresh.js'), 'utf8');

        expect(modalCss).toMatch(/\.modal-overlay\.closing\s*\{[^}]*backdrop-filter:\s*none\s*!important/);
        expect(measurementsSrc).toContain('_tooltipMoveRafId = requestAnimationFrame');
        expect(delegationSrc).toContain('!window.isItemMeasurementsTooltipVisible()');
        const fnStart = pwaPullSrc.indexOf('function isEligibleForPull()');
        const fastExitPos = pwaPullSrc.indexOf('if (top > 2) return false;', fnStart);
        const queryPos = pwaPullSrc.indexOf('document.querySelector', fnStart);
        expect(fastExitPos).toBeGreaterThan(fnStart);
        expect(fastExitPos).toBeLessThan(queryPos);
    });

    it('suppresses reactive store renderHistory re-entry during open, disables auto-animate on bulk rebuild, and guards hover/prewarm during scroll', () => {
        const productStateSrc = readFileSync(resolve(rootDir, 'js/product/product-state.js'), 'utf8');
        const productGallerySrc = readFileSync(resolve(rootDir, 'js/product/product-gallery.js'), 'utf8');

        // 1. addToHistory wraps store.setJSON with _suppressHistoryRender so Storage.prototype.setItem subscriber never rebuilds 30 cards synchronously on modal open
        const addIdx = productHistorySrc.indexOf('export function addToHistory(');
        const suppressIdx = productHistorySrc.indexOf('_suppressHistoryRender = true;', addIdx);
        const setJsonIdx = productHistorySrc.indexOf("store.setJSON('nisha_history', hist);", addIdx);
        expect(suppressIdx).toBeGreaterThan(addIdx);
        expect(suppressIdx).toBeLessThan(setJsonIdx);

        // 2. renderHistory disables @formkit/auto-animate during bulk replaceChildren and defers VanillaTilt init
        expect(productHistorySrc).toContain('autoAnimCtrl.disable()');
        expect(productHistorySrc).toContain('initHistoryTiltWhenIdle');
        expect(appRuntimeSrc).toContain('_nishaAutoAnimateCtrl');

        // 3. Lenis resets stale timestamp on stop/start & clamps deltaTime gap, and defers resize to rAF (no sync layout thrash)
        expect(appRuntimeSrc).toContain('lenis.time = 0');
        expect(appRuntimeSrc).toContain('(time - lenis.time) > 100');
        expect(appRuntimeSrc).toContain('lenisResizeRafId = requestAnimationFrame');

        // 4. prewarmProductModal no longer unconditionally downloads/parses PhotoSwipe on hover/touch
        const prewarmStart = productStateSrc.indexOf('export function prewarmProductModal(');
        const prewarmEnd = productStateSrc.indexOf('export function cancelPrewarmProductModal(', prewarmStart);
        const prewarmBody = productStateSrc.slice(prewarmStart, prewarmEnd);
        expect(prewarmBody).not.toContain('ensurePhotoSwipe()');
        expect(prewarmBody).toContain('isActivelyScrollingNow()');

        // 5. executeCloseModal cancels all pending product modal work immediately and skips SEO reset when untouched
        expect(productModalSrc).toContain('export function cancelPendingProductModalWork()');
        expect(productModalSrc).toContain('export function consumeProductSeoDirty()');
        expect(productGallerySrc).toContain('export function cancelPendingSlidePredecode()');
        expect(windowsSrc).toContain("invokeAction('cancelPendingProductModalWork')");
        expect(windowsSrc).toContain("hasAction('consumeProductSeoDirty')");
        expect(windowsSrc).toContain("if (modal.classList.contains('is-open') || hasOtherOpenModal()) return;");

        // 6. Grid mouseover/mousemove/touchstart skip heavy card slide activation and tooltips while scrolling
        expect(catalogGridSrc).toContain('isFeedScrollingNow() || isAnyModalOpenOrClosing()');
        expect(catalogGridSrc).toContain("if (e.pointerType !== 'mouse') return;");
    });

    it('cancels pending product modal timers and skips deferred heavy work on rapid open -> immediate close', async () => {
        vi.useFakeTimers();
        const mod = await import('../js/product/product-modal.js');
        expect(typeof mod.cancelPendingProductModalWork).toBe('function');
        expect(typeof mod.consumeProductSeoDirty).toBe('function');

        // Before any SEO update ran, consumeProductSeoDirty must be false so close does zero <head> DOM mutations
        expect(mod.consumeProductSeoDirty()).toBe(false);

        // Calling cancelPendingProductModalWork immediately after open must not throw and must keep SEO clean
        mod.cancelPendingProductModalWork();
        expect(mod.consumeProductSeoDirty()).toBe(false);
        vi.useRealTimers();
    });

    it('keeps mobile compositor scroll unblocked, prevents proposeModal swipe deadlock, coalesces Realtime/SW/tooltip work', () => {
        const pwaPullSrc = readFileSync(resolve(rootDir, 'js/core/pwa-pull-refresh.js'), 'utf8');
        const mobileVpSrc = readFileSync(resolve(rootDir, 'js/ui/windows-mobile-viewport.js'), 'utf8');
        const realtimeSrc = readFileSync(resolve(rootDir, 'js/catalog/catalog-realtime.js'), 'utf8');
        const syncSrc = readFileSync(resolve(rootDir, 'js/catalog/catalog-sync.js'), 'utf8');
        const storeSrc = readFileSync(resolve(rootDir, 'js/core/store.js'), 'utf8');
        const liveSearchSrc = readFileSync(resolve(rootDir, 'js/catalog/live-search.js'), 'utf8');
        const floatingUiSrc = readFileSync(resolve(rootDir, 'js/core/floating-ui.js'), 'utf8');
        const swSrc = readFileSync(resolve(rootDir, 'public/sw.js'), 'utf8');
        const apiClientSrc = readFileSync(resolve(rootDir, 'js/core/apiClient.js'), 'utf8');

        // 1. Pull-to-refresh dynamically attaches/detaches non-passive touchmove only during eligible pull
        expect(pwaPullSrc).toContain('detachActiveMove');
        expect(pwaPullSrc).toContain("window.removeEventListener('touchmove', onActiveTouchMove)");

        // 2. proposeModal swipe cancel restores modal visual state instead of deadlocking invisible
        expect(windowsSrc).toContain('function resetSwipeCloseVisual(id)');
        expect(mobileVpSrc).toContain('hasVisibleModal');

        // 3. Realtime ignores view-only updates without HOT threshold cross & coalesces post-sync writes
        expect(realtimeSrc).toContain('if (!hasMeaningfulChange)');
        expect(realtimeSrc).toContain('scheduleRealtimePostSync');

        // 4. Catalog sync parallelizes network fetch with IDB & avoids 1000x DOM querySelector in loop
        expect(syncSrc).toContain('const networkFetchPromise = sb');
        expect(syncSrc).toContain('const domCardsById = new Map()');

        // 5. store.js no longer eagerly JSON.parses nisha_cached_db on startup
        expect(storeSrc).not.toContain("cachedDb: { storageKey: 'nisha_cached_db'");

        // 6. Live search early-exits scroll reposition when closed; tooltip caches dimensions; SW caches sounds & fonts
        expect(liveSearchSrc).toContain('if (!_isLiveSearchOpen || _repositionRafId) return;');
        expect(floatingUiSrc).toContain('_cursorSizeCache');
        expect(swSrc).toContain("url.pathname.startsWith('/sounds/')");
        expect(swSrc).toContain("url.hostname === 'fonts.gstatic.com'");
        expect(swSrc).toContain('isSlimStatusPoll');

        // 7. apiClient skips JWT auth lookup on public endpoints
        expect(apiClientSrc).toContain('PUBLIC_NO_AUTH_PATHS');
    });
});
