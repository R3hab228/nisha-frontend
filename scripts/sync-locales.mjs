// @ts-check
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const LOCALE_CODES = /** @type {const} */ (['ua', 'ru', 'en']);

/**
 * Recursively flattens a nested locale object into dot-delimited keys.
 * @param {Record<string, any>} obj
 * @param {string} [prefix]
 * @returns {Set<string>}
 */
function collectLocaleKeys(obj, prefix = '') {
    /** @type {Set<string>} */
    const keys = new Set();
    for (const [key, value] of Object.entries(obj)) {
        const fullKey = prefix ? `${prefix}.${key}` : key;
        if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
            for (const nested of collectLocaleKeys(value, fullKey)) {
                keys.add(nested);
            }
        } else {
            keys.add(fullKey);
        }
    }
    return keys;
}

/**
 * Writes UTF-8 file content only when it differs from the current file on disk
 * (avoids redundant disk writes and Vite watcher loops).
 * @param {string} filePath
 * @param {string} content
 * @returns {boolean}
 */
function writeIfChanged(filePath, content) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    if (fs.existsSync(filePath)) {
        const current = fs.readFileSync(filePath, 'utf8');
        if (current === content) return false;
    }
    fs.writeFileSync(filePath, content, 'utf8');
    return true;
}

/**
 * Synchronizes canonical `locales/{ua,ru,en}.json` files into:
 * - `public/locales/{ua,ru,en}.json`
 * - `locales.json`
 * - `public/locales.json`
 *
 * @param {string} [rootDir]
 * @returns {{ updatedFiles: string[], checkedFiles: number }}
 */
export function syncLocales(rootDir = path.resolve(import.meta.dirname, '..')) {
    const localesDir = path.join(rootDir, 'locales');
    const publicLocalesDir = path.join(rootDir, 'public', 'locales');

    /** @type {Record<string, any>} */
    const bundle = {};
    /** @type {Map<string, Set<string>>} */
    const keySets = new Map();
    /** @type {string[]} */
    const updatedFiles = [];

    for (const lang of LOCALE_CODES) {
        const sourcePath = path.join(localesDir, `${lang}.json`);
        if (!fs.existsSync(sourcePath)) {
            throw new Error(`[sync-locales] Missing canonical locale file: ${sourcePath}`);
        }
        const raw = fs.readFileSync(sourcePath, 'utf8');
        const parsed = JSON.parse(raw);
        bundle[lang] = parsed;
        keySets.set(lang, collectLocaleKeys(parsed));

        const targetSingle = path.join(publicLocalesDir, `${lang}.json`);
        if (writeIfChanged(targetSingle, raw)) {
            updatedFiles.push(path.relative(rootDir, targetSingle));
        }
    }

    const baseKeys = keySets.get('ua') || new Set();
    for (const lang of LOCALE_CODES) {
        if (lang === 'ua') continue;
        const langKeys = keySets.get(lang) || new Set();
        const missing = [...baseKeys].filter((k) => !langKeys.has(k));
        const extra = [...langKeys].filter((k) => !baseKeys.has(k));
        if (missing.length > 0 || extra.length > 0) {
            throw new Error(
                `[sync-locales] Key mismatch in locales/${lang}.json (missing: ${missing.length}, extra: ${extra.length})`
            );
        }
    }

    const bundleJson = `${JSON.stringify(bundle, null, 2)}\n`;
    const rootBundlePath = path.join(rootDir, 'locales.json');
    const publicBundlePath = path.join(rootDir, 'public', 'locales.json');

    if (writeIfChanged(rootBundlePath, bundleJson)) {
        updatedFiles.push(path.relative(rootDir, rootBundlePath));
    }
    if (writeIfChanged(publicBundlePath, bundleJson)) {
        updatedFiles.push(path.relative(rootDir, publicBundlePath));
    }

    return {
        updatedFiles,
        checkedFiles: LOCALE_CODES.length + 2
    };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
    const result = syncLocales();
    if (result.updatedFiles.length > 0) {
        console.log(`[sync-locales] Updated ${result.updatedFiles.length} file(s): ${result.updatedFiles.join(', ')}`);
    } else {
        console.log(`[sync-locales] All ${result.checkedFiles} locale targets are already up to date.`);
    }
}
