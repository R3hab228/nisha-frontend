/**
 * CLOUDFLARE WORKER: NISHA STORE CDN & ON-THE-FLY IMAGE RESIZING
 * Deploy to: nisha-cdn.mtyagniryadno.workers.dev
 * 
 * Features:
 * 1. Automatic On-The-Fly WebP / AVIF conversion and compression via Cloudflare Edge.
 * 2. Responsive Resizing with parameters: ?w=400&q=85&fmt=webp (or ?width=400&quality=85).
 * 3. 30-Day Browser & Edge Cache with immutable headers for ultra-fast repeating loads.
 * 4. Graceful Fallback: If resizing is unsupported or disabled, proxies the clean Supabase asset directly.
 */

const SUPABASE_ORIGIN = 'https://nmpuefxqtkhvtltdvllz.supabase.co';
const ALLOWED_PATH_PREFIXES = [
    '/storage/v1/object/public/items-images/',
    '/storage/v1/object/public/proposals/',
    '/storage/v1/object/public/items/'
];
const ALLOWED_FORMATS = new Set(['avif', 'webp', 'jpeg', 'png', 'origin']);
const ALLOWED_QUERY_KEYS = new Set(['w', 'width', 'h', 'height', 'q', 'quality', 'fmt', 'format', 'download', 'v']);
const SAFE_FORWARD_HEADERS = ['accept', 'if-none-match', 'if-modified-since', 'range'];
const RASTER_OR_VIDEO_RE = /^(?:image\/(?:jpeg|png|webp|avif|gif)|video\/mp4)(?:;|$)/i;

function buildSafeOriginHeaders(requestHeaders) {
    const clean = new Headers();
    for (const key of SAFE_FORWARD_HEADERS) {
        const val = requestHeaders.get(key);
        if (val) clean.set(key, val);
    }
    return clean;
}

function buildSanitizedQuery(searchParams) {
    const clean = new URLSearchParams();
    for (const [k, v] of searchParams.entries()) {
        if (ALLOWED_QUERY_KEYS.has(k)) {
            clean.append(k, v);
        }
    }
    const str = clean.toString();
    return str ? `?${str}` : '';
}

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

function applySafeContentSecurity(headers) {
    const ct = (headers.get('Content-Type') || '').trim();
    if (!RASTER_OR_VIDEO_RE.test(ct)) {
        headers.set('Content-Security-Policy', 'sandbox');
    }
}

function resolveTargetFormat(url, request) {
    const explicitFmt = (url.searchParams.get('fmt') || url.searchParams.get('format') || '').toLowerCase().trim();
    if (explicitFmt && ALLOWED_FORMATS.has(explicitFmt)) {
        return explicitFmt;
    }
    const accept = request.headers.get('Accept') || '';
    return accept.includes('image/avif') ? 'avif' : 'webp';
}

export default {
    async fetch(request, env, ctx) {
        // Handle CORS Preflight
        if (request.method === 'OPTIONS') {
            return new Response(null, {
                status: 204,
                headers: {
                    'Access-Control-Allow-Origin': '*',
                    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
                    'Access-Control-Allow-Headers': '*',
                    'Access-Control-Max-Age': '86400',
                }
            });
        }

        if (request.method !== 'GET' && request.method !== 'HEAD') {
            return new Response('Method Not Allowed', { status: 405 });
        }

        const url = new URL(request.url);
        if (hasPathTraversal(url.pathname) || !ALLOWED_PATH_PREFIXES.some(prefix => url.pathname.startsWith(prefix))) {
            return new Response('Forbidden', { status: 403 });
        }

        const targetUrl = new URL(url.pathname, SUPABASE_ORIGIN);
        const safeOriginHeaders = buildSafeOriginHeaders(request.headers);

        // Parse query params for resizing
        const width = url.searchParams.get('w') || url.searchParams.get('width');
        const height = url.searchParams.get('h') || url.searchParams.get('height');
        const quality = url.searchParams.get('q') || url.searchParams.get('quality') || '85';
        const hasExplicitFormat = Boolean(url.searchParams.get('fmt') || url.searchParams.get('format'));
        const format = resolveTargetFormat(url, request);

        const isImage = /\.(webp|jpe?g|png|avif)$/i.test(url.pathname);
        const hasResizeParams = Boolean(width || height || quality !== '85' || hasExplicitFormat || format === 'avif');

        // Cloudflare Image Resizing options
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
                    metadata: 'none',
                }
            };
            if (Number.isFinite(parsedWidth) && parsedWidth > 0) {
                cfOptions.image.width = Math.min(2400, Math.max(32, parsedWidth));
            }
            if (Number.isFinite(parsedHeight) && parsedHeight > 0) {
                cfOptions.image.height = Math.min(2400, Math.max(32, parsedHeight));
            }

            try {
                const response = await fetch(targetUrl.toString(), {
                    headers: safeOriginHeaders,
                    cf: cfOptions
                });

                if (response.ok) {
                    const newHeaders = new Headers(response.headers);
                    newHeaders.set('Access-Control-Allow-Origin', '*');
                    newHeaders.set('Cache-Control', 'public, max-age=2592000, stale-while-revalidate=86400, immutable');
                    newHeaders.set('Vary', 'Accept');
                    newHeaders.set('X-Content-Type-Options', 'nosniff');
                    applySafeContentSecurity(newHeaders);
                    return new Response(response.body, {
                        status: response.status,
                        headers: newHeaders
                    });
                }
            } catch (err) {
                // If CF image resizing fails, seamlessly fall through to direct proxy
                console.warn('Image resizing error, falling back to direct proxy:', err);
            }
        }

        // Direct edge-cached proxy to Supabase Storage
        const cache = caches.default;
        const safeSearch = buildSanitizedQuery(url.searchParams);
        const fullTargetUrl = targetUrl.toString() + safeSearch;
        const cacheKey = new Request(fullTargetUrl, { method: request.method });
        let cachedResponse = await cache.match(cacheKey);

        if (!cachedResponse) {
            const originResponse = await fetch(fullTargetUrl, {
                headers: safeOriginHeaders,
                cf: {
                    cacheTtl: 2592000,
                    cacheEverything: true
                }
            });

            const newHeaders = new Headers(originResponse.headers);
            newHeaders.set('Access-Control-Allow-Origin', '*');
            newHeaders.set('X-Content-Type-Options', 'nosniff');
            if (isImage) {
                newHeaders.set('Vary', 'Accept');
            }
            applySafeContentSecurity(newHeaders);
            if (originResponse.ok) {
                newHeaders.set('Cache-Control', 'public, max-age=2592000, stale-while-revalidate=86400, immutable');
            }

            cachedResponse = new Response(originResponse.body, {
                status: originResponse.status,
                headers: newHeaders
            });

            if (originResponse.ok && request.method === 'GET') {
                ctx.waitUntil(cache.put(cacheKey, cachedResponse.clone()));
            }
        }

        return cachedResponse;
    }
};
