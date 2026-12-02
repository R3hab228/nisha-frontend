import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (p) => readFileSync(resolve(process.cwd(), p), 'utf8');

describe('щелчок (start) — как при открытии карточки', () => {
    it('карточка товара открывается со звуком start', () => {
        expect(read('js/ui/windows.js')).toContain("invokeAction('playSound', 'start', { kind: 'ui' });");
    });

    it('выбор категории/размера в предложке играет menu, как фильтры каталога (кроме плейсхолдера)', () => {
        const src = read('js/drop/drop-custom-select.js');
        expect(src).toContain("import { invokeAction } from '../core/action-registry.js';");
        expect(src).toMatch(/const changed = selectEl\.value !== opt\.value;[\s\S]{0,120}if \(opt\.value\) invokeAction\('playSound', 'menu', \{ kind: 'ui' \}\);/);
        expect(src).not.toContain("invokeAction('playSound', 'start'");
    });

    it('клик по бейджу в карточке товара играет start перед окном-подсказкой', () => {
        const src = read('js/core/helpers-delegation.js');
        expect(src).toMatch(/case 'show-badge-info': \{[\s\S]*?invokeAction\('playSound', 'start', \{ kind: 'ui' \}\);\s*invokeCompatAction\('show-badge-info', 'showBadgeInfo', badge\);/);
    });

    it('окно-подсказка бейджа само не играет звук (нет двойного щелчка)', () => {
        const src = read('js/core/helpers-terminal-modals.js');
        expect(src).not.toMatch(/playSound/);
    });
});
