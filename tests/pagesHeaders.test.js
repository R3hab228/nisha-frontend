// tests/pagesHeaders.test.js
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildPagesHeaders, vercelSourceToPagesPath, PAGES_HEADERS_MAX_LINE } from '../scripts/pages-headers.mjs';

const vercelJson = JSON.parse(readFileSync(resolve(import.meta.dirname, '..', 'vercel.json'), 'utf8'));
const globalRule = vercelJson.headers.find((/** @type {any} */ r) => r.source === '/(.*)');
const vercelCsp = globalRule.headers.find((/** @type {any} */ h) => h.key === 'Content-Security-Policy').value;

describe('Cloudflare Pages _headers из vercel.json', () => {
    const out = buildPagesHeaders(vercelJson);

    it('переносит на все пути CSP байт-в-байт и базовые заголовки безопасности', () => {
        const globalBlock = out.split('\n\n').find((b) => b.startsWith('/*\n'));
        expect(globalBlock).toBeTruthy();
        expect(globalBlock).toContain(`  Content-Security-Policy: ${vercelCsp}`);
        expect(globalBlock).toContain('  Strict-Transport-Security: max-age=63072000; includeSubDomains; preload');
        expect(globalBlock).toContain('  X-Frame-Options: SAMEORIGIN');
        expect(globalBlock).toContain('  X-Content-Type-Options: nosniff');
        expect(globalBlock).toContain('  Referrer-Policy: strict-origin-when-cross-origin');
        expect(globalBlock).toContain('  Permissions-Policy: ');
    });

    it('закрывает зеркало *.pages.dev от индексации и сохраняет кэш-правила для sw.js и /assets', () => {
        expect(out).toContain('https://:project.pages.dev/*\n  X-Robots-Tag: noindex, nofollow');
        expect(out).toContain('/sw.js\n  Cache-Control: no-cache, must-revalidate, max-age=0');
        expect(out).toContain('/assets/*\n  Cache-Control: public, max-age=31536000, immutable');
        expect(out).not.toMatch(/^\/\(/m);
    });

    it('укладывается в лимит длины строки Cloudflare Pages и падает при превышении', () => {
        for (const line of out.split('\n')) expect(line.length).toBeLessThanOrEqual(PAGES_HEADERS_MAX_LINE);
        expect(() => buildPagesHeaders({ headers: [{ source: '/(.*)', headers: [{ key: 'X-Big', value: 'a'.repeat(2100) }] }] })).toThrow(/2000/);
    });

    it('переводит шаблоны путей и пропускает непредставимые', () => {
        expect(vercelSourceToPagesPath('/(.*)')).toBe('/*');
        expect(vercelSourceToPagesPath('/locales/(.*)')).toBe('/locales/*');
        expect(vercelSourceToPagesPath('/index.html')).toBe('/index.html');
        expect(vercelSourceToPagesPath('/(return-policy|privacy-policy)(.html)?')).toBeNull();
    });
});
