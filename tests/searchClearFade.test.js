// @ts-nocheck
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8').replace(/\r\n/g, '\n');
const live = read('js/catalog/live-search.js');
const sidebar = read('js/catalog/catalog-sidebar-ui.js');

describe('Сброс поиска крестиком: меню плавно тает, каталог обновляется после', () => {
    it('закрытие — Web Animations (перекрывает fill-forwards анимацию появления), 180 мс', () => {
        expect(live).toMatch(/export const SEARCH_DROPDOWN_CLOSE_MS = 180;/);
        expect(live).toMatch(/dropdown\.animate\(\s*\[\{ opacity: 1, transform: 'translateY\(0\)' \}, \{ opacity: 0, transform: 'translateY\(-6px\)' \}\]/);
        expect(live).toMatch(/fill: 'forwards'/);
    });
    it('повторное закрытие не перезапускает идущее (light-dismiss по pointerdown + клик по крестику)', () => {
        expect(live).toMatch(/if \(_closePromise && !immediate\) \{\s*\/\/[^\n]*\n\s*hidden = _closePromise;/);
    });
    it('скрытие без CSS-переходов — без «призрака» после затухания; повторное открытие отменяет закрытие', () => {
        const hide = live.slice(live.indexOf('function hideDropdownNow'), live.indexOf('function cancelDropdownClose'));
        expect(hide).toMatch(/dropdown\.style\.transition = 'none';[\s\S]*dropdown\.style\.display = 'none';[\s\S]*dropdown\.style\.transition = '';/);
        const open = live.slice(live.indexOf('function openSearchDropdown'), live.indexOf('function showSearchHistory'));
        expect(open).toMatch(/cancelDropdownClose\(dropdown\);\s*showPopoverSafe\(dropdown\);/);
    });
    it('closeSearch возвращает промис скрытия; reduced-motion и immediate — мгновенно', () => {
        expect(live).toMatch(/@returns \{Promise<void>\} резолвится, когда меню полностью скрыто/);
        expect(live).toMatch(/immediate \|\| reduceMotion \|\| !isDropdownOpen/);
        expect(live).toMatch(/return hidden;\n\}/);
    });
    it('clearSearchInput ждёт скрытия меню и только потом запускает ViewTransition каталога', () => {
        expect(sidebar).toMatch(/dropdownHidden = invokeAction\('closeSearch'\);/);
        expect(sidebar).toMatch(/return Promise\.resolve\(dropdownHidden\)\s*\.catch\(\(\) => \{\}\)\s*\.then\(\(\) => runCatalogViewTransition\(\(\) => invokeAction\('applyFilters', true, false\)\)\);/);
    });
    it('во время затухания меню не перехватывает нажатия', () => {
        expect(read('css/01-base-and-catalog.css')).toMatch(/\.live-search-dropdown\.is-closing \{ pointer-events: none !important; \}/);
    });
});
