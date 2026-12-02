import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (p) => readFileSync(resolve(process.cwd(), p), 'utf8');

describe('пустые состояния: «ничего не найдено» и «нет заказов» в обеих темах', () => {
    const winter = read('public/themes/winter.css');
    const catalogCss = read('css/01-base-and-catalog.css');
    const ordersCss = read('css/lazy-orders-modal.css');

    it('пиксельные иконки классики — безопасные маски 16×16', () => {
        for (const f of ['public/ui/empty-search.svg', 'public/ui/empty-orders.svg']) {
            expect(existsSync(resolve(process.cwd(), f)), f).toBe(true);
            const svg = read(f);
            expect(svg).toContain('viewBox="0 0 16 16"');
            expect(svg).toContain('shape-rendering="crispEdges"');
            expect(svg).not.toMatch(/<script|\son\w+=|href=/i);
        }
    });

    it('разметка использует классы вместо инлайн-стилей и эмодзи', () => {
        const fetch = read('js/orders/orders-fetch.js');
        expect(fetch).toContain('<div class="orders-empty-state">');
        expect(fetch).not.toContain('📦');
        expect(read('js/orders/orders-render.js')).toContain('<div class="orders-tab-empty">[ ${emptyMsg} ]</div>');
        const live = read('js/catalog/live-search.js');
        expect(live.match(/<div class="live-search-empty">\[ \$\{noMatchesText\} \]<\/div>/g)).toHaveLength(2);
    });

    it('классика: лупа в каталоге/поиске, посылка в заказах — ровные ×4 и ×2', () => {
        expect(catalogCss).toMatch(/\.catalog-empty-state:not\(\.is-favorites\)::before,\s*\.live-search-empty::before \{[^}]*width: 64px;[^}]*height: 64px;[^}]*empty-search\.svg/);
        expect(catalogCss).toMatch(/\.live-search-empty::before \{\s*width: 32px;\s*height: 32px;/);
        expect(ordersCss).toMatch(/\.orders-empty-state::before,\s*\.orders-tab-empty::before \{[^}]*empty-orders\.svg/);
    });

    it('зима: растерянный снеговик и снеговик с коробкой, маски классики сброшены, есть статичные версии', () => {
        expect(winter).toMatch(/\.orders-empty-state::before \{[^}]*-webkit-mask: none;\s*mask: none;[^}]*snowman-lost\.svg/);
        expect(winter).toMatch(/\.orders-empty-state::before \{\s*width: 104px;\s*height: 80px;[^}]*snowman-orders\.svg/);
        expect(winter).toMatch(/\.live-search-empty::before \{\s*width: 64px;\s*height: 72px;/);
        expect(winter).toContain(".low-power-mode .orders-empty-state::before { background-image: url('/themes/snowman-orders-still.svg'); }");
        expect(winter).toContain(".low-power-mode .live-search-empty::before { background-image: url('/themes/snowman-lost-still.svg'); }");
    });

    it('HOT в зимней теме проходит контраст AA (≥ 4.5:1) на светлой плашке', () => {
        const lum = (hex) => {
            const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
            return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
        };
        const bg = winter.match(/\.system-status-bar \{\s*background: (#[0-9a-f]{6});/i)[1];
        const hot = winter.match(/\.status-hot \{ color: (#[0-9a-f]{6}); \}/i)[1];
        const ratio = (Math.max(lum(bg), lum(hot)) + 0.05) / (Math.min(lum(bg), lum(hot)) + 0.05);
        expect(ratio).toBeGreaterThanOrEqual(4.5);
    });
});

describe('галерея в карточке: листание за пальцем', () => {
    const gallery = read('js/product/product-gallery.js');

    it('фото едет за пальцем, пружинка на краях, взмах, отмена при pinch и touchcancel', () => {
        expect(gallery).toMatch(/translate3d\(calc\(\$\{-baseIndex \* 100\}% \+ /);
        expect(gallery).toContain('EDGE_RESISTANCE');
        expect(gallery).toContain('FLICK_VELOCITY');
        expect(gallery).toContain("addEventListener('touchcancel', () => finish(true)");
    });

    it('по горизонтали гасит прокрутку и не даёт тапу в конце свайпа открыть зум', () => {
        expect(gallery).toMatch(/if \(axis !== 'x'\) return;\s*if \(e\.cancelable\) e\.preventDefault\(\);/);
        expect(gallery).toContain('window._isSliderSwiping = true;');
        expect(gallery).toContain('if (window._isSliderSwiping) return;');
    });
});
