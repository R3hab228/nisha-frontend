// @ts-check
// ==========================================
// NISHA CORE — RUNTIME ENVIRONMENT ACCESSORS
// Zero-dependency helpers replacing legacy `typeof global !== 'undefined'` checks.
// ==========================================

/**
 * @param {string} name
 * @returns {any}
 */
function readRuntimeProp(name) {
    if (typeof window !== 'undefined' && window && /** @type {any} */ (window)[name] !== undefined) {
        return /** @type {any} */ (window)[name];
    }
    if (typeof globalThis !== 'undefined' && /** @type {any} */ (globalThis)[name] !== undefined) {
        return /** @type {any} */ (globalThis)[name];
    }
    return undefined;
}

/** @returns {import('./types.js').NishaSupabaseClient | null} */
export function getRuntimeSupabase() {
    return readRuntimeProp('_supabase') || null;
}

/** @returns {import('./types.js').NishaUser | null} */
export function getRuntimeUser() {
    return readRuntimeProp('currentUser') || null;
}

/** @returns {import('./types.js').NishaUserProfile | null} */
export function getRuntimeProfile() {
    return readRuntimeProp('userProfile') || null;
}

/** @returns {Array<import('./types.js').NishaItem>} */
export function getRuntimeCatalog() {
    const items = readRuntimeProp('allItems');
    return Array.isArray(items) ? items : [];
}

/** @returns {import('./types.js').NishaItem | null} */
export function getRuntimeOpenedItem() {
    return readRuntimeProp('currentOpenedItem') || null;
}

/** @returns {Array<string | number>} */
export function getRuntimeFavorites() {
    const favs = readRuntimeProp('favorites');
    return Array.isArray(favs) ? favs : [];
}

/** @returns {string|null} */
export function getRuntimeFingerprint() {
    return readRuntimeProp('clientFingerprint') || null;
}

/** @returns {import('./types.js').NishaStorageApi | null} */
export function getRuntimeStorage() {
    return readRuntimeProp('storage') || null;
}

/** @returns {import('./types.js').NishaApiClient | null} */
export function getRuntimeApiClient() {
    return readRuntimeProp('apiClient') || null;
}

/** @returns {boolean} */
export function isSiteHackedMode() {
    return Boolean(readRuntimeProp('isHacked'));
}

/** @returns {any} */
export function getTurnstileApi() {
    return readRuntimeProp('turnstile') || null;
}

/** @returns {any} */
export function getLenisInstance() {
    return readRuntimeProp('lenis') || null;
}

/**
 * Escapes HTML special characters safely without requiring DOM or circular helper imports.
 * @param {unknown} value
 * @returns {string}
 */
export function escapeHtmlSafe(value) {
    return String(value ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

/**
 * Escapes attribute values safely for HTML attribute interpolation.
 * @param {unknown} value
 * @returns {string}
 */
export function escapeAttrSafe(value) {
    return escapeHtmlSafe(value).replaceAll('`', '&#96;');
}

/**
 * Safely translates an i18n key via active i18next instance with fallback string.
 * Supports `(key, fallback)`, `(key, opts, fallback)`, and `(key, fallback, opts)`.
 * @param {string} key
 * @param {Record<string, any>|string} [optionsOrFallback='']
 * @param {Record<string, any>|string} [fallbackOrOptions='']
 * @returns {string}
 */
export function tSafe(key, optionsOrFallback = '', fallbackOrOptions = '') {
    const i18n = readRuntimeProp('i18next');
    const firstIsObj = optionsOrFallback !== null && typeof optionsOrFallback === 'object';
    const secondIsObj = fallbackOrOptions !== null && typeof fallbackOrOptions === 'object';
    /** @type {Record<string, any>|undefined} */
    const rawOpts = firstIsObj ? optionsOrFallback : (secondIsObj ? fallbackOrOptions : undefined);
    const defaultText = firstIsObj
        ? (optionsOrFallback.defaultValue ?? (typeof fallbackOrOptions === 'string' ? fallbackOrOptions : ''))
        : (typeof optionsOrFallback === 'string' ? optionsOrFallback : '');
    const hasRealI18nExists = Boolean(i18n && typeof i18n.exists === 'function');
    const opts = rawOpts
        ? (rawOpts.defaultValue === undefined && defaultText ? { ...rawOpts, defaultValue: defaultText } : rawOpts)
        : (hasRealI18nExists && defaultText ? { defaultValue: defaultText } : undefined);
    if (i18n && typeof i18n.t === 'function') {
        const res = opts !== undefined ? i18n.t(key, opts) : i18n.t(key);
        if (res !== undefined && res !== null && res !== '' && (!hasRealI18nExists || res !== key || !defaultText)) {
            return String(res);
        }
    }
    let text = String(defaultText ?? '');
    if (opts && text.includes('{{')) {
        text = text.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, varName) => (
            Object.hasOwn(opts, varName) && opts[varName] !== undefined && opts[varName] !== null
                ? String(opts[varName])
                : match
        ));
    }
    return text;
}

/**
 * Resolves the active UI language normalized to 'ua' | 'ru' | 'en'.
 * @returns {'ua'|'ru'|'en'}
 */
export function getRuntimeSiteLang() {
    /** @param {any} val */
    const normalize = (val) => {
        const clean = String(val || '').trim().toLowerCase();
        if (!clean) return null;
        if (clean === 'ua' || clean === 'uk' || clean.startsWith('uk-') || clean.startsWith('ua-')) return 'ua';
        if (clean === 'ru' || clean.startsWith('ru-')) return 'ru';
        if (clean === 'en' || clean.startsWith('en-')) return 'en';
        return null;
    };

    const i18n = readRuntimeProp('i18next');
    if (i18n && i18n.language) {
        const l = normalize(i18n.language);
        if (l) return l;
    }

    const store = getRuntimeStorage();
    if (store && typeof store.get === 'function') {
        const l = normalize(store.get('nisha_lang', ''));
        if (l) return l;
    }

    try {
        if (typeof localStorage !== 'undefined') {
            const l = normalize(localStorage.getItem('nisha_lang'));
            if (l) return l;
        }
    } catch {}

    if (typeof document !== 'undefined' && document.documentElement) {
        const l = normalize(document.documentElement.lang);
        if (l) return l;
    }

    return 'ua';
}
