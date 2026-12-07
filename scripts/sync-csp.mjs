// @ts-check
// Синхронизирует <meta http-equiv=Content-Security-Policy> в index.html с CSP из vercel.json.
// vercel.json — единственный источник правды. Директивы, которые браузер игнорирует в <meta>
// (frame-ancestors, report-uri, report-to, sandbox), из meta убираются.
// Запуск: npm run sync:csp. Проверка в CI: после запуска git diff должен быть пустым.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const META_UNSUPPORTED_DIRECTIVES = ['frame-ancestors', 'report-uri', 'report-to', 'sandbox'];

/**
 * @param {{ headers?: Array<{ source: string, headers: Array<{ key: string, value: string }> }> }} vercelConfig
 * @returns {string}
 */
export function getVercelCsp(vercelConfig) {
    for (const rule of vercelConfig.headers || []) {
        if (rule.source !== '/(.*)') continue;
        const csp = rule.headers.find(h => h.key.toLowerCase() === 'content-security-policy');
        if (csp) return csp.value;
    }
    throw new Error('vercel.json: Content-Security-Policy for /(.*) not found');
}

/**
 * @param {string} headerCsp
 * @returns {string}
 */
export function toMetaCsp(headerCsp) {
    return headerCsp
        .split(';')
        .map(d => d.trim())
        .filter(d => d && !META_UNSUPPORTED_DIRECTIVES.includes(d.split(/\s+/)[0].toLowerCase()))
        .join('; ');
}

const META_RE = /(<meta http-equiv=Content-Security-Policy content=")([^"]*)(">)/;

/**
 * @param {string} html
 * @param {string} metaCsp
 * @returns {string}
 */
export function replaceMetaCsp(html, metaCsp) {
    if (!META_RE.test(html)) throw new Error('index.html: CSP <meta> not found');
    return html.replace(META_RE, (_, a, _old, c) => a + metaCsp + c);
}

export function syncCsp(rootDir = process.cwd()) {
    const vercel = JSON.parse(readFileSync(resolve(rootDir, 'vercel.json'), 'utf8'));
    const htmlPath = resolve(rootDir, 'index.html');
    const html = readFileSync(htmlPath, 'utf8');
    const next = replaceMetaCsp(html, toMetaCsp(getVercelCsp(vercel)));
    if (next !== html) writeFileSync(htmlPath, next);
    return next !== html;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const changed = syncCsp();
    console.log(changed ? 'index.html CSP meta updated from vercel.json' : 'index.html CSP meta already in sync');
}
