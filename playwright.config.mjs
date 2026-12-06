import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
    testDir: './e2e',
    timeout: 30000,
    retries: 1,
    use: {
        baseURL: 'http://127.0.0.1:4173',
        headless: true,
        // Cloudflare на cdn.nisha-store.shop отдаёт challenge (403 без CORS) на User-Agent "HeadlessChrome",
        // из-за чего запрос каталога падает с net::ERR_FAILED. Обычный UA десктопного Chrome его обходит.
        userAgent: devices['Desktop Chrome'].userAgent,
        viewport: { width: 1280, height: 800 }
    },
    webServer: {
        command: 'npm run preview -- --host 127.0.0.1 --port 4173',
        url: 'http://127.0.0.1:4173',
        reuseExistingServer: !process.env.CI,
        timeout: 20000
    }
});
