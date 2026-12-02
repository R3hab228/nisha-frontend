// @ts-nocheck
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const EXCLUDE = `closest('.grid-cart-btn, [data-action="add-to-cart"], .card-slider-wrapper')`;

describe('ПК: подсказка с замерами не закрывает фото в ленте', () => {
    it('показ и перемещение плашки пропускаются над фото — так же, как над кнопкой «В корзину»', () => {
        const grid = read('js/catalog/catalog-grid.js');
        const meas = read('js/catalog/measurements.js');
        expect(grid.split(EXCLUDE).length - 1).toBe(2); // mouseover + mousemove ленты
        expect(meas.split(EXCLUDE).length - 1).toBe(2); // showItemMeasurementsTooltip + moveItemMeasurementsTooltip
        expect(grid).not.toMatch(/closest\('\.grid-cart-btn, \[data-action="add-to-cart"\]'\)/);
        expect(meas).not.toMatch(/closest\('\.grid-cart-btn, \[data-action="add-to-cart"\]'\)/);
    });

    it('при уходе курсора на фото уже открытая плашка прячется', () => {
        const meas = read('js/catalog/measurements.js');
        expect(meas).toMatch(/card-slider-wrapper'\)\) \{\s*invokeAction\('hideItemMeasurementsTooltip'\);\s*return;/);
    });
});

describe('ПК: CSS мгновенно прячет плашку замеров над фото', () => {
    it('правило :has для фото карточки в ленте', () => {
        const css = read('css/07-interactions-cursors-perf.css');
        expect(css).toMatch(/body:has\(#itemsGrid \.card-slider-wrapper:hover\) \.measurements-tooltip \{\s*display: none !important;/);
    });
});
