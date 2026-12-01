/**
 * CLOUDFLARE WORKER: NISHA STORE CDN (cdn.nisha-store.shop / nisha-cdn)
 *
 * Features:
 * 1. Edge-cached public catalog API (`GET /rest/v1/items`) with instant invalidation via `POST /__purge-items`.
 * 2. On-the-fly AVIF/WebP conversion & responsive resizing (`?w=400&q=85&fmt=webp`) via Cloudflare Edge.
 * 3. Range-request passthrough (HTTP 206) for MP4 video playback on iOS/Android.
 * 4. Hardened security: strict path/bucket allowlist, traversal rejection, header sanitization,
 *    cache-key query allowlist, NaN resize guards, and `Content-Security-Policy: sandbox` for non-raster assets.
 */

const SUPABASE_ORIGIN = 'https://nmpuefxqtkhvtltdvllz.supabase.co';
const VERSION_CACHE_URL = 'https://nisha-cache-version.internal/items-v';
const ALLOWED_STORAGE_PREFIXES = [
    '/storage/v1/object/public/items-images/',
    '/storage/v1/object/public/proposals/',
    '/storage/v1/object/public/items/'
];
const ALLOWED_FORMATS = new Set(['avif', 'webp', 'jpeg', 'png', 'origin']);
const ALLOWED_STORAGE_QUERY_KEYS = new Set(['w', 'width', 'h', 'height', 'q', 'quality', 'fmt', 'format', 'download', 'v']);
const SAFE_STORAGE_HEADERS = ['accept', 'if-none-match', 'if-modified-since', 'range'];
const SAFE_ITEMS_HEADERS = ['apikey', 'accept', 'prefer', 'accept-profile', 'x-client-info', 'x-supabase-client'];
const RASTER_OR_VIDEO_RE = /^(?:image\/(?:jpeg|png|webp|avif|gif)|video\/mp4)(?:;|$)/i;

const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'apikey, X-Client-Info, Content-Type, Authorization, Prefer, Accept, Range, accept-profile, x-retry-count, x-supabase-client, x-client-id',
    'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges',
    'Access-Control-Max-Age': '86400'
};

function hasPathTraversal(pathname) {
    const lower = pathname.toLowerCase();
    if (lower.includes('..') || lower.includes('%2e') || lower.includes('%2f') || lower.includes('%5c') || lower.includes('\\')) {
        return true;
    }
    try {
        const decoded = decodeURIComponent(pathname);
        if (decoded.includes('..') || decoded.includes('\\')) return true;
    } catch {
        return true;
    }
    return false;
}

function timingSafeEqual(a, b) {
    const strA = String(a || '');
    const strB = String(b || '');
    const len = Math.max(strA.length, strB.length);
    let diff = strA.length ^ strB.length;
    for (let i = 0; i < len; i++) {
        diff |= (strA.charCodeAt(i) || 0) ^ (strB.charCodeAt(i) || 0);
    }
    return diff === 0 && strA.length > 0;
}

function buildSafeStorageHeaders(requestHeaders) {
    const clean = new Headers();
    for (const key of SAFE_STORAGE_HEADERS) {
        const val = requestHeaders.get(key);
        if (val) clean.set(key, val);
    }
    return clean;
}

function buildSafeItemsHeaders(requestHeaders) {
    const clean = new Headers();
    for (const key of SAFE_ITEMS_HEADERS) {
        const val = requestHeaders.get(key);
        if (val) clean.set(key, val);
    }
    const apikey = requestHeaders.get('apikey');
    if (apikey) {
        clean.set('Authorization', `Bearer ${apikey}`);
    }
    return clean;
}

function buildSanitizedStorageQuery(searchParams) {
    const clean = new URLSearchParams();
    for (const [k, v] of searchParams.entries()) {
        if (ALLOWED_STORAGE_QUERY_KEYS.has(k)) {
            clean.append(k, v);
        }
    }
    const str = clean.toString();
    return str ? `?${str}` : '';
}

function stripResizeParams(searchParams) {
    const clean = new URLSearchParams();
    for (const [k, v] of searchParams.entries()) {
        if (k === 'download' || k === 'v') {
            clean.append(k, v);
        }
    }
    const qs = clean.toString();
    return qs ? `?${qs}` : '';
}

function applySafeContentSecurity(headers) {
    const ct = (headers.get('Content-Type') || '').trim();
    if (!RASTER_OR_VIDEO_RE.test(ct)) {
        headers.set('Content-Security-Policy', 'sandbox');
    }
}

function withCorsAndSecurity(response, extraHeaders = {}) {
    const newHeaders = new Headers(response.headers);
    newHeaders.delete('Set-Cookie');
    for (const [key, value] of Object.entries(CORS_HEADERS)) {
        newHeaders.set(key, value);
    }
    newHeaders.set('X-Content-Type-Options', 'nosniff');
    for (const [key, value] of Object.entries(extraHeaders)) {
        newHeaders.set(key, value);
    }
    return new Response(response.body, {
        status: response.status,
        headers: newHeaders
    });
}

function resolveTargetFormat(url, request) {
    const explicitFmt = (url.searchParams.get('fmt') || url.searchParams.get('format') || '').toLowerCase().trim();
    if (explicitFmt && ALLOWED_FORMATS.has(explicitFmt)) {
        return explicitFmt;
    }
    const accept = request.headers.get('Accept') || '';
    return accept.includes('image/avif') ? 'avif' : 'webp';
}

async function getItemsCacheVersion(cache) {
    const res = await cache.match(VERSION_CACHE_URL);
    if (!res) return '1';
    const ver = (await res.text()).trim();
    return ver || '1';
}

async function bumpItemsCacheVersion(cache) {
    const version = String(Date.now());
    await cache.put(
        VERSION_CACHE_URL,
        new Response(version, {
            headers: { 'Cache-Control': 'public, max-age=86400' }
        })
    );
    return version;
}

export default {
    async fetch(request, env, ctx) {
        if (request.method === 'OPTIONS') {
            return new Response(null, { status: 204, headers: CORS_HEADERS });
        }

        const url = new URL(request.url);
        const cache = caches.default;

        // Instant catalog cache invalidation triggered by backend
        if (url.pathname === '/__purge-items' && request.method === 'POST') {
            const secret = request.headers.get('X-Purge-Secret') || '';
            if (!env?.PURGE_SECRET || !timingSafeEqual(secret, env.PURGE_SECRET)) {
                return new Response(JSON.stringify({ error: 'Unauthorized' }), {
                    status: 401,
                    headers: {
                        'Content-Type': 'application/json',
                        'X-Content-Type-Options': 'nosniff'
                    }
                });
            }

            const version = await bumpItemsCacheVersion(cache);
            return new Response(JSON.stringify({ purged: true, version }), {
                status: 200,
                headers: {
                    'Content-Type': 'application/json',
                    'X-Content-Type-Options': 'nosniff'
                }
            });
        }

        if (request.method !== 'GET' && request.method !== 'HEAD') {
            return new Response('Method Not Allowed', { status: 405, headers: CORS_HEADERS });
        }

        if (hasPathTraversal(url.pathname)) {
            return new Response('Forbidden', { status: 403, headers: CORS_HEADERS });
        }

        const isPublicStorage = ALLOWED_STORAGE_PREFIXES.some(prefix => url.pathname.startsWith(prefix));
        const isPublicItems = url.pathname === '/rest/v1/items';

        if (!isPublicStorage && !isPublicItems) {
            return new Response('Forbidden', { status: 403, headers: CORS_HEADERS });
        }

        try {
            // Public edge-cached catalog API (/rest/v1/items)
            if (isPublicItems) {
                const itemsVer = await getItemsCacheVersion(cache);
                const cacheUrl = new URL(url.toString());
                cacheUrl.searchParams.set('c_auth', 'public');
                cacheUrl.searchParams.set('c_ver', itemsVer);
                if (request.headers.get('Accept')) cacheUrl.searchParams.set('c_accept', request.headers.get('Accept'));
                if (request.headers.get('Prefer')) cacheUrl.searchParams.set('c_prefer', request.headers.get('Prefer'));

                const cacheRequest = new Request(cacheUrl.toString(), { method: 'GET' });
                if (request.method === 'GET') {
                    const cached = await cache.match(cacheRequest);
                    if (cached) {
                        return withCorsAndSecurity(cached, { 'X-Nisha-Cache': 'HIT' });
                    }
                }

                const originUrl = `${SUPABASE_ORIGIN}${url.pathname}${url.search}`;
                const originRes = await fetch(originUrl, {
                    method: request.method,
                    headers: buildSafeItemsHeaders(request.headers)
                });

                if (originRes.ok || originRes.status === 304) {
                    const finalRes = withCorsAndSecurity(originRes, {
                        'Cache-Control': 'public, max-age=10, s-maxage=60',
                        'X-Nisha-Cache': 'MISS'
                    });
                    finalRes.headers.delete('Vary');
                    if (request.method === 'GET') {
                        ctx.waitUntil(cache.put(cacheRequest, finalRes.clone()).catch(() => {}));
                    }
                    return finalRes;
                }

                return withCorsAndSecurity(originRes, { 'X-Nisha-Cache': 'MISS' });
            }

            // Public Storage CDN (/storage/v1/object/public/...)
            const targetUrl = new URL(url.pathname, SUPABASE_ORIGIN);
            const safeOriginHeaders = buildSafeStorageHeaders(request.headers);

            // Range requests (MP4 video streaming on iOS/Android) — bypass edge cache
            if (request.headers.has('range')) {
                const rangeRes = await fetch(targetUrl.toString() + stripResizeParams(url.searchParams), {
                    method: request.method,
                    headers: safeOriginHeaders
                });
                const res = withCorsAndSecurity(rangeRes, { 'X-Nisha-Cache': 'BYPASS' });
                applySafeContentSecurity(res.headers);
                return res;
            }

            const width = url.searchParams.get('w') || url.searchParams.get('width');
            const height = url.searchParams.get('h') || url.searchParams.get('height');
            const quality = url.searchParams.get('q') || url.searchParams.get('quality') || '85';
            const hasExplicitFormat = Boolean(url.searchParams.get('fmt') || url.searchParams.get('format'));
            const format = resolveTargetFormat(url, request);

            const isImage = /\.(webp|jpe?g|png|avif)$/i.test(url.pathname);
            const hasResizeParams = Boolean(width || height || quality !== '85' || hasExplicitFormat || format === 'avif');

            if (isImage && (hasResizeParams || width)) {
                const parsedWidth = width ? Number.parseInt(width, 10) : NaN;
                const parsedHeight = height ? Number.parseInt(height, 10) : NaN;
                const cfOptions = {
                    cacheEverything: true,
                    cacheTtl: 2592000,
                    image: {
                        quality: Math.min(100, Math.max(20, Number.parseInt(quality, 10) || 85)),
                        format: format === 'origin' ? undefined : format,
                        fit: 'scale-down',
                        metadata: 'none'
                    }
                };
                if (Number.isFinite(parsedWidth) && parsedWidth > 0) {
                    cfOptions.image.width = Math.min(2400, Math.max(32, parsedWidth));
                }
                if (Number.isFinite(parsedHeight) && parsedHeight > 0) {
                    cfOptions.image.height = Math.min(2400, Math.max(32, parsedHeight));
                }

                try {
                    const response = await fetch(targetUrl.toString() + stripResizeParams(url.searchParams), {
                        method: request.method,
                        headers: safeOriginHeaders,
                        cf: cfOptions
                    });

                    if (response.ok) {
                        const finalRes = withCorsAndSecurity(response, {
                            'Cache-Control': 'public, max-age=2592000, stale-while-revalidate=86400, immutable',
                            'Vary': 'Accept',
                            'X-Nisha-Cache': 'RESIZE'
                        });
                        applySafeContentSecurity(finalRes.headers);
                        return finalRes;
                    }
                } catch (err) {
                    console.warn('Image resizing error, falling back to direct proxy:', err);
                }
            }

            // Direct edge-cached proxy to Supabase Storage
            const safeSearch = buildSanitizedStorageQuery(url.searchParams);
            const fullTargetUrl = targetUrl.toString() + safeSearch;
            const cacheKey = new Request(fullTargetUrl, { method: request.method });
            let cachedResponse = await cache.match(cacheKey);

            if (!cachedResponse) {
                const originResponse = await fetch(fullTargetUrl, {
                    method: request.method,
                    headers: safeOriginHeaders,
                    cf: {
                        cacheTtl: 2592000,
                        cacheEverything: true
                    }
                });

                if (originResponse.status === 206) {
                    const partialRes = withCorsAndSecurity(originResponse, { 'X-Nisha-Cache': 'BYPASS' });
                    applySafeContentSecurity(partialRes.headers);
                    return partialRes;
                }

                const extra = { 'X-Nisha-Cache': 'MISS' };
                if (isImage) extra.Vary = 'Accept';
                if (originResponse.ok) {
                    extra['Cache-Control'] = 'public, max-age=2592000, stale-while-revalidate=86400, immutable';
                }

                cachedResponse = withCorsAndSecurity(originResponse, extra);
                applySafeContentSecurity(cachedResponse.headers);

                if (originResponse.ok && request.method === 'GET') {
                    ctx.waitUntil(cache.put(cacheKey, cachedResponse.clone()).catch(() => {}));
                }
            } else {
                cachedResponse = withCorsAndSecurity(cachedResponse, { 'X-Nisha-Cache': 'HIT' });
            }

            return cachedResponse;
        } catch {
            return new Response(
                JSON.stringify({ error: 'Upstream proxy error' }),
                {
                    status: 502,
                    headers: {
                        ...CORS_HEADERS,
                        'Content-Type': 'application/json',
                        'X-Content-Type-Options': 'nosniff'
                    }
                }
            );
        }
    }
};
