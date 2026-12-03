// @ts-nocheck
// Окно товара на ПК: ← и → вместе открывают зум фото, Esc закрывает только зум.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const read = (f) => fs.readFileSync(path.resolve(__dirname, '..', f), 'utf8');

describe('зум фото по ← + →', () => {
    const src = read('js/ui/system-features.js');

    it('сочетание открывает зум и возвращает фото, перелистнутое первой стрелкой', () => {
        expect(src).toContain("invokeAction('openProductPhotoZoom')");
        expect(src).toContain("invokeAction('setSlide', _slideBeforeArrow, false)");
        expect(src).toContain('_heldArrows.has(otherArrow)');
        expect(read('js/product/product-gallery.js')).toMatch(/registerActions\(\{\s*getActiveSlideIndex,/);
    });

    it('отпускание ловится надёжно, иначе одиночная стрелка открыла бы зум', () => {
        expect(src).toMatch(/window\.addEventListener\('keyup', [\s\S]*?\}, true\);/);
        expect(src).toContain("window.addEventListener('blur', resetArrowChord)");
        expect(src).toContain("document.addEventListener('visibilitychange', resetArrowChord)");
    });

    it('автоповтор зажатых стрелок не листает только что открытый зум', () => {
        expect(src).toContain('e.stopImmediatePropagation();');
    });

    it('Esc при открытом зуме не закрывает окно товара', () => {
        const win = read('js/ui/windows.js');
        const esc = win.indexOf("if (e.key === 'Escape') {");
        const guard = win.indexOf("if (document.querySelector('.pswp--open')) return;", esc);
        const closeModalCall = win.indexOf('closeModal(topModal.id)', esc);
        expect(guard).toBeGreaterThan(esc);
        expect(guard).toBeLessThan(closeModalCall);
    });
});
