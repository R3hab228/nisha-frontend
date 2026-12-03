// @ts-nocheck
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8').replace(/\r\n/g, '\n');
const css = read('css/01-base-and-catalog.css');

describe('Карточка: строка «бренд / состояние» и подпись сортировки', () => {
    it('оценка состояния всегда в одну строку, бренд — до 2 строк с многоточием', () => {
        expect(css).toMatch(/\.item-footer \{[^}]*align-items: flex-start; gap: 10px;/);
        expect(css).toMatch(/\.item-footer-brand \{[^}]*min-width: 0;[^}]*-webkit-line-clamp: 2;[^}]*overflow: hidden;/);
        expect(css).toMatch(/\.item-footer-cond \{ flex: 0 0 auto; white-space: nowrap;/);
    });
    it('классы есть и при первой отрисовке, и при обновлении карточки; полный бренд в title', () => {
        const markup = read('js/catalog/catalog-card-markup.js');
        expect(markup).toContain('<span class="item-footer-brand" title="${escCardAttr(item.brand || \'\')}">');
        expect(markup).toContain('<span class="item-footer-cond">');
        const grid = read('js/catalog/catalog-grid.js');
        expect(grid).toContain('<span class="item-footer-brand">${safeBrand}</span><span class="item-footer-cond">${safeCond}</span>');
        expect(grid).toMatch(/brandEl\.title = String\(item\.brand \|\| ''\)/);
    });
    it('между «Сортировка:» и «Новые» отступ задан стилями (минификатор выкидывает перенос строки)', () => {
        expect(css).toMatch(/\.sorting \[data-i18n="sort\.sorting"\] \{ margin-right: 6px; \}/);
        expect(read('index.html')).toMatch(/<span data-i18n=sort\.sorting>Сортировка:<\/span>\n<a href="#" id=sort-new/);
    });
});
