import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve(import.meta.dirname, '..');

function collectJsFiles(dir) {
    /** @type {string[]} */
    const out = [];
    if (!fs.existsSync(dir)) return out;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            out.push(...collectJsFiles(full));
        } else if (entry.isFile() && entry.name.endsWith('.js')) {
            out.push(full);
        }
    }
    return out;
}

describe('Bundle Size Budget, Lazy CSS Split & Production Console Guard', () => {
    it('routes measurements-core and auth-otp-flow out of eager startup chunks in vite.config.mjs', () => {
        const viteCfg = fs.readFileSync(path.join(ROOT, 'vite.config.mjs'), 'utf8');
        const profileBundle = fs.readFileSync(path.join(ROOT, 'js', 'profile', 'profile-modal-bundle.js'), 'utf8');
        const eagerProfileCss = fs.readFileSync(path.join(ROOT, 'css', '08-profile-and-pwa.css'), 'utf8');
        const lazyProfileCss = fs.readFileSync(path.join(ROOT, 'css', 'lazy-profile-modal.css'), 'utf8');

        expect(viteCfg).toContain("return 'app-measurements'");
        expect(viteCfg).toContain("return 'app-pwa'");
        expect(viteCfg).toContain("return 'app-catalog-info'");
        expect(viteCfg).toContain('auth-otp-flow');
        expect(viteCfg).toContain('syncLocalesPlugin()');
        expect(profileBundle).toContain('lazy-profile-modal.css');
        expect(eagerProfileCss).toContain('.profile-delivery-collapse.collapsed');
        expect(eagerProfileCss).not.toContain('.profile-np-dropdown');
        expect(lazyProfileCss).toContain('.profile-np-dropdown');
    });

    it('contains zero unguarded console.log calls in production js/** modules', () => {
        const jsFiles = collectJsFiles(path.join(ROOT, 'js'));
        const violations = [];

        for (const file of jsFiles) {
            const rel = path.relative(ROOT, file).replaceAll('\\', '/');
            const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
            lines.forEach((line, idx) => {
                if (!/\bconsole\.log\(/.test(line)) return;
                const contextWindow = lines.slice(Math.max(0, idx - 3), idx + 1).join('\n');
                const isDebugGuarded = /__NISHA_DEBUG__|debugLog|isDev|DEBUG/.test(contextWindow);
                if (!isDebugGuarded) {
                    violations.push(`${rel}:${idx + 1}: ${line.trim()}`);
                }
            });
        }

        expect(violations).toEqual([]);
    });

    it('enforces startup bundle budgets on dist/assets when a production build is present', () => {
        const assetsDir = path.join(ROOT, 'dist', 'assets');
        if (!fs.existsSync(assetsDir)) return;

        const files = fs.readdirSync(assetsDir);
        const findChunk = (prefix, ext) => files.find((f) => f.startsWith(prefix) && f.endsWith(ext));

        const appCore = findChunk('app-core-', '.js');
        const appProfile = findChunk('app-profile-', '.js');
        const appCatalog = findChunk('app-catalog-', '.js');
        const appMeasurements = findChunk('app-measurements-', '.js');
        const mainCss = findChunk('main-', '.css');
        const lazyProfileCss = findChunk('lazy-profile-modal-', '.css');

        expect(appCore).toBeTruthy();
        expect(appProfile).toBeTruthy();
        expect(appCatalog).toBeTruthy();
        expect(appMeasurements).toBeTruthy();
        expect(mainCss).toBeTruthy();
        expect(lazyProfileCss).toBeTruthy();

        const measure = (filename) => {
            const buf = fs.readFileSync(path.join(assetsDir, filename));
            return {
                rawKb: buf.length / 1024,
                gzipKb: zlib.gzipSync(buf).length / 1024
            };
        };

        const coreSize = measure(appCore);
        const profileSize = measure(appProfile);
        const catalogSize = measure(appCatalog);
        const cssSize = measure(mainCss);

        expect(coreSize.rawKb).toBeLessThanOrEqual(136);
        expect(coreSize.gzipKb).toBeLessThanOrEqual(42);
        expect(profileSize.rawKb).toBeLessThanOrEqual(50);
        expect(profileSize.gzipKb).toBeLessThanOrEqual(16);
        expect(catalogSize.rawKb).toBeLessThanOrEqual(106);
        expect(catalogSize.gzipKb).toBeLessThanOrEqual(33);
        expect(cssSize.rawKb).toBeLessThanOrEqual(112);
        expect(cssSize.gzipKb).toBeLessThanOrEqual(22);
    });

    it('keeps every JS chunk under 1000 kB except the lazy HEIC decoder, which is never preloaded on startup', () => {
        const assetsDir = path.join(ROOT, 'dist', 'assets');
        const indexHtmlPath = path.join(ROOT, 'dist', 'index.html');
        if (!fs.existsSync(assetsDir) || !fs.existsSync(indexHtmlPath)) return;

        const oversized = fs.readdirSync(assetsDir)
            .filter((f) => f.endsWith('.js') && !f.startsWith('feature-heic-'))
            .filter((f) => fs.statSync(path.join(assetsDir, f)).size / 1024 > 1000);
        expect(oversized).toEqual([]);

        const indexHtml = fs.readFileSync(indexHtmlPath, 'utf8');
        expect(indexHtml).not.toContain('feature-heic');

        const viteCfg = fs.readFileSync(path.join(ROOT, 'vite.config.mjs'), 'utf8');
        expect(viteCfg).toContain('chunkBudgetPlugin()');
        expect(viteCfg).toContain("new Set(['feature-heic'])");
    });
});
