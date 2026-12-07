if (typeof Promise !== 'undefined' && typeof Promise.withResolvers !== 'function') {
    Promise.withResolvers = function() {
        let resolve, reject;
        const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
        return { promise, resolve, reject };
    };
}
const BUILD_ID = '__BUILD_ID__'; // подставляется при сборке (vite.config.mjs), уникален для каждого деплоя
const CACHE_NAME = 'nisha-cache-' + BUILD_ID;
// v5: в записях появилась метка времени (SW_CACHED_AT_HEADER); старый nisha-images-v4 удаляется в activate
const IMAGE_CACHE = 'nisha-images-v5';
// Иконки пушей и PWA живут отдельно, чтобы чистка кэша картинок товаров их не вытесняла
const ICON_CACHE = 'nisha-icons-v1';
const API_CACHE = 'nisha-api-v2';
const IMAGE_MAX_ENTRIES = 150;
const IMAGE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const API_MAX_ENTRIES = 80;
// Сколько ждать сеть для каталога, если есть сохранённая копия (на плохой сети отдаём копию, а сеть дописывает кэш в фоне)
const API_NETWORK_TIMEOUT_MS = 4000;
const SW_CACHED_AT_HEADER = 'x-sw-cached-at';
const STATIC_URLS = [
    '/',
    '/index.html',
    '/early-init.js',
    '/manifest.json',
    '/locales.json',
    '/locales/ru.json',
    '/locales/ua.json',
    '/locales/en.json',
    '/404.html',
    '/return-policy.html',
    '/shipping-payment.html',
    '/privacy-policy.html',
    '/badge.png?v=12',
    '/icon-192.png?v=12',
    '/icon-512.png?v=12',
    '/icon.png?v=12',
    '/cables.svg'
];

// Чистка кэша до maxItems записей (удаляются самые старые). Вызывать внутри event.waitUntil:
// раньше чистка шла по setTimeout, и браузер мог усыпить воркер до её запуска — кэш рос без предела.
// Параллельные вызовы для одного кэша склеиваются в один проход.
const _trimRuns = new Map();
function trimCache(cacheName, maxItems) {
    const running = _trimRuns.get(cacheName);
    if (running) return running;
    const run = (async () => {
        try {
            const cache = await caches.open(cacheName);
            const keys = await cache.keys();
            if (keys && keys.length > maxItems) {
                const excess = keys.slice(0, keys.length - maxItems);
                await Promise.all(excess.map(k => cache.delete(k)));
            }
        } catch (_) {
            // чистка — best effort
        } finally {
            _trimRuns.delete(cacheName);
        }
    })();
    _trimRuns.set(cacheName, run);
    return run;
}

// Копия ответа с меткой времени сохранения (для срока хранения картинок)
function withCachedAt(response) {
    const headers = new Headers(response.headers);
    headers.set(SW_CACHED_AT_HEADER, String(Date.now()));
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function isCacheEntryFresh(response, maxAgeMs) {
    const cachedAt = Number(response && response.headers.get(SW_CACHED_AT_HEADER));
    return Number.isFinite(cachedAt) && cachedAt > 0 && Date.now() - cachedAt < maxAgeMs;
}

// Ключ кэша для HTML-страниц без query: /?item=1 и /?item=2 — одна и та же страница приложения,
// раньше каждая ссылка с параметрами сохраняла отдельную копию HTML
function navigationCacheKey(url) {
    return new Request(url.origin + (url.pathname || '/'));
}

self.addEventListener('message', event => {
    if (!event.data) return;
    if (event.data.type === 'SKIP_WAITING') {
        self.skipWaiting();
    } else if (event.data.type === 'GET_VERSION' && event.ports && event.ports[0]) {
        event.ports[0].postMessage({ version: CACHE_NAME });
    }
});

const PUSH_ICON_URLS = [
    '/badge.png?v=12',
    '/icon-192.png?v=12',
    '/icon-512.png?v=12',
    '/icon.png?v=12'
];

self.addEventListener('install', event => {
    event.waitUntil(
        Promise.all([
            caches.open(CACHE_NAME).then(cache => {
                return Promise.allSettled(
                    STATIC_URLS.map(url =>
                        cache.add(url).catch(err => {
                            console.warn('[SW] Ошибка предварительного кэширования ресурса:', url, err);
                        })
                    )
                );
            }),
            caches.open(ICON_CACHE).then(imgCache => {
                return Promise.allSettled(
                    PUSH_ICON_URLS.map(url =>
                        imgCache.add(url).catch(() => {})
                    )
                );
            }).catch(() => {})
        ])
    );
});

self.addEventListener('activate', event => {
    event.waitUntil(
        (async () => {
            if (self.registration && self.registration.navigationPreload) {
                try {
                    await self.registration.navigationPreload.enable();
                } catch (err) {
                    console.warn('[SW] Navigation Preload не поддерживается:', err);
                }
            }
            const cacheNames = await caches.keys();
            await Promise.all(
                cacheNames.map(cacheName => {
                    if (cacheName !== CACHE_NAME && cacheName !== IMAGE_CACHE && cacheName !== ICON_CACHE && cacheName !== API_CACHE && cacheName !== SHARE_CACHE) {
                        return caches.delete(cacheName);
                    }
                })
            );
            const isVercelPreview = self.location.origin.includes('vercel.app') && !self.location.origin.includes('nisha-store.shop');
            if (isVercelPreview) {
                try {
                    const sub = await self.registration.pushManager.getSubscription();
                    if (sub) await sub.unsubscribe();
                    await self.registration.unregister();
                } catch (_) {}
                return;
            }
            await self.clients.claim();
        })()
    );
});

// ===== Web Share Target: «Поделиться → NISHA» из галереи телефона открывает Drop с этими фото =====
// Система присылает POST multipart/form-data на SHARE_TARGET_PATH (см. share_target в manifest.json).
// Файлы кладём во временный кэш и сразу перенаправляем на /?action=drop&share=<id> — страница
// заберёт их оттуда (js/drop/drop-share-inbox.js) и удалит. Старые неразобранные — чистятся через час.
const SHARE_TARGET_PATH = '/share-target/drop';
const SHARE_CACHE = 'nisha-share-target';
const SHARE_PREFIX = '/__share-target/';
const SHARE_MAX_FILES = 5;
const SHARE_MAX_BYTES = 60 * 1024 * 1024;
const SHARE_TTL_MS = 60 * 60 * 1000;

function isShareableMedia(file) {
    if (!file || typeof file !== 'object' || typeof file.arrayBuffer !== 'function') return false;
    if (!file.size || file.size > SHARE_MAX_BYTES) return false;
    const type = String(file.type || '').toLowerCase();
    if (type.startsWith('image/') || type.startsWith('video/')) return true;
    return /\.(jpe?g|png|webp|heic|heif|gif|mp4|mov|webm|m4v)$/i.test(String(file.name || ''));
}

async function purgeStaleSharedFiles(cache) {
    const keys = await cache.keys();
    const now = Date.now();
    const staleIds = new Set();
    for (const req of keys) {
        const path = new URL(req.url).pathname;
        if (!path.endsWith('/index')) continue;
        const id = path.slice(SHARE_PREFIX.length, -'/index'.length);
        try {
            const res = await cache.match(req);
            const meta = res ? await res.json() : null;
            if (!meta || !meta.createdAt || now - meta.createdAt > SHARE_TTL_MS) staleIds.add(id);
        } catch (_) {
            staleIds.add(id);
        }
    }
    if (!staleIds.size) return;
    await Promise.all(keys.map(req => {
        const path = new URL(req.url).pathname;
        const id = path.slice(SHARE_PREFIX.length).split('/')[0];
        return staleIds.has(id) ? cache.delete(req) : null;
    }));
}

async function handleShareTarget(request) {
    let share = 'error';
    try {
        const form = await request.formData();
        const all = form.getAll('media').filter(f => f && typeof f === 'object');
        const picked = all.filter(isShareableMedia).slice(0, SHARE_MAX_FILES);
        const cache = await caches.open(SHARE_CACHE);
        await purgeStaleSharedFiles(cache).catch(() => {});
        if (picked.length === 0) {
            share = 'empty';
        } else {
            const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
            const files = [];
            for (let i = 0; i < picked.length; i++) {
                const f = picked[i];
                const key = SHARE_PREFIX + id + '/' + i;
                const name = String(f.name || ('photo-' + (i + 1) + '.jpg')).slice(0, 120);
                const type = f.type || 'application/octet-stream';
                await cache.put(key, new Response(f, { headers: { 'Content-Type': type } }));
                files.push({ key, name, type, lastModified: f.lastModified || Date.now() });
            }
            await cache.put(SHARE_PREFIX + id + '/index', new Response(
                JSON.stringify({ id, createdAt: Date.now(), total: all.length, files }),
                { headers: { 'Content-Type': 'application/json' } }
            ));
            share = id;
        }
    } catch (err) {
        console.warn('[SW] Share Target: не удалось принять файлы', err);
        share = 'error';
    }
    return Response.redirect(new URL('/?action=drop&share=' + encodeURIComponent(share), self.location.origin).href, 303);
}

self.addEventListener('fetch', event => {
    if (event.request.method !== 'POST') return;
    const url = new URL(event.request.url);
    if (url.origin !== self.location.origin || url.pathname !== SHARE_TARGET_PATH) return;
    event.respondWith(handleShareTarget(event.request));
});

self.addEventListener('fetch', event => {
    if (!event.request.url.startsWith('http') || event.request.method !== 'GET') return;

    const url = new URL(event.request.url);

    // Исключения (сам Service Worker, видео, сторонние API)
    if (
        url.pathname === '/sw.js' ||
        url.pathname.endsWith('/sw.js') ||
        url.pathname.endsWith('.mp4') || 
        url.pathname.endsWith('.webm') || 
        event.request.headers.get('range') ||
        url.pathname.startsWith('/api/') || 
        url.pathname.startsWith('/share/') || 
        url.pathname.startsWith('/.well-known/') || 
        url.hostname === 'novaposhta.ua' || url.hostname.endsWith('.novaposhta.ua') ||
        url.hostname === 'accounts.google.com' ||
        url.hostname === 'onrender.com' || url.hostname.endsWith('.onrender.com')
    ) {
        return; 
    }

    // Проверяем происхождение запроса
    const isSameOrigin = url.origin === self.location.origin;
    const isAllowedCdn = (
        url.hostname === 'cdn.jsdelivr.net' ||
        url.hostname === 'fonts.googleapis.com' ||
        url.hostname === 'fonts.gstatic.com'
    );
    const isAllowedBackend = (
        url.hostname === 'nmpuefxqtkhvtltdvllz.supabase.co' ||
        url.hostname === 'cdn.nisha-store.shop'
    );

    // Сторонние сервисы (аналитика Clarity, TikTok Pixel, GeoJS, Turnstile и сторонние трекеры) НЕ перехватываем в SW!
    if (!isSameOrigin && !isAllowedCdn && !isAllowedBackend) {
        return;
    }

    // --- ХЭШИРОВАННЫЕ АССЕТЫ VITE (/assets/), ЗВУКИ (/sounds/) И ШРИФТЫ (fonts.gstatic.com) (Cache-First) ---
    const isImmutableStaticMedia = (
        (isSameOrigin && url.pathname.startsWith('/sounds/')) ||
        url.hostname === 'fonts.gstatic.com'
    );
    if (isImmutableStaticMedia) {
        event.respondWith(
            caches.open(CACHE_NAME).then(cache =>
                cache.match(event.request).then(cached => {
                    if (cached) return cached;
                    return fetch(event.request).then(networkResponse => {
                        if (networkResponse && networkResponse.status === 200 && networkResponse.type !== 'opaque') {
                            const clone = networkResponse.clone();
                            event.waitUntil(cache.put(event.request, clone).catch(() => {}));
                        }
                        return networkResponse;
                    }).catch(() => Response.error());
                })
            )
        );
        return;
    }

    if (url.pathname.startsWith('/assets/')) {
        const isValidAssetMime = (res) => {
            if (!res || res.status !== 200) return false;
            const ct = (res.headers.get('content-type') || '').toLowerCase();
            if (url.pathname.endsWith('.css')) return ct.includes('text/css');
            if (url.pathname.endsWith('.js') || url.pathname.endsWith('.mjs')) return ct.includes('javascript');
            return !ct.includes('text/html');
        };
        event.respondWith(
            caches.open(CACHE_NAME).then(cache =>
                cache.match(event.request).then(cached => {
                    if (cached && isValidAssetMime(cached)) return cached;
                    if (cached) {
                        event.waitUntil(cache.delete(event.request).catch(() => {}));
                    }
                    return fetch(event.request).then(networkResponse => {
                        if (isValidAssetMime(networkResponse)) {
                            const responseToCache = networkResponse.clone();
                            event.waitUntil(cache.put(event.request, responseToCache).catch(() => {}));
                            return networkResponse;
                        }
                        // Stale chunk 404 / HTML fallback during deploy: fail fast so early-init triggers clean recovery
                        return Response.error();
                    }).catch(() => Response.error());
                })
            )
        );
        return;
    }

    // --- ПЕРЕХВАТ SUPABASE API ДЛЯ ОФЛАЙНА (ТОЛЬКО ПУБЛИЧНЫЙ КАТАЛОГ, БЕЗ ПРОФИЛЕЙ И ЗАКАЗОВ) ---
    const isSupabaseRestApi = (url.hostname === 'nmpuefxqtkhvtltdvllz.supabase.co' || url.hostname === 'cdn.nisha-store.shop') &&
        (url.pathname.includes('/rest/v1/items') || url.pathname.includes('/rest/v1/reviews') || url.pathname.includes('/rest/v1/item_questions'));
    if (isSupabaseRestApi) {
        // Не перезаписываем API_CACHE каждые 25-50с на slim-поллингах syncCriticalStatuses (у них нет images/thumbnails)
        const selectParam = url.searchParams.get('select') || '';
        const isSlimStatusPoll = url.pathname.includes('/rest/v1/items') && selectParam.length > 0 && !selectParam.includes('images') && !selectParam.includes('thumbnails');
        const offlineApiResponse = () => new Response('[]', {
            status: 503,
            headers: { 'Content-Type': 'application/json' }
        });
        event.respondWith(
            (async () => {
                const networkPromise = fetch(event.request).then(networkResponse => {
                    if (networkResponse && networkResponse.status === 200 && !isSlimStatusPoll) {
                        const responseToCache = networkResponse.clone();
                        event.waitUntil(
                            caches.open(API_CACHE)
                                .then(cache => cache.put(event.request, responseToCache))
                                .then(() => trimCache(API_CACHE, API_MAX_ENTRIES))
                                .catch(() => {})
                        );
                    }
                    return networkResponse;
                });
                // Точный запрос с параметрами, без ignoreSearch
                const cached = await caches.open(API_CACHE)
                    .then(cache => cache.match(event.request))
                    .catch(() => undefined);
                if (!cached) {
                    // Копии нет — ждём сеть сколько потребуется (медленная сеть лучше пустого каталога)
                    return networkPromise.catch(offlineApiResponse);
                }
                // Копия есть — даём сети API_NETWORK_TIMEOUT_MS, потом отдаём копию, а свежий ответ допишется в кэш в фоне
                let timeoutId;
                const timeoutPromise = new Promise(resolve => {
                    timeoutId = setTimeout(() => resolve(null), API_NETWORK_TIMEOUT_MS);
                });
                const networkOrNull = networkPromise.catch(() => null);
                const winner = await Promise.race([networkOrNull, timeoutPromise]);
                clearTimeout(timeoutId);
                if (winner) return winner;
                event.waitUntil(networkOrNull);
                return cached;
            })()
        );
        return; 
    }

    // --- ИЗОБРАЖЕНИЯ (Cache-First + Лимит, без кэширования opaque-ответов) ---
    const isImage = (url.hostname === 'cdn.nisha-store.shop' || url.hostname === 'nmpuefxqtkhvtltdvllz.supabase.co') &&
                    (url.pathname.includes('/storage/') || /\.(webp|jpg|jpeg|png|gif|svg|avif|ico)$/i.test(url.pathname)) &&
                    !url.pathname.includes('/rest/v1/');
    
    if (isImage) {
        event.respondWith(
            caches.open(IMAGE_CACHE).then(cache =>
                cache.match(event.request).then(cachedResponse => {
                    // Свежая копия (моложе IMAGE_MAX_AGE_MS) — сразу из кэша; устаревшая — только если нет сети
                    if (cachedResponse && isCacheEntryFresh(cachedResponse, IMAGE_MAX_AGE_MS)) return cachedResponse;

                    return fetch(event.request).then(networkResponse => {
                        if (networkResponse && networkResponse.status === 200 && networkResponse.type !== 'opaque') {
                            const responseToCache = withCachedAt(networkResponse.clone());
                            event.waitUntil(
                                cache.put(event.request, responseToCache)
                                    .then(() => trimCache(IMAGE_CACHE, IMAGE_MAX_ENTRIES))
                                    .catch(() => {})
                            );
                        }
                        return networkResponse;
                    }).catch(() => {
                        if (cachedResponse) return cachedResponse;
                        const fallbackSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="100%" height="100%"><rect width="400" height="400" fill="#111"/><rect x="12" y="12" width="376" height="376" fill="none" stroke="#262626" stroke-width="2" stroke-dasharray="6 4"/><path d="M160 170l40 40 40-40M160 230l40-40 40 40" stroke="#333" stroke-width="2" stroke-linecap="round"/><text x="200" y="270" fill="#666" font-family="Courier New, monospace" font-size="11" letter-spacing="2" text-anchor="middle">[ NISHA ARCHIVE ]</text><text x="200" y="290" fill="#ff0055" font-family="Courier New, monospace" font-size="10" letter-spacing="1.5" text-anchor="middle">OFFLINE // NO IMAGE</text></svg>';
                        return new Response(fallbackSvg, {
                            headers: {'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store'}
                        });
                    });
                })
            )
        );
        return; 
    }

    // --- БРЕНДОВЫЕ ИКОНКИ УВЕДОМЛЕНИЙ И PWA (строгий Cache-First в отдельном постоянном ICON_CACHE) ---
    const isBrandIcon = isSameOrigin && /^\/(icon[^/]*|badge[^/]*|cables\.svg)$/i.test(url.pathname);
    if (isBrandIcon) {
        event.respondWith(
            (async () => {
                const isValidIconRes = (res) => Boolean(
                    res &&
                    res.status === 200 &&
                    ((res.headers.get('content-type') || '').startsWith('image/') || url.pathname.endsWith('.ico'))
                );
                const imgCache = await caches.open(ICON_CACHE);
                const cachedExact = await imgCache.match(event.request);
                if (isValidIconRes(cachedExact)) {
                    return cachedExact;
                }
                try {
                    const networkResponse = await fetch(event.request);
                    if (isValidIconRes(networkResponse)) {
                        const clone = networkResponse.clone();
                        event.waitUntil(imgCache.put(event.request, clone).catch(() => {}));
                        return networkResponse;
                    }
                } catch (_) {}
                const fallbackAnyVersion = await imgCache.match(event.request, { ignoreSearch: true });
                if (isValidIconRes(fallbackAnyVersion)) {
                    return fallbackAnyVersion;
                }
                return Response.error();
            })()
        );
        return;
    }

    // Приватные запросы Supabase (auth, профили, заказы, RPC) не перехватываем и не кэшируем в SW
    if (url.hostname === 'supabase.co' || url.hostname.endsWith('.supabase.co')) {
        return;
    }

    // --- ОСНОВНЫЕ ФАЙЛЫ САЙТА (Network-First с поддержкой Navigation Preload и fallback на кэш при офлайне) ---
    event.respondWith(
        (async () => {
            try {
                const isForceFresh = event.request.cache === 'reload' || url.searchParams.has('_sw_upd');
                const isNavigation = event.request.mode === 'navigate';
                const cacheTargetKey = isNavigation ? navigationCacheKey(url) : event.request;

                // Если запрос навигационный и браузер заранее загрузил HTML параллельно старту SW (кроме принудительного обновления)
                if (!isForceFresh && event.request.mode === 'navigate' && event.preloadResponse) {
                    try {
                        const preloadResponse = await event.preloadResponse;
                        if (preloadResponse && preloadResponse.status === 200 && preloadResponse.type !== 'opaque') {
                            const responseToCache = preloadResponse.clone();
                            event.waitUntil(
                                caches.open(CACHE_NAME).then(cache => cache.put(cacheTargetKey, responseToCache)).catch(() => {})
                            );
                            return preloadResponse;
                        }
                    } catch (_) {}
                }

                // Пытаемся получить свежую версию из сети (при _sw_upd/reload пробиваем HTTP-кэш браузера)
                const networkPromise = isForceFresh
                    ? fetch(event.request, { cache: 'no-store' })
                    : fetch(event.request);
                
                // Проверяем наличие в кэше на случай медленной сети / офлайна (точное совпадение URL + query)
                const cachedResponse = await caches.match(cacheTargetKey);

                const canCacheNetworkResponse = (res) => Boolean(res && res.status === 200 && res.type !== 'opaque' && (
                    res.type === 'basic' ||
                    (res.type === 'cors' && (
                        url.hostname === 'cdn.jsdelivr.net' ||
                        url.hostname === 'fonts.googleapis.com' ||
                        url.hostname === 'fonts.gstatic.com'
                    ))
                ));

                let networkResponse;
                if (cachedResponse && event.request.cache !== 'reload' && !url.searchParams.has('_sw_upd')) {
                    // Если копия уже есть в кэше — даем сети до 1.4 сек, иначе отдаем кэш, а свежий ответ дописываем в фоне
                    const { promise: timeoutPromise, resolve: resolveTimeout } = Promise.withResolvers();
                    const timeoutId = setTimeout(() => resolveTimeout(null), 1400);
                    let timedOut = false;

                    const bgUpdatePromise = networkPromise.then(res => {
                        clearTimeout(timeoutId);
                        if (timedOut && canCacheNetworkResponse(res)) {
                            const clone = res.clone();
                            return caches.open(CACHE_NAME).then(cache => cache.put(cacheTargetKey, clone)).catch(() => {});
                        }
                        return res;
                    }).catch(() => {
                        clearTimeout(timeoutId);
                        return null;
                    });

                    networkResponse = await Promise.race([
                        bgUpdatePromise,
                        timeoutPromise.then(val => {
                            timedOut = true;
                            return val;
                        })
                    ]);

                    if (!networkResponse) {
                        event.waitUntil(bgUpdatePromise.catch(() => {}));
                        return cachedResponse;
                    }
                } else {
                    // Если в кэше еще ничего нет — ждем ответа от сети (не убиваем на медленном соединении)
                    networkResponse = await networkPromise.catch(() => null);
                }

                if (canCacheNetworkResponse(networkResponse)) {
                    const responseToCache = networkResponse.clone();
                    event.waitUntil(
                        caches.open(CACHE_NAME).then(cache => cache.put(cacheTargetKey, responseToCache)).catch(() => {})
                    );
                }

                if (networkResponse && networkResponse.status === 200) {
                    return networkResponse;
                }

                // Если сеть вернула ошибку или недоступна — отдаем кэш или страницу 404/shell
                if (cachedResponse) return cachedResponse;

                if (event.request.mode === 'navigate') {
                    const fallback = await caches.match('/', { ignoreSearch: true });
                    return fallback || (await caches.match('/404.html')) || Response.error();
                }

                return Response.error();
            } catch (err) {
                // Безопасный перехват любых сетевых отмен (AbortError) и офлайна без unhandled rejection
                const cached = await caches.match(event.request.mode === 'navigate' ? navigationCacheKey(url) : event.request);
                if (cached) return cached;
                if (event.request.mode === 'navigate') {
                    const fallback = await caches.match('/', { ignoreSearch: true });
                    return fallback || (await caches.match('/404.html')) || Response.error();
                }
                return Response.error();
            }
        })()
    );
});

// Перехват Push-уведомлений
self.addEventListener('push', event => {
    const isVercelOrigin = self.location.origin.includes('vercel.app') && !self.location.origin.includes('nisha-store.shop');
    if (isVercelOrigin) {
        event.waitUntil(
            self.registration.pushManager.getSubscription().then(sub => {
                if (sub) return sub.unsubscribe();
            }).then(() => self.registration.unregister()).catch(() => {})
        );
        return;
    }
    // Пуш без данных тоже показываем: иначе Chrome сам выводит общее «сайт обновлён в фоне»
    {
        let data = {};
        if (event.data) {
            try {
                data = event.data.json();
            } catch(e) {
                data = { title: 'NISHA STORE', body: event.data.text() };
            }
        }
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
            data = { title: 'NISHA STORE', body: typeof data === 'string' ? data : '' };
        }
        const baseOrigin = 'https://www.nisha-store.shop';
        const iconUrl = new URL('/icon-192.png?v=12', baseOrigin).href;
        const badgeUrl = new URL('/badge.png?v=12', baseOrigin).href;

        const isTrustedPushAssetUrl = (rawUrl) => {
            if (!rawUrl || typeof rawUrl !== 'string') return false;
            if (rawUrl.includes('vercel.app') || /[?&]v=(?:5|6|8|9|10)(?:&|$)/.test(rawUrl)) return false;
            try {
                const parsed = new URL(rawUrl, baseOrigin);
                if (parsed.protocol !== 'https:' && parsed.origin !== baseOrigin) return false;
                const host = parsed.hostname.toLowerCase();
                return (
                    parsed.origin === baseOrigin ||
                    host === 'www.nisha-store.shop' ||
                    host === 'nisha-store.shop' ||
                    host === 'cdn.nisha-store.shop' ||
                    host === 'nmpuefxqtkhvtltdvllz.supabase.co'
                );
            } catch (_) {
                return false;
            }
        };

        const hasValidCustomIcon = isTrustedPushAssetUrl(data.icon);
        const hasValidCustomBadge = isTrustedPushAssetUrl(data.badge);

        const options = {
            body: typeof data.body === 'string' ? data.body : '',
            icon: hasValidCustomIcon ? data.icon : iconUrl,
            badge: hasValidCustomBadge ? data.badge : badgeUrl,
            vibrate: [200, 100, 200],
            tag: data.tag || (data.itemId ? 'nisha-item-' + data.itemId : (data.id ? 'nisha-item-' + data.id : (data.title ? 'nisha-' + encodeURIComponent(data.title) : 'nisha-push'))),
            renotify: false,
            data: { url: data.url || (baseOrigin + '/') }
        };

        // Запоминание и дедупликация на клиенте: не показывать идентичное уведомление дважды за 10 минут
        const notifKey = String(options.tag) + '::' + String(data.body);
        const now = Date.now();
        self._recentPushes = self._recentPushes || {};
        const recentKeys = Object.keys(self._recentPushes);
        if (recentKeys.length > 50) {
            for (let i = 0; i < recentKeys.length; i++) {
                if (now - self._recentPushes[recentKeys[i]] >= 600000) {
                    delete self._recentPushes[recentKeys[i]];
                }
            }
        }
        if (self._recentPushes[notifKey] && (now - self._recentPushes[notifKey] < 600000)) {
            return;
        }
        self._recentPushes[notifKey] = now;

        const ensurePushAssetCached = async (assetUrl) => {
            if (!assetUrl) return;
            try {
                const hit = await caches.match(assetUrl);
                if (hit && hit.status === 200) return;
                const req = new Request(assetUrl, { cache: 'force-cache' });
                const fetchWithLimit = Promise.race([
                    fetch(req),
                    new Promise(res => setTimeout(() => res(null), 1200))
                ]);
                const networkRes = await fetchWithLimit;
                if (networkRes && networkRes.status === 200) {
                    const imgCache = await caches.open(ICON_CACHE);
                    await imgCache.put(assetUrl, networkRes.clone());
                }
            } catch (_) {}
        };

        event.waitUntil(
            Promise.allSettled([
                ensurePushAssetCached(options.icon),
                ensurePushAssetCached(options.badge)
            ]).then(() => self.registration.showNotification(data.title || 'NISHA STORE', options))
        );
    }
});

// Клик по уведомлению
self.addEventListener('notificationclick', event => {
    event.notification.close();
    const PROD_ORIGIN = 'https://www.nisha-store.shop';
    const rawTarget = (event.notification.data && event.notification.data.url) ? event.notification.data.url : '/';
    
    // Всегда направляем пользователя на официальный домен www.nisha-store.shop, отклоняя не-HTTP(S) схемы (javascript:, data:)
    let targetUrl = PROD_ORIGIN + '/';
    const rawStr = typeof rawTarget === 'string' ? rawTarget.trim() : '';
    if (rawStr.startsWith('/') && !rawStr.startsWith('//')) {
        targetUrl = PROD_ORIGIN + rawStr;
    } else if (rawStr) {
        try {
            if (typeof URL === 'undefined' || typeof URL.canParse !== 'function' || URL.canParse(rawStr)) {
                const parsed = new URL(rawStr);
                if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
                    targetUrl = new URL(parsed.pathname + parsed.search + parsed.hash, PROD_ORIGIN).href;
                }
            }
        } catch (_) {
            targetUrl = PROD_ORIGIN + '/';
        }
    }

    event.waitUntil(
        clients.matchAll({ type: 'window', includeUncontrolled: true }).then(windowClients => {
            for (let client of windowClients) {
                if (client.url && client.url.includes('nisha-store.shop') && 'focus' in client) {
                    if (targetUrl !== (PROD_ORIGIN + '/') && 'navigate' in client && !client.url.includes(targetUrl)) {
                        return client.navigate(targetUrl).then(c => c ? c.focus() : client.focus());
                    }
                    return client.focus();
                }
            }
            if (clients.openWindow) return clients.openWindow(targetUrl);
        })
    );
});
