import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { getVercelCsp, replaceMetaCsp, toMetaCsp } from '../scripts/sync-csp.mjs';

const root = resolve(import.meta.dirname, '..');

describe('CSP: vercel.json is the single source for the index.html <meta>', () => {
    it('index.html meta equals the vercel.json CSP without header-only directives', () => {
        const vercel = JSON.parse(readFileSync(resolve(root, 'vercel.json'), 'utf8'));
        const html = readFileSync(resolve(root, 'index.html'), 'utf8');
        const meta = html.match(/<meta http-equiv=Content-Security-Policy content="([^"]*)">/)[1];
        expect(meta).toBe(toMetaCsp(getVercelCsp(vercel)));
    });

    it('drops frame-ancestors and report-uri, which browsers ignore in <meta>', () => {
        const out = toMetaCsp("default-src 'self'; frame-ancestors 'self'; report-uri https://r.example/; img-src *");
        expect(out).toBe("default-src 'self'; img-src *");
    });

    it('replaces only the CSP meta content', () => {
        const html = '<head><meta http-equiv=Content-Security-Policy content="old"><title>x</title></head>';
        expect(replaceMetaCsp(html, "default-src 'self'")).toBe(
            '<head><meta http-equiv=Content-Security-Policy content="default-src \'self\'"><title>x</title></head>'
        );
    });
});
