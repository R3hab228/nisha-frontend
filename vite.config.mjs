import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { sentryVitePlugin } from '@sentry/vite-plugin';
import { syncLocales } from './scripts/sync-locales.mjs';
import { buildPagesHeaders } from './scripts/pages-headers.mjs';

function resolveCommitHash() {
    if (process.env.VERCEL_GIT_COMMIT_SHA) {
        return process.env.VERCEL_GIT_COMMIT_SHA.slice(0, 8);
    }
    if (process.env.GITHUB_SHA) {
        return process.env.GITHUB_SHA.slice(0, 8);
    }
    try {
        return execSync('git rev-parse --short HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
            .trim()
            .slice(0, 8);
    } catch {
        return 'build';
    }
}

// Уникальный ID каждой сборки: сочетает git-хеш коммита и таймстемп сборки.
// Гарантирует, что URL и имя кэша Service Worker обновляются автоматически при каждом деплое
// и всегда прослеживаются до конкретного коммита.
const COMMIT_HASH = resolveCommitHash() || 'build';
const BUILD_ID = `${COMMIT_HASH}-${Date.now().toString(36)}`;
const SENTRY_RELEASE = `nisha-store@${COMMIT_HASH}`;

// Подставляет BUILD_ID в готовый dist/sw.js
function swBuildIdPlugin() {
    return {
        name: 'nisha-sw-build-id',
        configureServer(server) {
            server.middlewares.use((req, res, next) => {
                const cleanUrl = (req.url || '').split('?')[0];
                if (cleanUrl === '/sw.js') {
                    const swPath = resolve(import.meta.dirname, 'public', 'sw.js');
                    if (existsSync(swPath)) {
                        const src = readFileSync(swPath, 'utf8');
                        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
                        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
                        return res.end(src.replaceAll('__BUILD_ID__', BUILD_ID));
                    }
                }
                next();
            });
        },
        closeBundle() {
            const swDistPath = resolve(import.meta.dirname, 'dist', 'sw.js');
            if (existsSync(swDistPath)) {
                const src = readFileSync(swDistPath, 'utf8');
                writeFileSync(swDistPath, src.replaceAll('__BUILD_ID__', BUILD_ID));
            }
        },
    };
}

// Пишет dist/_headers для Cloudflare Pages из vercel.json (те же CSP/HSTS/кэш), чтобы зеркало на *.pages.dev
// не отдавалось без заголовков безопасности. На Vercel файл не используется.
function pagesHeadersPlugin() {
    return {
        name: 'nisha-pages-headers',
        apply: 'build',
        closeBundle() {
            const vercelJson = JSON.parse(readFileSync(resolve(import.meta.dirname, 'vercel.json'), 'utf8'));
            writeFileSync(resolve(import.meta.dirname, 'dist', '_headers'), buildPagesHeaders(vercelJson));
        },
    };
}

// Жёсткий бюджет размера чанков вместо общего предупреждения Vite:
// любой JS-чанк больше CHUNK_BUDGET_KB валит сборку, кроме явно разрешённых ленивых чанков.
// feature-heic (~3.2 MB, WASM-декодер libheif) грузится ТОЛЬКО когда пользователь выбрал .heic/.heif,
// а нативный декодер браузера не справился; декодирование идёт во внутреннем Web Worker библиотеки.
const CHUNK_BUDGET_KB = 1000;
const LAZY_OVERSIZED_CHUNKS = new Set(['feature-heic']);
function chunkBudgetPlugin() {
    return {
        name: 'nisha-chunk-budget',
        apply: 'build',
        generateBundle(_options, bundle) {
            const violations = [];
            for (const output of Object.values(bundle)) {
                if (output.type !== 'chunk') continue;
                const sizeKb = Buffer.byteLength(output.code, 'utf8') / 1024;
                if (sizeKb > CHUNK_BUDGET_KB && !LAZY_OVERSIZED_CHUNKS.has(output.name)) {
                    violations.push(`${output.fileName} (${sizeKb.toFixed(0)} kB)`);
                }
                if (LAZY_OVERSIZED_CHUNKS.has(output.name) && output.isEntry) {
                    violations.push(`${output.fileName}: большой чанк не должен быть точкой входа`);
                }
            }
            if (violations.length > 0) {
                this.error(
                    `[chunk-budget] Чанки больше ${CHUNK_BUDGET_KB} kB: ${violations.join(', ')}. Разделите код или добавьте ленивый чанк в LAZY_OVERSIZED_CHUNKS осознанно.`
                );
            }
        },
    };
}

// Безопасная минификация HTML в production-сборке:
// сохраняет <script>, <style>, <textarea>, <pre> и пробелы между inline-тегами на одной строке,
// сжимает JSON-LD/speculationrules, комментарии и межстрочные отступы.
function minifyHtmlPlugin() {
    return {
        name: 'nisha-minify-html',
        apply: 'build',
        transformIndexHtml: {
            order: 'post',
            handler(html) {
                const preserved = [];
                const mask = chunk => {
                    const token = `__NISHA_HTML_PRESERVE_${preserved.length}__`;
                    preserved.push(chunk);
                    return token;
                };

                let out = html.replace(
                    /<(script|style|textarea|pre)(\b[^>]*)>([\s\S]*?)<\/\1>/gi,
                    (full, tag, attrs, inner) => {
                        if (
                            /^script$/i.test(tag) &&
                            /type\s*=\s*["']?(?:application\/ld\+json|speculationrules)["']?/i.test(attrs)
                        ) {
                            try {
                                const compactJson = JSON.stringify(JSON.parse(inner));
                                return mask(`<${tag}${attrs}>${compactJson}</${tag}>`);
                            } catch {
                                return mask(full);
                            }
                        }
                        return mask(full);
                    }
                );

                // Strip non-conditional HTML comments
                out = out.replace(/<!--(?!\[if)[\s\S]*?-->/g, '');
                // Trim per-line indentation and drop blank lines
                out = out.replace(/^[ \t]+|[ \t]+$/gm, '');
                // Collapse newline-separated tag boundaries while preserving same-line inline spaces
                out = out.replace(/>\s*\r?\n+\s*</g, '><');
                out = out.replace(/\r?\n+/g, '\n');

                // Restore protected blocks
                out = out.replace(/__NISHA_HTML_PRESERVE_(\d+)__/g, (_, idx) => preserved[Number(idx)] ?? '');
                return out.trim();
            },
        },
    };
}

// Автоматически синхронизирует канонические locales/{ua,ru,en}.json
// в public/locales/*.json, locales.json и public/locales.json перед сборкой и в dev-режиме
function syncLocalesPlugin() {
    const rootDir = import.meta.dirname;
    const localesDir = resolve(rootDir, 'locales');
    return {
        name: 'nisha-sync-locales',
        buildStart() {
            syncLocales(rootDir);
        },
        configureServer(server) {
            syncLocales(rootDir);
            server.watcher.add(localesDir);
            server.watcher.on('change', changedPath => {
                if (changedPath.startsWith(localesDir) && changedPath.endsWith('.json')) {
                    try {
                        syncLocales(rootDir);
                    } catch (err) {
                        console.warn('[nisha-sync-locales]', err?.message || err);
                    }
                }
            });
        },
    };
}

// Имя чанка для модуля (раньше это была функция output.manualChunks).
// В Vite 8 (Rolldown) manualChunks превращается в ОДНУ группу, которая забирает модуль вместе со всеми
// его зависимостями, даже если им назначен другой чанк. Из-за этого ленивый app-checkout забирал общие
// хелперы, и чанки оформления заказа, корзины и профиля попадали в modulepreload первой загрузки.
// Теперь каждое имя — отдельная группа с приоритетом из CHUNK_GROUP_ORDER (см. build.rollupOptions.output).
function chunkNameFor(id) {
    if (id.includes('node_modules')) {
        if (id.includes('@supabase')) return 'vendor-supabase';
        if (id.includes('i18next')) return 'vendor-i18n';
        if (id.includes('photoswipe')) return 'feature-photoswipe';
        if (id.includes('driver.js')) return 'feature-driver';
        if (id.includes('sortablejs')) return 'feature-sortable';
        if (id.includes('jsbarcode')) return 'feature-jsbarcode';
        if (id.includes('lenis')) return 'feature-lenis';
        if (id.includes('fuse.js')) return 'feature-fuse';
        if (id.includes('imask')) return 'feature-imask';
        if (id.includes('heic-to')) return 'feature-heic';
        // Replay (rrweb) идёт отдельным ленивым чанком, чтобы не утяжелять основной Sentry.
        if (id.includes('@sentry/replay') || id.includes('@sentry-internal/replay')) {
            return 'feature-sentry-replay';
        }
        if (id.includes('@sentry')) return 'feature-sentry';
        if (id.includes('@floating-ui')) return 'feature-floating-ui';
        // web-vitals нужен и RUM-аналитике, и Sentry: отдельный маленький чанк, чтобы одно не тянуло другое.
        if (id.includes('web-vitals')) return 'feature-web-vitals';
        if (id.includes('dompurify')) return 'vendor-dompurify';
        return 'vendor';
    }
    if (id.includes('/js/core/sentry-replay.js') || id.includes('\\js\\core\\sentry-replay.js')) {
        return 'feature-sentry-replay';
    }
    if (id.includes('/js/core/sentry-replay-config') || id.includes('\\js\\core\\sentry-replay-config')) {
        return 'app-pwa';
    }
    if (id.includes('/js/core/sentry-sdk') || id.includes('\\js\\core\\sentry-sdk')) {
        return 'feature-sentry';
    }
    if (id.includes('/js/core/sound-effects') || id.includes('\\js\\core\\sound-effects')) {
        return 'app-sound';
    }
    if (
        id.includes('/js/core/measurements-core') ||
        id.includes('\\js\\core\\measurements-core') ||
        id.includes('/js/catalog/measurements') ||
        id.includes('\\js\\catalog\\measurements')
    ) {
        return 'app-measurements';
    }
    if (
        id.includes('/js/core/analytics') ||
        id.includes('\\js\\core\\analytics') ||
        id.includes('/js/core/rum') ||
        id.includes('\\js\\core\\rum')
    ) {
        return 'app-analytics';
    }
    // Общие хелперы нужны на старте: отдельный чанк, чтобы app-core оставался в бюджете,
    // а хелперы не «приклеивались» к ленивому оформлению заказа.
    if (
        id.includes('/js/core/helpers-') ||
        id.includes('\\js\\core\\helpers-') ||
        id.includes('/js/core/currency') ||
        id.includes('\\js\\core\\currency') ||
        id.includes('/src/modules/') ||
        id.includes('\\src\\modules\\')
    ) {
        return 'app-helpers';
    }
    // Маленькое состояние корзины/профиля и auth.js (Turnstile, OTP-флаги) читаются синхронно
    // с первого кадра, поэтому грузятся сразу. Тяжёлые UI корзины, профиля и чекаута ленивые.
    if (
        id.includes('/js/cart/cart-state') ||
        id.includes('\\js\\cart\\cart-state') ||
        id.includes('/js/cart/checkout-phone-gate') ||
        id.includes('\\js\\cart\\checkout-phone-gate') ||
        id.includes('/js/profile/profile-state') ||
        id.includes('\\js\\profile\\profile-state') ||
        id.includes('/js/auth/auth.js') ||
        id.includes('\\js\\auth\\auth.js')
    ) {
        return 'app-session';
    }
    if (id.includes('/js/core/pwa-') || id.includes('\\js\\core\\pwa-')) {
        return 'app-pwa';
    }
    if (id.includes('/js/core/') || id.includes('\\js\\core\\')) {
        return 'app-core';
    }
    if (id.includes('/js/catalog/live-search') || id.includes('\\js\\catalog\\live-search')) {
        return 'app-search';
    }
    if (id.includes('/js/catalog/catalog-ui-info') || id.includes('\\js\\catalog\\catalog-ui-info')) {
        return 'app-catalog-info';
    }
    if (id.includes('/js/catalog/') || id.includes('\\js\\catalog\\')) {
        return 'app-catalog';
    }
    // Хелперы Новой Почты нужны и чекауту, и модалке профиля: свой чанк, чтобы профиль не тянул весь чекаут.
    if (id.includes('/js/cart/novaposhta-helpers') || id.includes('\\js\\cart\\novaposhta-helpers')) {
        return 'app-novaposhta';
    }
    if (
        id.includes('/js/cart/checkout-') ||
        id.includes('\\js\\cart\\checkout-') ||
        id.includes('/js/cart/novaposhta-delivery') ||
        id.includes('\\js\\cart\\novaposhta-delivery') ||
        id.includes('/js/cart/novaposhta-city-detect') ||
        id.includes('\\js\\cart\\novaposhta-city-detect') ||
        id.includes('/js/cart/npCacheStorage') ||
        id.includes('\\js\\cart\\npCacheStorage') ||
        id.includes('/js/auth/auth-otp-flow') ||
        id.includes('\\js\\auth\\auth-otp-flow')
    ) {
        return 'app-checkout';
    }
    if (id.includes('/js/cart/') || id.includes('\\js\\cart\\')) {
        return 'app-cart';
    }
    if (id.includes('/js/product/') || id.includes('\\js\\product\\')) {
        return 'app-product';
    }
    if (
        id.includes('/js/profile/profile-modal-bundle') ||
        id.includes('\\js\\profile\\profile-modal-bundle') ||
        id.includes('/js/profile/profile-contacts') ||
        id.includes('\\js\\profile\\profile-contacts') ||
        id.includes('/js/profile/profile-delivery') ||
        id.includes('\\js\\profile\\profile-delivery') ||
        id.includes('/js/profile/profile-np-delivery') ||
        id.includes('\\js\\profile\\profile-np-delivery')
    ) {
        return 'app-profile-modal';
    }
    if (
        id.includes('/js/profile/') ||
        id.includes('\\js\\profile\\') ||
        id.includes('/js/auth/') ||
        id.includes('\\js\\auth\\')
    ) {
        return 'app-profile';
    }
    if (id.includes('/js/ui/') || id.includes('\\js\\ui\\')) {
        return 'app-ui';
    }
}

// Порядок захвата модулей: группа выше по списку забирает модули первой (вместе с их зависимостями).
// Сначала библиотеки, потом то, что нужно на старте, и только потом ленивые чанки. Так ленивый чанк
// не может забрать общий модуль и стать обязательным для первой загрузки, а граф чанков остаётся без циклов
// (порядок выполнения модулей как в исходниках). Новое имя из chunkNameFor нужно добавить и сюда.
const CHUNK_GROUP_ORDER = [
    // Библиотеки
    'vendor-supabase',
    'vendor-i18n',
    'vendor-dompurify',
    'feature-photoswipe',
    'feature-driver',
    'feature-sortable',
    'feature-jsbarcode',
    'feature-lenis',
    'feature-fuse',
    'feature-imask',
    'feature-heic',
    'feature-floating-ui',
    'feature-web-vitals',
    'vendor',
    // Первая загрузка
    'app-helpers',
    'app-core',
    'app-session',
    'app-ui',
    'app-catalog',
    // Ленивые чанки
    'app-pwa',
    'feature-sentry',
    'feature-sentry-replay',
    'app-analytics',
    'app-sound',
    'app-measurements',
    'app-search',
    'app-catalog-info',
    'app-novaposhta',
    'app-cart',
    'app-product',
    'app-checkout',
    'app-profile',
    'app-profile-modal',
];

export default defineConfig({
    publicDir: 'public',
    resolve: {
        alias: {
            '@': resolve(import.meta.dirname, 'src'),
            '@modules': resolve(import.meta.dirname, 'src/modules'),
        },
    },
    define: {
        __BUILD_ID__: JSON.stringify(BUILD_ID),
        __SENTRY_RELEASE__: JSON.stringify(SENTRY_RELEASE),
    },
    plugins: [
        syncLocalesPlugin(),
        swBuildIdPlugin(),
        minifyHtmlPlugin(),
        pagesHeadersPlugin(),
        chunkBudgetPlugin(),
        ...(process.env.SENTRY_AUTH_TOKEN
            ? [
                  sentryVitePlugin({
                      org: process.env.SENTRY_ORG || 'nisha-store-6w',
                      project: process.env.SENTRY_PROJECT || 'node',
                      authToken: process.env.SENTRY_AUTH_TOKEN,
                      release: {
                          name: SENTRY_RELEASE,
                          setCommits: {
                              auto: true,
                              ignoreMissing: true,
                          },
                          deploy: {
                              env: process.env.VERCEL_ENV || 'production',
                          },
                      },
                      sourcemaps: {
                          filesToDeleteAfterUpload: ['./dist/**/*.map'],
                      },
                      telemetry: false,
                  }),
              ]
            : []),
    ],
    build: {
        outDir: 'dist',
        emptyOutDir: true,
        sourcemap: process.env.SENTRY_AUTH_TOKEN ? 'hidden' : false,
        // Общее предупреждение Vite поднято до размера ленивого HEIC-декодера; реальный бюджет 1000 kB
        // для всех остальных чанков жёстко проверяет chunkBudgetPlugin (ошибка сборки, а не предупреждение).
        chunkSizeWarningLimit: 3400,
        rollupOptions: {
            input: {
                main: resolve(import.meta.dirname, 'index.html'),
                returnPolicy: resolve(import.meta.dirname, 'return-policy.html'),
                shippingPayment: resolve(import.meta.dirname, 'shipping-payment.html'),
                privacyPolicy: resolve(import.meta.dirname, 'privacy-policy.html'),
                notFound: resolve(import.meta.dirname, '404.html'),
            },
            output: {
                codeSplitting: {
                    groups: CHUNK_GROUP_ORDER.map((name, index) => ({
                        name,
                        test: id => chunkNameFor(id) === name,
                        priority: CHUNK_GROUP_ORDER.length - index,
                    })),
                },
            },
        },
    },
    server: {
        port: 3000,
    },
    test: {
        include: ['tests/**/*.test.js'],
        setupFiles: ['./tests/setup.js'],
        coverage: {
            provider: 'v8',
            include: ['js/**/*.js', 'src/**/*.js', 'app.js'],
            reporter: ['text-summary', 'html', 'json-summary'],
            reportsDirectory: 'coverage',
        },
    },
});
