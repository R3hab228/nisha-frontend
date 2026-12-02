// tests/themeSwitcher.test.js
import { describe, it, expect, beforeEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

/** Минимальный фейковый элемент DOM (в проекте тесты работают без jsdom) */
function createFakeEl(tag = 'div') {
    /** @type {Record<string, string>} */
    const attrs = {};
    /** @type {Record<string, Function[]>} */
    const listeners = {};
    const classes = new Set();
    /** @type {any} */
    const el = {
        tagName: tag.toUpperCase(),
        textContent: '',
        offsetWidth: 0,
        sheet: null,
        children: /** @type {any[]} */ ([]),
        classList: {
            add: (/** @type {string} */ c) => classes.add(c),
            remove: (/** @type {string} */ c) => classes.delete(c),
            contains: (/** @type {string} */ c) => classes.has(c),
            toggle: (/** @type {string} */ c, /** @type {boolean} */ force) => (force ? classes.add(c) : classes.delete(c))
        },
        getAttribute: (/** @type {string} */ k) => (k in attrs ? attrs[k] : null),
        setAttribute: (/** @type {string} */ k, /** @type {string} */ v) => { attrs[k] = String(v); },
        removeAttribute: (/** @type {string} */ k) => { delete attrs[k]; },
        hasAttribute: (/** @type {string} */ k) => k in attrs,
        addEventListener: (/** @type {string} */ type, /** @type {Function} */ fn) => { (listeners[type] ||= []).push(fn); },
        fire: (/** @type {string} */ type) => (listeners[type] || []).forEach((fn) => fn()),
        querySelector: () => null
    };
    Object.defineProperty(el, 'href', {
        get: () => attrs.href || '',
        set: (v) => { attrs.href = String(v); }
    });
    return el;
}

function installFakeDom() {
    /** @type {Record<string, any>} */
    const byId = {};
    const store = new Map();
    const meta = createFakeEl('meta');
    meta.setAttribute('content', '#000a1a');
    const head = createFakeEl('head');
    head.appendChild = (/** @type {any} */ child) => {
        head.children.push(child);
        if (child.id) byId[child.id] = child;
        // Имитируем загрузку CSS темы
        queueMicrotask(() => { child.sheet = {}; child.fire('load'); });
        return child;
    };
    /** @param {string} id */
    const makeToggle = (id) => {
        const glyph = createFakeEl('span');
        glyph.textContent = '▮';
        const btn = createFakeEl('button');
        btn.id = id;
        btn.classList.add('is-classic');
        btn.querySelector = (/** @type {string} */ sel) => (sel === '.theme-glyph' ? glyph : null);
        byId[id] = btn;
    };
    makeToggle('profileThemeToggleBtn');
    makeToggle('modalProfileThemeToggleBtn');

    globalThis.localStorage = /** @type {any} */ ({
        getItem: (/** @type {string} */ k) => (store.has(k) ? store.get(k) : null),
        setItem: (/** @type {string} */ k, /** @type {string} */ v) => { store.set(k, String(v)); },
        removeItem: (/** @type {string} */ k) => { store.delete(k); },
        clear: () => store.clear()
    });
    globalThis.document = /** @type {any} */ ({
        readyState: 'complete',
        documentElement: createFakeEl('html'),
        head,
        addEventListener: () => {},
        createElement: (/** @type {string} */ tag) => createFakeEl(tag),
        getElementById: (/** @type {string} */ id) => byId[id] || null,
        querySelector: (/** @type {string} */ sel) => (sel === 'meta[name="theme-color"]' ? meta : null)
    });
    return { byId, store, meta, head };
}

describe('Theme switcher — КЛАСИКА / ЗИМА (js/core/theme.js)', () => {
    /** @type {any} */
    let theme;
    /** @type {ReturnType<typeof installFakeDom>} */
    let dom;
    const prevDocument = globalThis.document;
    const prevStorage = globalThis.localStorage;

    beforeEach(async () => {
        vi.resetModules();
        dom = installFakeDom();
        theme = await import('../js/core/theme.js');
        return () => {
            globalThis.document = prevDocument;
            globalThis.localStorage = prevStorage;
        };
    });

    it('по умолчанию классика: без data-theme и без лишнего CSS', () => {
        expect(theme.getActiveTheme()).toBe('classic');
        expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
        expect(document.getElementById('nishaThemeStylesheet')).toBeNull();
    });

    it('переключает КЛАСИКА → ЗИМА → КЛАСИКА, сохраняет выбор и обновляет оба переключателя', async () => {
        await theme.cycleTheme();

        expect(document.documentElement.getAttribute('data-theme')).toBe('winter');
        expect(localStorage.getItem('nisha_theme')).toBe('winter');
        expect(document.getElementById('nishaThemeStylesheet')?.getAttribute('href')).toBe('/themes/winter.css');
        expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe('#0b1a2e');
        for (const id of ['profileThemeToggleBtn', 'modalProfileThemeToggleBtn']) {
            const btn = /** @type {HTMLElement} */ (document.getElementById(id));
            expect(btn.classList.contains('is-winter')).toBe(true);
            expect(btn.classList.contains('is-classic')).toBe(false);
            const glyphEl = /** @type {any} */ (btn.querySelector('.theme-glyph'));
            expect(glyphEl.getAttribute('data-glyph')).toBe('winter');
            expect(glyphEl.innerHTML).toBe(theme.THEME_GLYPH_SVG.winter);
            expect(glyphEl.innerHTML).toContain('viewBox="0 0 9 9"');
            expect(btn.getAttribute('aria-label')).toMatch(/ЗИМА|WINTER|winter/i);
        }

        await theme.cycleTheme();
        expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
        expect(localStorage.getItem('nisha_theme')).toBeNull();
        expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe('#000a1a');
        const classicGlyph = /** @type {any} */ (document.getElementById('profileThemeToggleBtn')?.querySelector('.theme-glyph'));
        expect(classicGlyph.getAttribute('data-glyph')).toBe('classic');
        expect(classicGlyph.innerHTML).toBe(theme.THEME_GLYPH_SVG.classic);
        expect(dom.head.children.filter((/** @type {any} */ c) => c.id === 'nishaThemeStylesheet')).toHaveLength(1);
    });

    it('игнорирует неизвестные значения темы', async () => {
        expect(theme.parseThemeName('WINTER')).toBe('winter');
        expect(theme.parseThemeName('summer<script>')).toBeNull();
        await theme.setTheme('bogus');
        expect(theme.getActiveTheme()).toBe('classic');
    });
});

describe('Theme wiring & isolation', () => {
    const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const winterCss = fs.readFileSync(path.join(ROOT, 'public', 'themes', 'winter.css'), 'utf8');
    const winterCore = fs.readFileSync(path.join(ROOT, 'css', '10-theme-winter-core.css'), 'utf8');
    const earlyInit = fs.readFileSync(path.join(ROOT, 'public', 'early-init.js'), 'utf8');

    it('добавляет строку «ТЕМА» под «ВАЛЮТА» в сайдбаре и модальном профиле', () => {
        for (const prefix of ['profile', 'modalProfile']) {
            const currencyIdx = indexHtml.indexOf(`id=${prefix}CurrencyToggleBtn`);
            const themeIdx = indexHtml.indexOf(`id=${prefix}ThemeToggleBtn`);
            expect(currencyIdx).toBeGreaterThan(-1);
            expect(themeIdx).toBeGreaterThan(currencyIdx);
        }
        expect(indexHtml.match(/data-action=cycle-theme/g)?.length).toBe(2);
        expect(indexHtml.match(/data-i18n=profile\.theme_label/g)?.length).toBe(2);
    });

    it('переводит пункт на все языки', () => {
        for (const lang of ['ua', 'ru', 'en']) {
            const loc = JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', `${lang}.json`), 'utf8'));
            const profile = (loc.translation || loc).profile || {};
            expect(profile.theme_label, lang).toBeTruthy();
            expect(profile.theme_classic, lang).toBeTruthy();
            expect(profile.theme_winter, lang).toBeTruthy();
        }
    });

    it('каждое правило зимней темы ограничено html[data-theme="winter"] (классика не затрагивается)', () => {
        for (const [css, minRules] of [[winterCss, 40], [winterCore, 3]]) {
            const withoutComments = String(css).replace(/\/\*[\s\S]*?\*\//g, '');
            const selectorGroups = [...withoutComments.matchAll(/([^{}@]+)\{[^{}]*\}/g)]
                .map((m) => m[1].trim())
                .filter((sel) => sel && !/^(from|to|\d+%)$/.test(sel));
            expect(selectorGroups.length).toBeGreaterThanOrEqual(Number(minRules));
            for (const group of selectorGroups) {
                for (const sel of group.split(',').map((s) => s.trim()).filter(Boolean)) {
                    expect(sel.startsWith('html[data-theme="winter"]'), `unscoped selector: ${sel}`).toBe(true);
                }
            }
        }
    });

    it('зима меняет сами цвета элементов, без полупрозрачных подложек и свечений поверх', () => {
        const coreNoComments = winterCore.replace(/\/\*[\s\S]*?\*\//g, '');
        expect(coreNoComments).not.toMatch(/\.wrapper\s*\{[^}]*rgba\(/);
        expect(coreNoComments).toMatch(/body\s*\{[^}]*background-image:\s*none/);
        const cssNoComments = winterCss.replace(/\/\*[\s\S]*?\*\//g, '');
        const glowShadows = cssNoComments.match(/box-shadow:\s*(?!none)[^;]*rgba\([^)]*\)[^;]*;/g) || [];
        expect(glowShadows).toEqual([]);
    });

    it('снег не перехватывает клики и отключается при уменьшении движения', () => {
        expect(winterCss).toMatch(/body::after\s*\{[^}]*pointer-events:\s*none/);
        expect(winterCss).toContain('prefers-reduced-motion: reduce');
    });

    it('ранний скрипт применяет только разрешённую тему до отрисовки', () => {
        expect(earlyInit).toContain("localStorage.getItem('nisha_theme') === 'winter'");
        expect(earlyInit).toContain("setAttribute('blocking', 'render')");
        expect(earlyInit).toContain("'/themes/winter.css'");
    });
});
