// @ts-check
/// <reference types="vite/client" />
// ==========================================
// NISHA SEARCH WORKER CLIENT
// High-performance asynchronous bridge to Fuse.js Web Worker with synchronous fallback
// ==========================================

import SearchWorker from '../../src/workers/search.worker.js?worker';
import { invokeAction, registerActions } from './action-registry.js';
import { expandSearchQuery, itemMatchesPrice, parsePriceSearchQuery } from './helpers-search-address.js';

    /** @type {Worker | null} */
    let worker = null;
    let isWorkerReady = false;
    let requestIdCounter = 0;
    /** @type {Map<number, { resolve: (val: any) => void, channel: 'live' | 'catalog', reqId: number, fallback?: () => any }>} */
    const pendingRequests = new Map();
    const lastActiveRequestId = { live: 0, catalog: 0 };

    // Попытка инициализации Web Worker
    try {
        if (typeof Worker !== 'undefined') {
            worker = new SearchWorker();

            worker.onmessage = function(/** @type {MessageEvent} */ e) {
                const data = e.data;
                if (!data) return;

                if (data.type === 'ITEMS_SET_SUCCESS') {
                    isWorkerReady = true;
                }

                if (data.requestId !== undefined && pendingRequests.has(data.requestId)) {
                    const pending = pendingRequests.get(data.requestId);
                    pendingRequests.delete(data.requestId);
                    if (!pending) return;
                    const { resolve, channel, reqId } = pending;

                    // Проверка на устаревшие запросы (race condition protection)
                    if (channel && reqId < lastActiveRequestId[channel]) {
                        resolve(null);
                        return; // Запрос устарел, более новый уже отправлен
                    }

                    if (data.type === 'SEARCH_LIVE_RESULTS') {
                        resolve(data.results || []);
                    } else if (data.type === 'SEARCH_CATALOG_RESULTS') {
                        resolve(data.matchedIds || []);
                    } else {
                        resolve(data);
                    }
                }
            };

            worker.onerror = function(/** @type {ErrorEvent} */ err) {
                console.warn('[SearchWorker] Worker error, falling back to main-thread Fuse:', err);
                isWorkerReady = false;
                if (worker && typeof worker.terminate === 'function') {
                    try { worker.terminate(); } catch {}
                }
                worker = null;
                const loadFusePromise = ensureFallbackFuseLoaded();
                if (pendingRequests.size > 0) {
                    const orphaned = Array.from(pendingRequests.entries());
                    pendingRequests.clear();
                    loadFusePromise.then(() => {
                        for (const [, pending] of orphaned) {
                            if (pending.channel === 'live' && pending.reqId < lastActiveRequestId.live) {
                                pending.resolve(null);
                                continue;
                            }
                            if (pending.channel === 'catalog' && pending.reqId < lastActiveRequestId.catalog) {
                                pending.resolve(null);
                                continue;
                            }
                            try {
                                if (typeof pending.fallback === 'function') {
                                    pending.resolve(pending.fallback());
                                } else {
                                    pending.resolve([]);
                                }
                            } catch {
                                pending.resolve([]);
                            }
                        }
                    }).catch(() => {
                        for (const [, pending] of orphaned) pending.resolve([]);
                    });
                }
            };
        } else {
            ensureFallbackFuseLoaded();
        }
    } catch (e) {
        console.warn('[SearchWorker] Web Worker initialization failed, using main-thread Fuse:', e);
        worker = null;
        isWorkerReady = false;
        ensureFallbackFuseLoaded();
    }

    // Вспомогательный синхронный/ленивый fallback в основном потоке на случай сбоя Worker
    /** @type {any} */
    let _fallbackFuse = null;
    /** @type {any[] | null} */
    let _fallbackItemsRef = null;
    /** @type {Promise<any> | null} */
    let _fuseLoadPromise = null;

    function ensureFallbackFuseLoaded() {
        if (typeof window.Fuse !== 'undefined') return Promise.resolve(window.Fuse);
        if (!_fuseLoadPromise) {
            _fuseLoadPromise = import('fuse.js').then((mod) => {
                const modAny = /** @type {any} */ (mod);
                const FuseClass = modAny.default || modAny.Fuse || modAny;
                window.Fuse = FuseClass;
                if (typeof globalThis !== 'undefined') globalThis.Fuse = FuseClass;
                return FuseClass;
            }).catch(() => {
                _fuseLoadPromise = null;
                return null;
            });
        }
        return _fuseLoadPromise;
    }

    /** @param {any[]} items */
    function getFallbackFuse(items) {
        if (typeof window.Fuse === 'undefined') {
            ensureFallbackFuseLoaded();
            return null;
        }
        if (!_fallbackFuse || _fallbackItemsRef !== items) {
            _fallbackItemsRef = items;
            _fallbackFuse = new window.Fuse(items, {
                includeScore: true,
                includeMatches: true,
                threshold: 0.4,
                ignoreLocation: true,
                useExtendedSearch: true,
                keys: [
                    { name: 'tags', weight: 1.0 },
                    { name: 'brand', weight: 0.8 },
                    { name: 'name', weight: 0.8 },
                    { name: 'size', weight: 0.8 },
                    { name: 'category', weight: 0.2 }
                ]
            });
        }
        return _fallbackFuse;
    }

    // ПУБЛИЧНЫЙ КЛИЕНТСКИЙ API
    const searchWorkerClient = {
        /** @param {any[]} items */
        // Загрузка товаров в воркер
        setItems(items) {
            if (!Array.isArray(items)) return;
            _fallbackItemsRef = null;
            _fallbackFuse = null;

            if (worker) {
                const reqId = ++requestIdCounter;
                // Отправляем в воркер только поля, нужные для поиска и карточек живого поиска (без description/thumbhash/_measCache)
                const slimItems = items.map(it => it ? ({
                    id: it.id,
                    name: it.name,
                    brand: it.brand,
                    tags: it.tags,
                    size: it.size,
                    category: it.category,
                    price: it.price,
                    old_price: it.old_price,
                    is_sale: it.is_sale,
                    is_top: it.is_top,
                    top_until: it.top_until,
                    is_bargain: it.is_bargain,
                    min_bargain_price: it.min_bargain_price,
                    status: it.status,
                    condition: it.condition,
                    created_at: it.created_at,
                    views_count: it.views_count,
                    thumbnails: Array.isArray(it.thumbnails) && it.thumbnails.length > 0 ? [it.thumbnails[0]] : [],
                    images: Array.isArray(it.images) && it.images.length > 0 ? [it.images[0]] : []
                }) : it);
                worker.postMessage({
                    type: 'SET_ITEMS',
                    items: slimItems,
                    requestId: reqId
                });
            }
        },

        /**
         * Быстрый асинхронный поиск для живого выпадающего списка
         * @param {string} query
         * @param {number} [limit=8]
         */
        searchLive(query, limit = 8) {
            const reqId = ++requestIdCounter;
            lastActiveRequestId.live = reqId;

            // Если воркер доступен и готов — выполняем поиск в фоновом потоке
            if (worker && isWorkerReady) {
                const { promise, resolve } = Promise.withResolvers();
                pendingRequests.set(reqId, {
                    resolve,
                    channel: 'live',
                    reqId,
                    fallback: () => searchWorkerClient.fallbackLiveSearch(query, limit)
                });
                worker.postMessage({
                    type: 'SEARCH_LIVE',
                    query,
                    limit,
                    requestId: reqId
                });

                // Таймаут на случай непредвиденного зависания воркера
                setTimeout(() => {
                    if (pendingRequests.has(reqId)) {
                        pendingRequests.delete(reqId);
                        if (reqId < lastActiveRequestId.live) {
                            resolve(null);
                            return;
                        }
                        if (typeof window.Fuse === 'undefined') {
                            ensureFallbackFuseLoaded().then(() => {
                                if (reqId < lastActiveRequestId.live) resolve(null);
                                else resolve(searchWorkerClient.fallbackLiveSearch(query, limit));
                            }).catch(() => resolve([]));
                        } else {
                            resolve(searchWorkerClient.fallbackLiveSearch(query, limit));
                        }
                    }
                }, 400);

                return promise;
            }

            // Мгновенный fallback (при необходимости дожидается ленивой загрузки fuse.js)
            if (typeof window.Fuse === 'undefined') {
                return ensureFallbackFuseLoaded().then(() => (
                    reqId < lastActiveRequestId.live
                        ? null
                        : searchWorkerClient.fallbackLiveSearch(query, limit)
                ));
            }
            return Promise.resolve(searchWorkerClient.fallbackLiveSearch(query, limit));
        },

        /**
         * Поиск по каталогу (возвращает массив ID подходящих товаров в порядке релевантности)
         * @param {string} query
         * @param {any[] | null} [candidateIds=null]
         */
        searchCatalog(query, candidateIds = null) {
            const reqId = ++requestIdCounter;
            lastActiveRequestId.catalog = reqId;

            if (worker && isWorkerReady) {
                const { promise, resolve } = Promise.withResolvers();
                pendingRequests.set(reqId, {
                    resolve,
                    channel: 'catalog',
                    reqId,
                    fallback: () => searchWorkerClient.fallbackCatalogSearch(query, candidateIds)
                });
                worker.postMessage({
                    type: 'SEARCH_CATALOG',
                    query,
                    candidateIds,
                    requestId: reqId
                });

                setTimeout(() => {
                    if (pendingRequests.has(reqId)) {
                        pendingRequests.delete(reqId);
                        if (reqId < lastActiveRequestId.catalog) {
                            resolve(null);
                            return;
                        }
                        if (typeof window.Fuse === 'undefined') {
                            ensureFallbackFuseLoaded().then(() => {
                                if (reqId < lastActiveRequestId.catalog) resolve(null);
                                else resolve(searchWorkerClient.fallbackCatalogSearch(query, candidateIds));
                            }).catch(() => resolve([]));
                        } else {
                            resolve(searchWorkerClient.fallbackCatalogSearch(query, candidateIds));
                        }
                    }
                }, 400);

                return promise;
            }

            if (typeof window.Fuse === 'undefined') {
                return ensureFallbackFuseLoaded().then(() => (
                    reqId < lastActiveRequestId.catalog
                        ? null
                        : searchWorkerClient.fallbackCatalogSearch(query, candidateIds)
                ));
            }
            return Promise.resolve(searchWorkerClient.fallbackCatalogSearch(query, candidateIds));
        },

        /**
         * Синхронный fallback для живого поиска
         * @param {string} query
         * @param {number} [limit=8]
         */
        fallbackLiveSearch(query, limit = 8) {
            const items = window.allItems || [];
            if (!query || !query.trim()) return [];

            const cleanTerm = query.replaceAll('#', '').trim().toLowerCase();
            const priceQuery = parsePriceSearchQuery(cleanTerm);
            const collected = [];
            const seenIds = new Set();

            // 1. Поиск по цене
            if (priceQuery) {
                for (let i = 0; i < items.length; i++) {
                    const item = items[i];
                    if (item && item.status === 'sold') continue;
                    if (itemMatchesPrice(item, priceQuery)) {
                        if (!seenIds.has(item.id)) {
                            seenIds.add(item.id);
                            collected.push({
                                item,
                                matches: [],
                                score: 0,
                                isPriceMatch: true
                            });
                            if (collected.length >= limit) break;
                        }
                    }
                }
            }

            // 2. Дополнение поиском через Fuse
            const fuse = getFallbackFuse(items);
            if (fuse && collected.length < limit) {
                const queryVariants = expandSearchQuery(cleanTerm);

                for (const variant of queryVariants) {
                    const subResults = fuse.search(variant);
                    for (let i = 0; i < subResults.length; i++) {
                        const r = subResults[i];
                        if (r.item && r.item.status === 'sold') continue;
                        if (!seenIds.has(r.item.id)) {
                            seenIds.add(r.item.id);
                            collected.push({
                                item: r.item,
                                matches: r.matches,
                                score: r.score
                            });
                            if (collected.length >= limit) break;
                        }
                    }
                    if (collected.length >= limit) break;
                }
            }
            return collected.slice(0, limit);
        },

        /**
         * Синхронный fallback для каталога
         * @param {string} query
         * @param {any[] | null} [candidateIds=null]
         */
        fallbackCatalogSearch(query, candidateIds = null) {
            const items = window.allItems || [];
            if (!query || !query.trim()) return candidateIds || [];

            const cleanTerm = query.replaceAll('#', '').trim().toLowerCase();
            const priceQuery = parsePriceSearchQuery(cleanTerm);
            const candidateSet = candidateIds ? new Set(candidateIds) : null;
            const matchedIds = [];
            const seenIds = new Set();

            // 1. Поиск по цене
            if (priceQuery) {
                for (let i = 0; i < items.length; i++) {
                    const item = items[i];
                    if (item && item.status === 'sold') continue;
                    const id = item.id;
                    if (!candidateSet || candidateSet.has(id)) {
                        if (itemMatchesPrice(item, priceQuery)) {
                            if (!seenIds.has(id)) {
                                seenIds.add(id);
                                matchedIds.push(id);
                            }
                        }
                    }
                }
            }

            // 2. Текстовый поиск через Fuse
            const fuse = getFallbackFuse(items);
            if (fuse) {
                const queryVariants = expandSearchQuery(cleanTerm);

                for (const variant of queryVariants) {
                    const results = fuse.search(variant);
                    for (let i = 0; i < results.length; i++) {
                        const item = results[i].item;
                        const id = item.id;
                        if (item && item.status === 'sold') continue;
                        if (!seenIds.has(id)) {
                            if (!candidateSet || candidateSet.has(id)) {
                                seenIds.add(id);
                                matchedIds.push(id);
                            }
                        }
                    }
                }
            }
            return matchedIds;
        },

        isReady() {
            return isWorkerReady;
        },

        invalidateCache() {
            _fallbackFuse = null;
            _fallbackItemsRef = null;
        }
    };

    const invalidateFuseCacheFn = function() {
        searchWorkerClient.invalidateCache();
        if (window.allItems) {
            searchWorkerClient.setItems(window.allItems);
        }
        invokeAction('invalidateLiveSearchFuse');
    };

    window.invalidateFuseCache = invalidateFuseCacheFn;
    registerActions({
        getSearchWorker: () => searchWorkerClient,
        invalidateFuseCache: invalidateFuseCacheFn
    });
