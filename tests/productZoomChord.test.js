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

describe('зум фото из ленты по ← + →', () => {
    it('собирает только фото (без видео) и начинает с первого, если карточки нет', async () => {
        const { buildFeedZoomItems } = await import('../js/catalog/feed-zoom.js');
        const item = { images: ['https://x.test/a.jpg', 'https://x.test/v.mp4', 'https://x.test/b.jpg'] };
        const { items, start } = buildFeedZoomItems(item, null);
        expect(items.length).toBe(2);
        expect(items.every((i) => !/\.mp4/.test(i.src))).toBe(true);
        expect(start).toBe(0);
        expect(buildFeedZoomItems({}, null).items).toEqual([]);
    });

    it('не мешает вводу и окнам, ловит отпускание в фазе захвата, Esc ведёт в ленту', () => {
        const src = read('js/catalog/feed-zoom.js');
        expect(src).toMatch(/INPUT\|TEXTAREA\|SELECT/);
        expect(src).toContain('.modal-overlay.is-open');
        expect(src).toContain("window.addEventListener('keyup', handleFeedZoomKeyup, true)");
        expect(src).toContain('openPhotoSwipeGallery(items, start)');
        expect(src).not.toContain('openProductModalById');
        expect(read('js/catalog/catalog-view.js')).toContain("import('./feed-zoom.js')");
    });

    it('размер фото в зуме подгоняется после загрузки (не растянуто)', () => {
        expect(read('js/product/product-gallery.js')).toContain("lightbox.on('loadComplete'");
    });
});

describe('F — избранное из ленты', () => {
    it('по физической клавише, без автоповтора и сочетаний, нажимает ту же звезду, что и мышь', async () => {
        const { handleFeedFavKeydown } = await import('../js/catalog/feed-zoom.js');
        for (const e of [{ code: 'KeyF', repeat: true }, { code: 'KeyF', ctrlKey: true }, { code: 'KeyG' }]) {
            let prevented = false;
            handleFeedFavKeydown({ ...e, preventDefault: () => { prevented = true; } });
            expect(prevented).toBe(false);
        }
        const src = read('js/catalog/feed-zoom.js');
        expect(src).toContain("e.code !== 'KeyF'");
        expect(src).toContain('.fav-star[data-action="toggle-fav"]');
        expect(src).toContain('star.click()');
    });
});
