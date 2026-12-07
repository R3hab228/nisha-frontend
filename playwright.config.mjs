import { defineConfig, devices } from '@playwright/test';

// Cloudflare перед cdn.nisha-store.shop отвечает challenge (403 без CORS) на User-Agent с "HeadlessChrome",
// поэтому в headless-режиме запрос каталога падал с net::ERR_FAILED. Подставляем обычный UA десктопного Chrome
// той же версии, что и браузер Playwright (обновляется вместе с пакетом). Защиту Cloudflare для людей это не трогает.
const chromeUserAgent = devices['Desktop Chrome'].userAgent;

export default defineConfig({
    testDir: './e2e',
    timeout: 30000,
    retries: 1,
    reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
    use: {
        baseURL: 'http://127.0.0.1:4173',
        headless: true,
        userAgent: chromeUserAgent,
        viewport: { width: 1280, height: 800 },
    },
    expect: {
        toHaveScreenshot: {
            // Глушит бегущую строку и transition на каждом скриншоте.
            stylePath: './e2e/visual/freeze.css',
            animations: 'disabled',
            caret: 'hide',
            scale: 'css',
            // Допуск на сглаживание шрифтов: до 0.2% пикселей. Сдвиг блока или смена цвета его превышают.
            maxDiffPixelRatio: 0.002,
            threshold: 0.2,
        },
    },
    // Базовые снимки общие для всех ОС: их снимают и сверяют только в Docker-образе Playwright (Linux),
    // см. .github/workflows/visual.yml и npm run test:visual:docker.
    snapshotPathTemplate: '{testDir}/{testFileDir}/__screenshots__/{projectName}/{arg}{ext}',
    projects: [
        {
            // Живой smoke против продовых данных (ежедневно в .github/workflows/e2e-smoke.yml).
            name: 'smoke',
            testMatch: 'smoke.spec.js',
        },
        {
            // Скриншот-тесты: сеть замокана, данные из e2e/visual/fixtures.
            name: 'visual-desktop',
            testMatch: 'visual/**/*.spec.js',
            retries: 0,
            use: { viewport: { width: 1280, height: 800 } },
        },
        {
            name: 'visual-mobile',
            testMatch: 'visual/**/*.spec.js',
            retries: 0,
            use: {
                viewport: { width: 390, height: 844 },
                isMobile: true,
                hasTouch: true,
                userAgent: devices['Pixel 7'].userAgent,
            },
        },
    ],
    webServer: {
        command: 'npm run preview -- --host 127.0.0.1 --port 4173',
        url: 'http://127.0.0.1:4173',
        reuseExistingServer: !process.env.CI,
        timeout: 20000,
    },
});
