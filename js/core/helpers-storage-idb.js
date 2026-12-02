// @ts-check
// ==========================================
// NISHA CORE HELPERS: SAFE WEB STORAGE & INDEXEDDB KEY-VAL STORE
// Quota / Safari Incognito Guard + Async IndexedDB Key-Val Cache
// ==========================================

import { registerActions } from './action-registry.js';
import { hasOwn } from './helpers-core-utils.js';
import { openDB } from 'idb';

/** @type {Record<string, string>} */
const _memStorageFallback = {};
/** @type {Record<string, string>} */
const _memSessionFallback = {};

/**
 * @param {'localStorage' | 'sessionStorage'} storeProp
 * @returns {Storage | null}
 */
function getWebStore(storeProp) {
    try {
        if (typeof window !== 'undefined' && window[storeProp] && typeof window[storeProp].getItem === 'function') {
            return window[storeProp];
        }
        const gStore = typeof globalThis !== 'undefined' ? /** @type {any} */ (globalThis)[storeProp] : null;
        if (gStore && typeof gStore.getItem === 'function') {
            return gStore;
        }
    } catch {}
    return null;
}

const getLocalStore = () => getWebStore('localStorage');
const getSessionStore = () => getWebStore('sessionStorage');

let _isCleaningStorage = false;
/** @type {((this: Storage, key: string, value: string) => void) | null} */
let _nativeStorageSetItem = null;

/**
 * Enforces retention limits on localStorage history keys to guard against QuotaExceededError.
 * Guarded against re-entrancy so a failing Storage.prototype.setItem can never infinitely recurse.
 */
export function cleanStorageLimits() {
    if (_isCleaningStorage) return;
    _isCleaningStorage = true;
    try {
        const localStore = getLocalStore();
        /** @param {string} key @param {any} val */
        const writeTrimmedDirect = (key, val) => {
            const serialized = JSON.stringify(val);
            if (localStore) {
                const useNative = Boolean(_nativeStorageSetItem && typeof Storage !== 'undefined' && localStore instanceof Storage);
                const doSet = () => {
                    if (useNative && _nativeStorageSetItem) {
                        _nativeStorageSetItem.call(localStore, key, serialized);
                    } else if (typeof localStore.setItem === 'function') {
                        localStore.setItem(key, serialized);
                    }
                };
                try {
                    doSet();
                    delete _memStorageFallback[key];
                    return;
                } catch {
                    // Освобождаем старое более крупное значение и пробуем один раз записать урезанный массив
                    try {
                        localStore.removeItem(key);
                        doSet();
                        delete _memStorageFallback[key];
                        return;
                    } catch {}
                }
            }
            _memStorageFallback[key] = serialized;
        };

        // Read legacy duplicate key BEFORE removing it so migration isn't lost
        const legacyRecentSearches = storage.getJSON('nisha_recent_searches', null);
        storage.remove('nisha_recent_searches');

        // 1. Cap view history to 30 items
        const hist = storage.getJSON('nisha_history', null);
        if (Array.isArray(hist) && hist.length > 30) {
            writeTrimmedDirect('nisha_history', hist.slice(0, 30));
        }

        // 2. Cap seen item IDs to 200 items
        const seen = storage.getJSON('nisha_seen_items', null);
        if (Array.isArray(seen) && seen.length > 200) {
            writeTrimmedDirect('nisha_seen_items', seen.slice(-200));
        }

        // 3. Cap search history to 15 queries (migrating legacy key if primary is missing)
        const primarySearches = storage.getJSON('nisha_search_history', null);
        const searches = Array.isArray(primarySearches) ? primarySearches : legacyRecentSearches;
        if (Array.isArray(searches) && (searches.length > 15 || (!Array.isArray(primarySearches) && Array.isArray(legacyRecentSearches)))) {
            writeTrimmedDirect('nisha_search_history', searches.slice(0, 15));
        }
    } catch (e) {
        console.warn('Storage cleanup notice:', e);
    } finally {
        _isCleaningStorage = false;
    }
}

/**
 * @param {{ getStore: () => Storage | null, fallbackMap: Record<string, string>, allowQuotaCleanup: boolean }} opts
 */
function createStorageArea({ getStore, fallbackMap, allowQuotaCleanup }) {
    /** @param {string} key */
    const readRaw = (key) => {
        const store = getStore();
        let val = null;
        try {
            val = store ? store.getItem(key) : null;
        } catch {
            val = null;
        }
        if (val !== null && val !== undefined) return val;
        return hasOwn(fallbackMap, key) ? fallbackMap[key] : null;
    };

    /**
     * @param {string} key
     * @param {string} strVal
     */
    const writeRaw = (key, strVal) => {
        const store = getStore();
        if (!store) {
            fallbackMap[key] = strVal;
            return true;
        }
        try {
            store.setItem(key, strVal);
            delete fallbackMap[key];
            return true;
        } catch {
            if (allowQuotaCleanup) {
                try {
                    cleanStorageLimits();
                    store.setItem(key, strVal);
                    delete fallbackMap[key];
                    return true;
                } catch {}
            }
            fallbackMap[key] = strVal;
            return false;
        }
    };

    return {
        /**
         * @param {string} key
         * @param {any} [defaultValue=null]
         */
        getJSON(key, defaultValue = null) {
            try {
                const raw = readRaw(key);
                if (raw === null || raw === undefined || raw === '') return defaultValue;
                const parsed = JSON.parse(raw);
                return parsed !== null && parsed !== undefined ? parsed : defaultValue;
            } catch {
                return defaultValue;
            }
        },
        /**
         * @param {string} key
         * @param {any} value
         */
        setJSON(key, value) {
            try {
                return writeRaw(key, JSON.stringify(value));
            } catch {
                return false;
            }
        },
        /**
         * @param {string} key
         * @param {any} [defaultValue=null]
         */
        get(key, defaultValue = null) {
            try {
                const val = readRaw(key);
                return val !== null && val !== undefined ? val : defaultValue;
            } catch {
                return hasOwn(fallbackMap, key) ? fallbackMap[key] : defaultValue;
            }
        },
        /**
         * @param {string} key
         * @param {any} value
         */
        set(key, value) {
            try {
                return writeRaw(key, String(value));
            } catch {
                return false;
            }
        },
        /** @param {string} key */
        remove(key) {
            delete fallbackMap[key];
            try {
                const store = getStore();
                if (store) store.removeItem(key);
                return true;
            } catch {
                return false;
            }
        },
        /** @param {string} key */
        has(key) {
            try {
                const store = getStore();
                let hasInStore = false;
                try {
                    hasInStore = !!(store && store.getItem(key) !== null);
                } catch {
                    hasInStore = false;
                }
                if (hasInStore) return true;
                return hasOwn(fallbackMap, key);
            } catch {
                return hasOwn(fallbackMap, key);
            }
        },
        clear() {
            for (const k of Object.keys(fallbackMap)) delete fallbackMap[k];
            try {
                const store = getStore();
                if (store) store.clear();
                return true;
            } catch {
                return false;
            }
        }
    };
}

/**
 * Quota-safe and incognito-safe wrapper around localStorage and sessionStorage.
 */
export const storage = {
    ...createStorageArea({
        getStore: getLocalStore,
        fallbackMap: _memStorageFallback,
        allowQuotaCleanup: true
    }),
    session: createStorageArea({
        getStore: getSessionStore,
        fallbackMap: _memSessionFallback,
        allowQuotaCleanup: false
    })
};

/**
 * @param {string} key
 * @param {any} value
 */
export function safeSetItem(key, value) {
    return storage.set(key, value);
}

/**
 * @param {string} key
 * @param {any} [fallback=null]
 */
export function safeGetItem(key, fallback = null) {
    return storage.get(key, fallback);
}

/** @param {string} key */
export function safeRemoveItem(key) {
    return storage.remove(key);
}

export const safeStorage = {
    setItem: safeSetItem,
    getItem: safeGetItem,
    removeItem: safeRemoveItem
};

if (typeof window !== 'undefined') {
    window.storage = storage;
    window.safeStorage = safeStorage;
}
if (typeof globalThis !== 'undefined') {
    const g = /** @type {any} */ (globalThis);
    g.storage = storage;
    g.getStorageJSON = (/** @type {string} */ key, /** @type {any} */ defaultValue = null) => storage.getJSON(key, defaultValue);
    g.setStorageJSON = (/** @type {string} */ key, /** @type {any} */ value) => storage.setJSON(key, value);
}

// Guard direct Storage.prototype calls against Safari Private / QuotaExceededError
(function initStorageSafeGuard() {
    try {
        if (typeof Storage !== 'undefined' && Storage.prototype && !Storage.prototype._nishaGuarded) {
            Storage.prototype._nishaGuarded = true;
            /** @param {Storage} storageInstance */
            const getFallbackMap = (storageInstance) => {
                try {
                    if (typeof sessionStorage !== 'undefined' && storageInstance === sessionStorage) {
                        return _memSessionFallback;
                    }
                } catch {}
                return _memStorageFallback;
            };
            const originalSetItem = Storage.prototype.setItem;
            _nativeStorageSetItem = originalSetItem;
            Storage.prototype.setItem = function(key, value) {
                const fbMap = getFallbackMap(this);
                try {
                    originalSetItem.call(this, key, value);
                    if (fbMap[key] !== undefined) delete fbMap[key];
                } catch {
                    try {
                        if (typeof localStorage !== 'undefined' && this === localStorage) {
                            cleanStorageLimits();
                        }
                        originalSetItem.call(this, key, value);
                        if (fbMap[key] !== undefined) delete fbMap[key];
                    } catch {
                        fbMap[key] = String(value);
                    }
                }
            };
            const originalGetItem = Storage.prototype.getItem;
            Storage.prototype.getItem = function(key) {
                const fbMap = getFallbackMap(this);
                try {
                    const res = originalGetItem.call(this, key);
                    if (res !== null) return res;
                    return fbMap[key] !== undefined ? fbMap[key] : null;
                } catch {
                    return fbMap[key] !== undefined ? fbMap[key] : null;
                }
            };
            const originalRemoveItem = Storage.prototype.removeItem;
            if (typeof originalRemoveItem === 'function') {
                Storage.prototype.removeItem = function(key) {
                    const fbMap = getFallbackMap(this);
                    delete fbMap[key];
                    try {
                        originalRemoveItem.call(this, key);
                    } catch {}
                };
            }
        }
    } catch {}
})();

// ==========================================
// INDEXEDDB KEY-VAL STORE (POWERED BY CHROME `idb` v8)
// ==========================================
const DB_NAME = 'nisha_idb_v1';
const STORE_NAME = 'keyval';
/** @type {Promise<any> | null} */
let _dbPromise = null;

/**
 * Races a promise against a bounded timeout, returning fallbackVal on timeout without leaking timers.
 * @template T
 * @param {Promise<T>} promise
 * @param {number} timeoutMs
 * @param {T} fallbackVal
 * @returns {Promise<T>}
 */
function raceWithTimeout(promise, timeoutMs, fallbackVal) {
    /** @type {ReturnType<typeof setTimeout> | null} */
    let timerId = null;
    const timeoutPromise = new Promise((resolve) => {
        timerId = setTimeout(() => resolve(fallbackVal), timeoutMs);
    });
    return Promise.race([
        promise.finally(() => {
            if (timerId !== null) clearTimeout(timerId);
        }),
        timeoutPromise
    ]);
}

/**
 * Fallback opener for minimal non-native IndexedDB test stubs (without IDBOpenDBRequest).
 * @param {any} idbApi
 * @returns {Promise<any>}
 */
function openRawMockDatabase(idbApi) {
    const { promise, resolve } = Promise.withResolvers();
    let settled = false;
    /** @param {any} val */
    const safeResolve = (val) => {
        if (settled) return;
        settled = true;
        clearTimeout(openTimeoutId);
        resolve(val);
    };
    const openTimeoutId = setTimeout(() => {
        _dbPromise = null;
        safeResolve(null);
    }, 1200);
    try {
        const req = idbApi.open(DB_NAME, 1);
        req.onupgradeneeded = (/** @type {any} */ e) => {
            const db = e?.target?.result;
            if (db && !db.objectStoreNames.contains(STORE_NAME)) {
                db.createObjectStore(STORE_NAME);
            }
        };
        req.onsuccess = () => {
            const db = req.result;
            if (db) {
                db.onclose = () => { _dbPromise = null; };
                db.onversionchange = () => {
                    try { db.close(); } catch {}
                    _dbPromise = null;
                };
            }
            safeResolve(db || null);
        };
        req.onblocked = () => { _dbPromise = null; safeResolve(null); };
        req.onerror = () => { _dbPromise = null; safeResolve(null); };
    } catch {
        _dbPromise = null;
        safeResolve(null);
    }
    return promise;
}

/** @param {any} db */
function isIdbWrappedDb(db) {
    return Boolean(db && typeof db.get === 'function' && typeof db.put === 'function' && typeof db.getAllKeys === 'function');
}

function getIDBDatabase() {
    if (!_dbPromise) {
        const idbApi = (typeof window !== 'undefined' && window.indexedDB)
            ? window.indexedDB
            : (typeof indexedDB !== 'undefined' ? indexedDB : null);
        if (!idbApi) {
            return Promise.resolve(null);
        }

        const isNativeBrowserIdb = typeof IDBOpenDBRequest !== 'undefined' &&
            typeof indexedDB !== 'undefined' &&
            idbApi === indexedDB;

        if (!isNativeBrowserIdb) {
            _dbPromise = openRawMockDatabase(idbApi);
            return _dbPromise;
        }

        const openTask = openDB(DB_NAME, 1, {
            upgrade(db) {
                if (!db.objectStoreNames.contains(STORE_NAME)) {
                    db.createObjectStore(STORE_NAME);
                }
            },
            blocked() {
                _dbPromise = null;
            },
            blocking(_currentVersion, _blockedVersion, event) {
                try { /** @type {any} */ (event?.target)?.close?.(); } catch {}
                _dbPromise = null;
            },
            terminated() {
                _dbPromise = null;
            }
        }).catch((err) => {
            console.warn('[IDB] Failed to open IndexedDB:', err);
            _dbPromise = null;
            return null;
        });

        _dbPromise = raceWithTimeout(openTask, 1200, null).then((db) => {
            if (!db) {
                _dbPromise = null;
            }
            return db;
        });
    }
    return _dbPromise;
}

/**
 * Reads a value from IndexedDB by key, returning null on errors, timeouts, or missing entries.
 * @param {string} key
 * @returns {Promise<*>}
 */
export async function idbGet(key) {
    try {
        const db = await getIDBDatabase();
        if (!db) return null;
        if (isIdbWrappedDb(db)) {
            const val = await raceWithTimeout(
                db.get(STORE_NAME, key).catch(() => null),
                900,
                null
            );
            return val !== undefined ? val : null;
        }
        const { promise, resolve } = Promise.withResolvers();
        let settled = false;
        /** @param {any} val */
        const safeResolve = (val) => {
            if (settled) return;
            settled = true;
            clearTimeout(readTimeoutId);
            resolve(val);
        };
        const readTimeoutId = setTimeout(() => safeResolve(null), 900);
        try {
            const tx = db.transaction(STORE_NAME, 'readonly');
            tx.onerror = () => safeResolve(null);
            tx.onabort = () => safeResolve(null);
            const req = tx.objectStore(STORE_NAME).get(key);
            req.onsuccess = () => safeResolve(req.result !== undefined ? req.result : null);
            req.onerror = () => safeResolve(null);
        } catch {
            _dbPromise = null;
            safeResolve(null);
        }
        return promise;
    } catch {
        _dbPromise = null;
        return null;
    }
}

/**
 * Writes a value to IndexedDB by key.
 * @param {string} key
 * @param {*} val
 * @returns {Promise<boolean>}
 */
export async function idbSet(key, val) {
    try {
        const db = await getIDBDatabase();
        if (!db) return false;
        if (isIdbWrappedDb(db)) {
            await db.put(STORE_NAME, val, key);
            return true;
        }
        const { promise, resolve } = Promise.withResolvers();
        try {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => resolve(false);
            tx.onabort = () => resolve(false);
            tx.objectStore(STORE_NAME).put(val, key);
        } catch {
            _dbPromise = null;
            resolve(false);
        }
        return promise;
    } catch {
        _dbPromise = null;
        return false;
    }
}

/**
 * Deletes an entry from IndexedDB by key.
 * @param {string} key
 * @returns {Promise<boolean>}
 */
export async function idbDel(key) {
    try {
        const db = await getIDBDatabase();
        if (!db) return false;
        if (isIdbWrappedDb(db)) {
            await db.delete(STORE_NAME, key);
            return true;
        }
        const { promise, resolve } = Promise.withResolvers();
        try {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => resolve(false);
            tx.onabort = () => resolve(false);
            tx.objectStore(STORE_NAME).delete(key);
        } catch {
            _dbPromise = null;
            resolve(false);
        }
        return promise;
    } catch {
        _dbPromise = null;
        return false;
    }
}

/**
 * Lists all keys stored in the IndexedDB keyval store.
 * @returns {Promise<any[]>}
 */
export async function idbGetAllKeys() {
    try {
        const db = await getIDBDatabase();
        if (!db) return [];
        if (isIdbWrappedDb(db)) {
            const keys = await db.getAllKeys(STORE_NAME);
            return Array.isArray(keys) ? keys : [];
        }
        const { promise, resolve } = Promise.withResolvers();
        try {
            const tx = db.transaction(STORE_NAME, 'readonly');
            tx.onerror = () => resolve([]);
            tx.onabort = () => resolve([]);
            const store = tx.objectStore(STORE_NAME);
            if (typeof store.getAllKeys === 'function') {
                const req = store.getAllKeys();
                req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
                req.onerror = () => resolve([]);
            } else {
                /** @type {IDBValidKey[]} */
                const keys = [];
                const req = store.openKeyCursor ? store.openKeyCursor() : store.openCursor();
                req.onsuccess = (/** @type {Event} */ e) => {
                    const cursor = /** @type {IDBRequest} */ (e.target).result;
                    if (cursor) {
                        keys.push(cursor.key);
                        cursor.continue();
                    } else {
                        resolve(keys);
                    }
                };
                req.onerror = () => resolve(keys);
            }
        } catch {
            _dbPromise = null;
            resolve([]);
        }
        return promise;
    } catch {
        _dbPromise = null;
        return [];
    }
}

/**
 * Clears all Nova Poshta cached keys (`np_*`) from IndexedDB.
 * @returns {Promise<boolean>}
 */
export async function idbClearNP() {
    try {
        const db = await getIDBDatabase();
        if (!db) return false;
        if (isIdbWrappedDb(db)) {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            for await (const cursor of tx.store) {
                if (typeof cursor.key === 'string' && cursor.key.startsWith('np_')) {
                    await cursor.delete();
                }
            }
            await tx.done;
            return true;
        }
        const { promise, resolve } = Promise.withResolvers();
        try {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => resolve(false);
            tx.onabort = () => resolve(false);
            const store = tx.objectStore(STORE_NAME);
            if (typeof store.openCursor === 'function') {
                const req = store.openCursor();
                req.onsuccess = (/** @type {Event} */ e) => {
                    const cursor = /** @type {IDBRequest} */ (e.target).result;
                    if (cursor) {
                        if (typeof cursor.key === 'string' && cursor.key.startsWith('np_')) {
                            cursor.delete();
                        }
                        cursor.continue();
                    }
                };
            } else {
                resolve(false);
            }
        } catch {
            _dbPromise = null;
            resolve(false);
        }
        return promise;
    } catch {
        _dbPromise = null;
        return false;
    }
}

if (typeof window !== 'undefined') {
    window.idbGet = idbGet;
    window.idbSet = idbSet;
    window.idbDel = idbDel;
    window.idbGetAllKeys = idbGetAllKeys;
    window.idbClearNP = idbClearNP;
}

registerActions({
    cleanStorageLimits,
    idbGet,
    idbSet,
    idbDel,
    idbGetAllKeys,
    idbClearNP
});
