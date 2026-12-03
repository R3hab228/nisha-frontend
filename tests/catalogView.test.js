// @ts-nocheck
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { normalizeCatalogView, readCatalogView, saveCatalogView, CATALOG_VIEW_KEY, handleListKeydown } from '../js/catalog/catalog-view.js';

const ROOT = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

describe('вид каталога: плитка / таблица', () => {
    afterEach(() => { delete globalThis.localStorage; });

    it('понимает только grid и list, всё остальное — плитка', () => {
        expect(normalizeCatalogView('list')).toBe('list');
        expect(normalizeCatalogView('grid')).toBe('grid');
        expect(normalizeCatalogView('table')).toBe('grid');
        expect(normalizeCatalogView(null)).toBe('grid');
    });

    it('запоминает выбор, а без хранилища не падает', () => {
        expect(readCatalogView()).toBe('grid');
        const data = new Map();
        globalThis.localStorage = { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)) };
        saveCatalogView('list');
        expect(data.get(CATALOG_VIEW_KEY)).toBe('list');
        expect(readCatalogView()).toBe('list');
        globalThis.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
        expect(readCatalogView()).toBe('grid');
        expect(() => saveCatalogView('list')).not.toThrow();
    });

    it('стили таблицы — в ленивом файле, только для ПК', () => {
        expect(read('js/catalog/catalog-view.js')).toContain("import('../../css/lazy-catalog-view.css')");
        const css = read('css/lazy-catalog-view.css');
        expect(css).toContain('.items-grid.is-list-view .item-card');
        expect(css).toMatch(/@media not all and \(hover: hover\) and \(pointer: fine\) and \(min-width: 901px\)/);
        expect(read('app.js')).toContain('initCatalogView()');
    });

    it('тексты переведены на все языки', () => {
        for (const lang of ['ua', 'ru', 'en']) {
            for (const file of [`locales/${lang}.json`, `public/locales/${lang}.json`]) {
                const t = JSON.parse(read(file)).translation;
                for (const key of ['view', 'view_grid', 'view_list']) expect(t.sort[key], `${file} sort.${key}`).toBeTruthy();
                for (const key of ['col_name', 'col_size', 'col_condition', 'col_price']) expect(t.grid[key], `${file} grid.${key}`).toBeTruthy();
            }
        }
    });
});

describe('таблица: управление с клавиатуры', () => {
    it('в виде «плитка» стрелки и Enter не перехватываются', () => {
        for (const key of ['ArrowDown', 'ArrowUp', 'Enter', 'a']) {
            let prevented = false;
            handleListKeydown({ key, preventDefault: () => { prevented = true; } });
            expect(prevented).toBe(false);
        }
    });

    it('не мешает вводу текста, окнам и сочетаниям клавиш; Enter — только после выбора строки', () => {
        const src = read('js/catalog/catalog-view.js');
        expect(src).toMatch(/INPUT\|TEXTAREA\|SELECT/);
        expect(src).toContain('.modal-overlay.is-open');
        expect(src).toMatch(/e\.altKey \|\| e\.ctrlKey \|\| e\.metaKey/);
        expect(src).toContain("if (idx === -1) return;");
        expect(src).toContain("document.addEventListener('keydown', handleListKeydown)");
        expect(read('css/lazy-catalog-view.css')).toContain('.is-kbd-active');
        // после закрытия окна товара стрелки продолжают с того же товара, а не с начала
        expect(src).toContain('restoreKbdRowAfterModal');
        expect(src).toContain("getElementById('productModal')");
        expect(src).toMatch(/kbdItemId = row\.getAttribute\('data-id'\)/);
    });
});
