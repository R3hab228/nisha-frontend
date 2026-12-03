// @ts-nocheck
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

describe('Нажим карточки каталога (Win95)', () => {
    const grid = read('js/catalog/catalog-grid.js');
    const css = read('css/01-base-and-catalog.css');
    const mobile = read('css/06-mobile.css');
    const winter = read('public/themes/winter.css');

    it('JS: задержка для тача, допуск сдвига, минимальная видимость', () => {
        expect(grid).toMatch(/PRESS_DELAY_TOUCH_MS = 60;/);
        expect(grid).toMatch(/PRESS_MOVE_TOLERANCE_PX = 8;/);
        expect(grid).toMatch(/PRESS_MIN_VISIBLE_MS = 110;/);
    });

    it('JS: кнопки, звёздочка, корзина, слайдер и ссылки не вдавливают карточку', () => {
        const m = grid.match(/PRESS_EXCLUDE = '([^']+)'/);
        expect(m).toBeTruthy();
        for (const sel of ['.fav-star', '.grid-cart-btn', '.grid-slider-btn', '.card-dots-container', '[data-action]', 'button', 'a', 'input']) {
            expect(m[1].split(',').map((s) => s.trim())).toContain(sel);
        }
        expect(grid).toMatch(/skeleton-card/);
        expect(grid).toMatch(/pointercancel/);
    });

    it('CSS: scale (не transform — на мобилке transform форсится в none), reduced-motion', () => {
        expect(css).toMatch(/\.items-grid \.item-card\.is-pressed \{ scale: 0\.985; border-color: var\(--accent-green\); box-shadow: none; \}/);
        expect(css).toMatch(/prefers-reduced-motion[\s\S]{0,120}\.items-grid \.item-card\.is-pressed \{ scale: none; \}/);
        expect(mobile).toMatch(/\.items-grid \.item-card \{ transition: scale 0\.12s/);
    });

    it('Зима: изумрудная рамка (лавандовая не видна на непросмотренных)', () => {
        expect(winter).toMatch(/html\[data-theme="winter"\] \.items-grid \.item-card\.is-pressed \{ border-color: #2fd59a; \}/);
    });
});

describe('Пустой каталог / избранное — окно Win95', () => {
    const filters = read('js/catalog/catalog-filters.js');
    const css = read('css/01-base-and-catalog.css');
    const winter = read('public/themes/winter.css');

    it('разметка: декоративная полоса заголовка с подписями .EXE', () => {
        expect(filters).toMatch(/class="catalog-empty-bar" aria-hidden="true"/);
        expect(filters).toMatch(/emptyBar\('ITEM_NOT_FOUND\.EXE'\)/);
        expect(filters).toMatch(/emptyBar\('FAVORITES\.EXE'\)/);
        // кнопки заголовка — объёмные квадраты Win95 с пиксельными глифами, а не текст «_ □ ×» (разная высота символов)
        expect(filters).toMatch(/catalog-empty-ctl is-min"><\/span><span class="catalog-empty-ctl is-max"><\/span><span class="catalog-empty-ctl is-close"><\/span>/);
        expect(filters).not.toMatch(/_ □ ×/);
        expect(css).toMatch(/\.catalog-empty-ctl \{[^}]*width: 16px;[^}]*height: 14px;[^}]*border-color: #ffffff #404040 #404040 #ffffff/);
        expect(css).toMatch(/\.catalog-empty-ctls \{[^}]*pointer-events: none/);
        expect(winter).toMatch(/html\[data-theme="winter"\] \.catalog-empty-ctl \{[^}]*#f5ecdc/);
        expect(filters).toMatch(/catalog-empty-reset-btn btn-target" data-action="reset-to-main"/);
    });

    it('классика: тёмное окно с объёмной рамкой, синяя полоса, серебристая кнопка Win95', () => {
        expect(css).toMatch(/\.catalog-empty-state \{[^}]*border-color: #6b6b6b #1f1f1f #1f1f1f #6b6b6b/);
        expect(css).toMatch(/\.catalog-empty-bar \{[^}]*background: #002244/);
        expect(css).toMatch(/\.catalog-empty-reset-btn \{[^}]*border-color: #ffffff #555555 #555555 #ffffff/);
        expect(css).toMatch(/\.catalog-empty-reset-btn:active \{[^}]*border-color: #555555 #ffffff #ffffff #555555/);
    });

    it('зима: сливовая полоса и кремовая кнопка', () => {
        expect(winter).toMatch(/html\[data-theme="winter"\] \.catalog-empty-bar \{[^}]*#3a2347/);
        expect(winter).toMatch(/html\[data-theme="winter"\] \.catalog-empty-reset-btn \{[^}]*#f5ecdc/);
        expect(winter).toMatch(/html\[data-theme="winter"\] \.catalog-empty-reset-btn:active \{[^}]*#e6d6bc/);
    });
});
