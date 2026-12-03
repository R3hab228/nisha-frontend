// @ts-check
// ==========================================
// NISHA STORE - MAIN VITE ENTRY POINT
// ==========================================

// 1. Инициализация всех внешних библиотек (ДОЛЖНА выполняться строго первой)
import './init-libs.js';

// 2. Единое реактивное хранилище состояния (Reactive State Store)
import '../js/core/store.js';

// 3. Фоновый поисковый воркер Fuse.js (Web Worker)
import '../js/core/search-worker-client.js';

// 4. Стили
import '../style.css';

// 5. Подключение конфигурации и базовых модулей ядра
import '../config.js';
import '../js/core/apiClient.js';
import '../js/core/helpers-core.js';
import '../js/core/theme.js';
import '../js/core/web-locks.js';
import '../js/core/i18n.js';
import '../js/ui/windows.js';
import '../js/ui/system-features.js';
import '../js/auth/auth.js';

// 5.1 Отложенная неблокирующая загрузка PWA-ядра (SW, Telemetry, Push, Pull-to-Refresh)
// Вынесено из критического чанка app-core, чтобы ускорить FCP/LCP, но стартует сразу после первого кадра
if (typeof window !== 'undefined') {
    let _pwaLoaded = false;
    const loadPwaChunk = () => {
        if (_pwaLoaded) return;
        _pwaLoaded = true;
        import('../js/core/pwa-network.js').catch(() => {});
    };
    if (typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(() => setTimeout(loadPwaChunk, 0));
    } else {
        setTimeout(loadPwaChunk, 0);
    }
}

// 6. Code Splitting: Ленивая подгрузка вторичных модулей (Товар, Поиск, Аналитика, Чекаут/НП, Предложка, Отзывы, Чат, Заказы)
import '../js/core/lazy-loader.js';

// 7. Основные модули витрины и оркестратор приложения
import '../js/catalog/catalog-core.js';
import '../js/cart/cart-core.js';
import '../js/profile/profile-core.js';
import '../app.js';

// 8. Отложенная загрузка некритичной аналитики и RUM (после первого рендера, 0 мс влияния на LCP)
if (typeof window !== 'undefined') {
    let _telemetryLoaded = false;
    const loadTelemetryChunks = () => {
        if (_telemetryLoaded) return;
        _telemetryLoaded = true;
        Promise.all([
            import('../js/core/analytics-feature-ui.js'),
            import('../js/core/analytics-vendors.js')
        ]).then(() => Promise.all([
            // @ts-ignore — IIFE script without ES exports (eval-compatible in security tests)
            import('../js/core/analytics.js'),
            import('../js/core/rum.js')
        ])).then(([analyticsMod]) => {
            const analyticsApi = (analyticsMod && /** @type {any} */ (analyticsMod).default) || window.analytics;
            if (analyticsApi && typeof analyticsApi.init === 'function') {
                analyticsApi.init();
            }
        }).catch(() => {});
    };
    if ('requestIdleCallback' in window) {
        window.requestIdleCallback(loadTelemetryChunks, { timeout: 1500 });
    } else {
        setTimeout(loadTelemetryChunks, 800);
    }
}

// 9. Vercel Speed Insights (Real User Monitoring: LCP, INP, CLS, TTFB)
import { injectSpeedInsights } from '@vercel/speed-insights';
if (typeof window !== 'undefined' && import.meta.env.PROD) {
    try {
        injectSpeedInsights();
    } catch {}
}

// 9. Пасхалка: заставка «Летающие окна» после 3 минут бездействия (только ПК с мышью; грузится в простое)
if (typeof window !== 'undefined') {
    const loadScreensaver = () => {
        import('../js/ui/screensaver.js').then((m) => m.initScreensaver()).catch(() => {});
    };
    if ('requestIdleCallback' in window) {
        window.requestIdleCallback(loadScreensaver, { timeout: 5000 });
    } else {
        setTimeout(loadScreensaver, 3000);
    }
}
