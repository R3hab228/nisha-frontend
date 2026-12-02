// @ts-nocheck
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const themes = (f) => path.join(ROOT, 'public', 'themes', f);
const read = (p) => fs.readFileSync(p, 'utf8');

/** Минимальный DOM для модуля эффектов */
function makeEnv({ fine = true, reduce = false } = {}) {
    const classes = new Set();
    const listeners = {};
    const created = [];
    const mkEl = (tag) => {
        const el = {
            tagName: tag, className: '', children: [], attrs: {}, removed: false,
            setAttribute(k, v) { this.attrs[k] = v; },
            appendChild(c) { this.children.push(c); return c; },
            remove() { this.removed = true; },
            animate: vi.fn(() => ({ cancel: vi.fn() }))
        };
        created.push(el);
        return el;
    };
    const body = mkEl('body');
    globalThis.document = {
        documentElement: { classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c), toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) } },
        body,
        createElement: mkEl
    };
    globalThis.window = {
        matchMedia: (q) => ({ matches: q.includes('pointer: fine') ? fine : (q.includes('reduced-motion') ? reduce : false) }),
        addEventListener: (t, fn) => { (listeners[t] = listeners[t] || []).push(fn); },
        removeEventListener: (t, fn) => { listeners[t] = (listeners[t] || []).filter((f) => f !== fn); }
    };
    return { classes, listeners, body, created };
}

describe('зимние эффекты (winter-fx)', () => {
    let mod;
    beforeEach(async () => {
        vi.resetModules();
        vi.useFakeTimers();
    });
    afterEach(() => {
        if (mod) mod.syncWinterFx('classic');
        vi.useRealTimers();
        delete globalThis.document;
        delete globalThis.window;
    });

    it('ночь — с 18:00 до 06:00', async () => {
        mod = await import('../js/core/winter-fx.js');
        const at = (h) => new Date(2026, 11, 2, h, 30);
        expect(mod.isWinterNight(at(17))).toBe(false);
        expect(mod.isWinterNight(at(18))).toBe(true);
        expect(mod.isWinterNight(at(23))).toBe(true);
        expect(mod.isWinterNight(at(5))).toBe(true);
        expect(mod.isWinterNight(at(6))).toBe(false);
        expect(mod.isWinterNight(at(12))).toBe(false);
    });

    it('в зиме на ПК включает след курсора и ночной класс, на классике всё снимает', async () => {
        const env = makeEnv();
        vi.setSystemTime(new Date(2026, 11, 2, 21, 0));
        mod = await import('../js/core/winter-fx.js');
        mod.syncWinterFx('winter');
        expect(env.classes.has('winter-night')).toBe(true);
        expect(mod.getWinterFxState()).toEqual({ trailActive: true, nightTimerActive: true });
        const layer = env.body.children.find((c) => c.className === 'nisha-snow-trail');
        expect(layer).toBeTruthy();
        expect(layer.attrs['aria-hidden']).toBe('true');
        expect(layer.children).toHaveLength(14);
        expect(env.listeners.pointermove).toHaveLength(1);

        // Быстрое движение мышью рождает снежинку, медленное — нет
        const move = env.listeners.pointermove[0];
        vi.spyOn(globalThis.performance, 'now').mockReturnValue(1000);
        move({ pointerType: 'mouse', clientX: 10, clientY: 10 });
        vi.spyOn(globalThis.performance, 'now').mockReturnValue(1100);
        move({ pointerType: 'mouse', clientX: 60, clientY: 10 });
        const animated = layer.children.filter((c) => c.animate.mock.calls.length > 0);
        expect(animated.length).toBe(1);
        vi.spyOn(globalThis.performance, 'now').mockReturnValue(1200);
        move({ pointerType: 'mouse', clientX: 62, clientY: 11 });
        expect(layer.children.filter((c) => c.animate.mock.calls.length > 0).length).toBe(1);
        // Касание пальцем — без следа
        vi.spyOn(globalThis.performance, 'now').mockReturnValue(1400);
        move({ pointerType: 'touch', clientX: 300, clientY: 300 });
        expect(layer.children.filter((c) => c.animate.mock.calls.length > 0).length).toBe(1);

        mod.syncWinterFx('classic');
        expect(env.classes.has('winter-night')).toBe(false);
        expect(layer.removed).toBe(true);
        expect(env.listeners.pointermove).toHaveLength(0);
        expect(mod.getWinterFxState()).toEqual({ trailActive: false, nightTimerActive: false });
    });

    it('днём ночного класса нет; на сенсорных экранах и при уменьшении движения следа нет', async () => {
        const env = makeEnv({ fine: false });
        vi.setSystemTime(new Date(2026, 11, 2, 12, 0));
        mod = await import('../js/core/winter-fx.js');
        mod.syncWinterFx('winter');
        expect(env.classes.has('winter-night')).toBe(false);
        expect(mod.getWinterFxState().trailActive).toBe(false);
        mod.syncWinterFx('classic');

        vi.resetModules();
        makeEnv({ fine: true, reduce: true });
        mod = await import('../js/core/winter-fx.js');
        mod.syncWinterFx('winter');
        expect(mod.getWinterFxState().trailActive).toBe(false);
    });

    it('в режиме экономии энергии след не стартует', async () => {
        const env = makeEnv();
        env.classes.add('low-power-mode');
        mod = await import('../js/core/winter-fx.js');
        mod.syncWinterFx('winter');
        expect(mod.getWinterFxState().trailActive).toBe(false);
    });
});

describe('зимние пиксельные ассеты и стили', () => {
    const winterCss = read(themes('winter.css'));
    const pairs = ['snowman-happy', 'snowman-lost', 'snowflake-loader', 'night-stars', 'snowman-phone', 'snow-salute', 'np-sleigh', 'garland', 'snowman-cart', 'snowman-fav', 'snowman-orders'];

    it('у каждой анимации есть статичная версия; SVG безопасны и лёгкие', () => {
        for (const name of pairs) {
            const anim = read(themes(`${name}.svg`));
            const still = read(themes(`${name}-still.svg`));
            expect(anim, name).toMatch(/@keyframes/);
            expect(anim, name).toContain('prefers-reduced-motion:reduce');
            expect(still, name).not.toMatch(/animation|@keyframes/);
            for (const svg of [anim, still]) {
                expect(svg).not.toMatch(/<script|\son\w+=|href=/i);
                expect(Buffer.byteLength(svg)).toBeLessThan(8 * 1024);
                expect(svg).toContain('shape-rendering="crispEdges"');
            }
            // Растерянный снеговик живёт на отдельной странице 404 (проверяется ниже)
            if (name !== 'snowman-lost') {
                expect(winterCss, name).toContain(`/themes/${name}.svg`);
                expect(winterCss, name).toContain(`/themes/${name}-still.svg`);
            }
        }
    });

    it('снежный след и звёзды не перехватывают клики; звёзды позади снега шапки', () => {
        expect(winterCss).toMatch(/\.nisha-snow-trail\s*\{[^}]*pointer-events:\s*none/);
        const stars = winterCss.match(/\.winter-night \.header-top::after\s*\{([^}]*)\}/);
        expect(stars).toBeTruthy();
        expect(stars[1]).toMatch(/pointer-events:\s*none/);
        expect(stars[1]).toMatch(/z-index:\s*-2/);
    });

    it('ранний скрипт ставит ночной класс до отрисовки; тема подключает эффекты', () => {
        const early = read(path.join(ROOT, 'public', 'early-init.js'));
        expect(early).toMatch(/classList\.add\('winter-night'\)/);
        const theme = read(path.join(ROOT, 'js', 'core', 'theme.js'));
        expect(theme).toContain("import { syncWinterFx } from './winter-fx.js'");
    });

    it('404: снеговик только для зимней темы, текст через textContent', () => {
        const init = read(path.join(ROOT, 'public', '404-init.js'));
        expect(init).toMatch(/localStorage\.getItem\('nisha_theme'\) === 'winter'/);
        expect(init).toContain('/themes/snowman-lost.svg');
        expect(init).toContain('/themes/snowman-lost-still.svg');
        expect(init).not.toMatch(/innerHTML/);
        // Сообщение об ошибке — на выбранном языке (UA / RU / EN), для любой темы
        expect(init).toContain("getElementById('lost-msg')");
        for (const s of ['ВТРАЧЕНО З', 'ПОТЕРЯНО СОЕДИНЕНИЕ', 'CONNECTION TO THE SITE WAS LOST']) expect(init).toContain(s);
        expect(fs.existsSync(themes('window-buttons.svg'))).toBe(true);
        const html = read(path.join(ROOT, '404.html'));
        expect(html).toContain('.lost-snowman');
        // Тема применяется до отрисовки отдельным синхронным скриптом (inline-скрипты запрещены CSP)
        expect(html).toMatch(/<head>[\s\S]*<script src="\/404-theme\.js"><\/script>[\s\S]*<style>/);
        const early = read(path.join(ROOT, 'public', '404-theme.js'));
        expect(early).toMatch(/localStorage\.getItem\('nisha_theme'\) === 'winter'/);
        // Все зимние правила страницы ограничены html[data-theme="winter"]; снег не мешает кликам
        expect(html).toMatch(/html\[data-theme="winter"\] body::after\s*\{[^}]*pointer-events:\s*none/);
        expect(html).toMatch(/html\[data-theme="winter"\] \.reboot-btn\s*\{[^}]*#f5ecdc/);
    });

    it('окна-броадкасты, подтверждения, ввод, PWA, пароль и тур — окно Win95 со снегом на заголовке', () => {
        // Кнопка «закрыть»: своя SVG 11×9 в целом масштабе ×2, крестик симметричен относительно центра (5,4)
        const close = read(themes('win-close.svg'));
        const glyphD = (close.match(/fill="#e4ecf3" d="([^"]+)"/) || [])[1] || '';
        const glyph = [...glyphD.matchAll(/M(\d+) (\d+)h1/g)].map((m) => [+m[1], +m[2]]);
        expect(glyph).toHaveLength(9);
        for (const [x, y] of glyph) expect(glyph.some(([a, b]) => a === 10 - x && b === 8 - y)).toBe(true);
        expect(winterCss).not.toContain('window-buttons.svg');
        expect((winterCss.match(/win-close\.svg'\) no-repeat 0 0 \/ 22px 18px/g) || []).length).toBe(2);
        for (const f of ['window-snow.svg', 'toast-flake.svg', 'win-close.svg']) {
            const svg = read(themes(f));
            expect(svg, f).not.toMatch(/<script|\son\w+=|href=|animation/i);
            expect(svg, f).toContain('shape-rendering="crispEdges"');
            expect(Buffer.byteLength(svg)).toBeLessThan(4 * 1024);
        }
        // Снег на «крыше» заголовка не опускается до текста (заголовок начинается с 10 px)
        expect(read(themes('window-snow.svg'))).toMatch(/viewBox="0 0 96 8"/);
        const bar = winterCss.match(/\.terminal-modal-overlay \.success-terminal-box > \.success-title,[^{]*\{([^}]*)\}/);
        expect(bar).toBeTruthy();
        expect(bar[1]).toContain('window-snow.svg');
        expect(bar[1]).toMatch(/padding: 10px/);
        expect(winterCss).toMatch(/header\.driver-popover-title \{[^}]*window-snow\.svg/);
        // Кнопки: «отмена / позже / нет» — сливочные, опасное «да» — ягодное
        expect(winterCss).toMatch(/:is\(\.confirm-no, \.prompt-cancel, \.pwa-bc-later, \.recovery-cancel\) \{[^}]*#f5ecdc/);
        expect(winterCss).toMatch(/\.confirm-yes \{[^}]*#c2185b/);
        // Снеговик с салютом — только в окне «торг принят» (у ввода и пароля тот же класс оверлея)
        const salute = winterCss.match(/[^\n]*:not\(:has\(\.bargain-broadcast-img\)\) > \.success-divider/g) || [];
        expect(salute.length).toBeGreaterThan(0);
        for (const line of salute) expect(line).toContain(':has(.close-bargain-x-btn)');
    });

    it('тосты: пиксельная снежинка цвета типа вместо [OK] / [!] / [i]; тематические тосты не тронуты', () => {
        expect(winterCss).toMatch(/\.toast\.warning::before \{[^}]*mask: url\('\/themes\/toast-flake\.svg'\)/);
        expect(winterCss).toMatch(/\.toast\.error::before \{ background-color: #c2185b; \}/);
        expect(winterCss).toMatch(/\.toast\.info::before,\s*html\[data-theme="winter"\] \.toast\.warning::before \{ background-color: #a99cf5; \}/);
        expect(winterCss).not.toMatch(/toast-new-item::before\s*\{[^}]*mask/);
    });

    it('чекбоксы: вместо зелёного квадратика — пиксельная снежинка цвета темы, по центру скобок', () => {
        const checked = winterCss.match(/\.win95-cb:checked \{ background-image: url\("([^"]+)"\)/);
        expect(checked).toBeTruthy();
        const svg = decodeURIComponent(checked[1].replace('data:image/svg+xml,', ''));
        expect(svg).toContain("shape-rendering='crispEdges'");
        expect(svg).toContain("fill='#2fd59a'");
        expect(svg).not.toContain('#00ff00');
        expect(svg).toContain('M10 8h1v1h-1z'); // центр снежинки — середина зазора между скобками
        expect(winterCss).toMatch(/input#onlySaleCb:checked \{ background-image: url\("[^"]*%23ff4d6d/);
    });

    it('заказы: сани и снежинки в трекинге НП, значки статусов, снежинка в списках, снежинка избранного', () => {
        for (const f of ['mini-flake.svg', 'status-wait.svg', 'status-gift.svg', 'status-ship.svg', 'status-cancel.svg', 'fav-snowflake.svg']) {
            const svg = read(themes(f));
            expect(svg, f).not.toMatch(/<script|\son\w+=|href=|animation/i);
            expect(Buffer.byteLength(svg), f).toBeLessThan(2 * 1024);
            expect(winterCss, f).toContain(`/themes/${f}`);
        }
        // Трекинг: грузовик скрыт, сани едут только в движении, точки — снежинки без свечения
        expect(winterCss).toMatch(/\.np-track-truck \.np-truck-svg \{ display: none; \}/);
        expect(winterCss).toMatch(/\[data-moving="true"\] \.np-track-truck::before \{ background-image: url\('\/themes\/np-sleigh\.svg'\)/);
        expect(winterCss).toMatch(/\.np-track-dot \{[^}]*toast-flake\.svg[^}]*\}/);
        // Подписи этапов стоят ровно под точками 33.3% / 66.6%: 6 колонок в границах рельса, средние — по две колонки
        const orders = read(path.join(ROOT, 'css', 'lazy-orders-modal.css'));
        expect(orders).toMatch(/\.np-track-steps \{[^}]*repeat\(6, minmax\(0, 1fr\)\)[^}]*padding: 0 var\(--np-rail-inset\)/);
        expect(orders).toMatch(/\.np-step-label\[data-step-index="1"\] \{ grid-column: 2 \/ span 2;/);
        expect(orders).toMatch(/\.np-step-label\[data-step-index="2"\] \{ grid-column: 4 \/ span 2;/);
        expect(orders).toMatch(/\.np-track-stage \{[^}]*padding: 28px var\(--np-rail-inset\) 4px/);
        // Статусы: у каждого типа свой значок
        for (const icon of ['status-gift', 'status-ship', 'status-cancel']) expect(winterCss).toMatch(new RegExp(`\\.order-status::before \\{[^}]*${icon}\\.svg`));
        // Списки: «✓» заменён снежинкой, наведение без полупрозрачной подложки
        expect(winterCss).toMatch(/\.payment-dropdown-option\.is-selected::after \{[^}]*content: ''[^}]*mini-flake\.svg/);
        // Избранное: глиф «★» скрыт, снежинка заливается от центра тем же малиновым цветом
        expect(winterCss).toMatch(/\.fav-star-modal \{[^}]*font-size: 0 !important/);
        expect(winterCss).toMatch(/\.fav-star-modal::before \{[^}]*radial-gradient\(circle, #ff4d6d[^}]*fav-snowflake\.svg/);
        expect(winterCss).toMatch(/\.fav-star-modal\.active::before \{ background-size: 150% 150%, auto; \}/);
        // наведение мышью не заливает снежинку (увеличение — как у звёздочки); HOT — цвета «Мої замовлення»
        expect(winterCss).not.toMatch(/\.fav-star(-modal)?:hover::before/);
        expect(winterCss).toContain('.system-status-bar .status-hot { color: #2b5dd1; }');
        expect(winterCss).not.toMatch(/\.fav-star(-modal)?:hover \{[^}]*transform/);
        expect(read(path.join(ROOT, 'css', '01-base-and-catalog.css'))).toMatch(/\.fav-star:hover \{[^}]*transform: scale\(1\.2\)/);
    });

    it('админ-броадкаст: санитайзер сохраняет data-count — фото встают сеткой, а не столбиком', () => {
        const src = read(path.join(ROOT, 'js', 'core', 'helpers-terminal-modals.js'));
        expect(src).toMatch(/ALLOW_DATA_ATTR: false/);
        expect(src).toMatch(/ADD_ATTR: \[[^\]]*'data-count'/);
    });

    it('значок классической темы — симметричный пиксельный монитор на сетке 9×9, одинаковый в разметке и JS', () => {
        const theme = read(path.join(ROOT, 'js', 'core', 'theme.js'));
        const html = read(path.join(ROOT, 'index.html'));
        const monitor = 'M0 0h9v1H0zM0 1h1v5H0zM8 1h1v5H8zM0 6h9v1H0z';
        expect(theme).toContain(monitor);
        expect(html.split(monitor).length - 1).toBe(2);
        const css = read(path.join(ROOT, 'css', '08-profile-and-pwa.css'));
        expect(css).toMatch(/\.profile-theme-state::before\s*\{[^}]*margin-right/);
        expect(css).toMatch(/\.profile-theme-state::after\s*\{[^}]*margin-left/);
    });
    it('гирлянда, подарок в корзину, полосы прокрутки, живой поиск и кнопки окна 404', () => {
        const block = (sel) => {
            const i = winterCss.indexOf(sel + ' {');
            expect(i, sel).toBeGreaterThan(-1);
            return winterCss.slice(i, winterCss.indexOf('}', i));
        };
        // гирлянда: поверх шапки, не перехватывает клики, ночью ярче, в экономии — статичная
        const garland = block('html[data-theme="winter"] header:not(.driver-popover-title)::after');
        expect(garland).toMatch(/pointer-events: none/);
        expect(garland).toContain("url('/themes/garland.svg') repeat-x 0 0 / 96px 16px");
        expect(winterCss).toContain('.winter-night header:not(.driver-popover-title)::after { opacity: 1; }');
        expect(winterCss).toContain(".low-power-mode header:not(.driver-popover-title)::after { background-image: url('/themes/garland-still.svg'); }");
        // подарок: лента крестом и пиксельный бант; в зиме летит без вращения
        expect(block('html[data-theme="winter"] .flying-item::after')).toContain("url('/themes/gift-bow.svg') no-repeat 0 0 / 28px 14px");
        const bow = read(themes('gift-bow.svg'));
        expect(bow).toContain('viewBox="0 0 14 7" width="28" height="14"');
        expect(bow).not.toMatch(/<script|\son\w+=|href=/i);
        const ops = read(path.join(ROOT, 'js', 'cart', 'cart-operations.js'));
        expect(ops).toContain("isWinter ? 'scale(0.2)' : 'scale(0.1) rotate(360deg)'");
        // полосы прокрутки: кремовый ползунок Win95 только на ПК; Firefox — через @supports, чтобы Chrome не потерял стиль
        expect(winterCss).toContain('@media (min-width: 901px) and (pointer: fine)');
        expect(winterCss).toMatch(/::-webkit-scrollbar-thumb \{\s*background: #f5ecdc;[^}]*border-color: #fffaf0 #8b7d66 #8b7d66 #fffaf0/);
        expect(winterCss).toMatch(/@supports \(-moz-appearance: none\) \{\s*html\[data-theme="winter"\] \{ scrollbar-color: #f5ecdc #0b0b0d; \}/);
        // живой поиск: графитовая рамка (перебивает !important классики), без зелёных свечений
        expect(winterCss).toMatch(/#liveSearchDropdown:popover-open \{\s*background: #0b0b0d !important;[^}]*border: 2px solid #545a63 !important/);
        expect(winterCss).toMatch(/\.live-search-price span\[style\*="text-shadow"\] \{[^}]*text-shadow: none !important/);
        // 404: три кнопки 11×9 на целом масштабе ×2, значки по центру
        expect(read(themes('window-buttons.svg'))).toContain('viewBox="0 0 35 9" width="70" height="18"');
        const page404 = read(path.join(ROOT, '404.html'));
        expect(page404).toMatch(/width: 70px;\s*height: 18px;/);
        expect(page404).toContain("url('/themes/window-buttons.svg') no-repeat 0 0 / 70px 18px");
    });

    it('пустая корзина и пустое избранное — свои снеговики; скелетоны карточек — снежинка без зелёного', () => {
        const block = (sel) => {
            const i = winterCss.lastIndexOf(sel + ' {');
            expect(i, sel).toBeGreaterThan(-1);
            return winterCss.slice(i, winterCss.indexOf('}', i));
        };
        // корзина: снеговик с санками, ×2 ровно по пикселям; в экономии — статичный (не общий снеговик)
        expect(winterCss).toMatch(/\.cart-empty-state::before \{\s*width: 104px;\s*height: 80px;[^}]*snowman-cart\.svg/);
        expect(winterCss).toContain(".low-power-mode .cart-empty-state::before { background-image: url('/themes/snowman-cart-still.svg'); }");
        // окно корзины не захлопывается после удаления последней вещи — снеговик виден; кнопка оформления скрыта
        const cartUi = read(path.join(ROOT, 'js', 'cart', 'cart-ui.js'));
        const cartOps = read(path.join(ROOT, 'js', 'cart', 'cart-operations.js'));
        expect(cartUi).toMatch(/currentCart\.length === 0 && dropdown && dropdown\.classList\.contains\('active'\)[\s\S]*?p\.classList\.add\('is-empty'\)[\s\S]*?renderCartItems\(\);\s*return;/);
        expect(cartUi).toContain("if (getActiveCart().length === 0) panel.classList.remove('show', 'is-empty');");
        expect(cartUi).toContain("if (panel) panel.classList.add('show', 'dropdown-open');");
        expect(cartOps).toMatch(/liveCart\.length === 0 && openDropdown && openDropdown\.classList\.contains\('active'\)\) \{[\s\S]*?renderCartItems\(\);/);
        const cartCss = read(path.join(ROOT, 'css', '05-cart-footer-reviews-ui.css'));
        expect(cartCss).toContain('.cart-panel.is-empty .cart-checkout-btn { visibility: hidden; pointer-events: none; }');
        // [X] корзины виден и на ПК (тот же размер, что у остальных окон); после клика окно не всплывает от наведения
        expect(cartCss).not.toMatch(/\.cart-close-mobile \{ display: none !important; \}/);
        expect(cartCss).toMatch(/\.cart-panel\.show #cartDropdown\.hover-suppressed:not\(\.active\) \{[^}]*visibility: hidden !important/);
        expect(cartUi).toMatch(/dropdown\.classList\.add\('hover-suppressed'\)[\s\S]*?document\.addEventListener\('mousemove', onMove/);
        expect(read(path.join(ROOT, 'index.html'))).toMatch(/<button class="close-btn cart-close-mobile" data-action="close-cart-dropdown"/);
        // избранное: отдельное состояние в разметке и свой снеговик
        expect(winterCss).toMatch(/\.catalog-empty-state\.is-favorites::before \{\s*width: 92px;\s*height: 80px;[^}]*snowman-fav\.svg/);
        expect(winterCss).toContain(".low-power-mode .catalog-empty-state.is-favorites::before { background-image: url('/themes/snowman-fav-still.svg'); }");
        const filters = read(path.join(ROOT, 'js', 'catalog', 'catalog-filters.js'));
        expect(filters).toMatch(/isEmptyFavorites = Boolean\(window\.showingOnlyFavs\) && favList\.length === 0/);
        expect(filters).toContain('class="catalog-empty-state is-favorites"');
        expect(filters).toMatch(/is-favorites[\s\S]*?data-action="reset-to-main"/);
        for (const lang of ['ua', 'ru', 'en']) {
            const s = JSON.parse(read(path.join(ROOT, 'locales', `${lang}.json`))).translation.search;
            for (const k of ['fav_empty_title', 'fav_empty_hint', 'fav_empty_back']) expect(s[k], `${lang}.${k}`).toBeTruthy();
        }
        // скелетоны: снежинка ×3 по центру фото, без зелёной полосы; в экономии — статичная
        expect(winterCss).toContain("url('/themes/snowflake-loader.svg') no-repeat 50% 50% / 33px 33px");
        expect(block('html[data-theme="winter"] .skeleton-card::after')).not.toMatch(/0, 255|#0f0|00ff/i);
        expect(winterCss).toContain(".low-power-mode .skeleton-image { background-image: url('/themes/snowflake-loader-still.svg'); }");
    });

    it('снежинка-загрузчик кружится медленно и только симметричными кадрами (без «вертушек»)', () => {
        const svg = read(themes('snowflake-loader.svg'));
        expect(svg).toContain('animation:2.4s step-end infinite');
        const frames = [...svg.matchAll(/<g class="f (k\d)">([\s\S]*?)<\/g>/g)];
        expect(frames.length).toBe(3);
        for (const [, name, body] of frames) {
            const px = new Set();
            for (const [, d] of body.matchAll(/d="([^"]+)"/g)) {
                for (const [, x, y, w] of d.matchAll(/M(\d+) (\d+)h(\d+)/g)) for (let i = 0; i < +w; i++) px.add(`${+x + i},${+y}`);
            }
            for (const k of px) {
                const [x, y] = k.split(',').map(Number);
                expect(px.has(`${10 - x},${y}`), `${name}: зеркало по горизонтали ${k}`).toBe(true);
                expect(px.has(`${x},${10 - y}`), `${name}: зеркало по вертикали ${k}`).toBe(true);
            }
        }
    });
});

describe('двойной тап «в избранное» в зимней теме', () => {
    const css = read(themes('winter.css'));
    const grid = read(path.join(ROOT, 'js', 'catalog', 'catalog-grid.js'));

    it('вместо звезды показывается снежинка избранного (тот же ассет и цвет, что у активной кнопки)', () => {
        expect(grid).toMatch(/className = 'double-tap-star-anim'/);
        expect(grid).toMatch(/setAttribute\('aria-hidden', 'true'\)/);
        const base = css.match(/html\[data-theme="winter"\] \.double-tap-star-anim \{([^}]*)\}/);
        expect(base, 'правило для анимации').toBeTruthy();
        expect(base[1]).toMatch(/font-size: 0 !important/);
        expect(base[1]).toMatch(/color: transparent !important/);
        expect(base[1]).toMatch(/animation-name: nisha-winter-tap-flake;/);
        const flake = css.match(/html\[data-theme="winter"\] \.double-tap-star-anim::before \{([^}]*)\}/);
        expect(flake, 'снежинка в ::before').toBeTruthy();
        expect(flake[1]).toMatch(/mask: url\('\/themes\/fav-snowflake\.svg'\)/);
        expect(flake[1]).toMatch(/background-color: #ff4d6d/);
        expect(fs.existsSync(themes('fav-snowflake.svg'))).toBe(true);
        expect(css).toMatch(/@keyframes nisha-winter-tap-flake \{/);
    });

    it('экономия батареи и «меньше движения» — без вращения и свечения', () => {
        expect(css).toMatch(/html\[data-theme="winter"\]\.low-power-mode \.double-tap-star-anim \{[^}]*animation: nisha-winter-tap-flake-still/);
        expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\s*html\[data-theme="winter"\] \.double-tap-star-anim \{[^}]*animation: nisha-winter-tap-flake-still/);
    });

    it('классика не тронута: звезда и popStar остались', () => {
        const classic = read(path.join(ROOT, 'css', '07-interactions-cursors-perf.css'));
        expect(classic).toMatch(/animation: popStar/);
        expect(grid).toMatch(/textContent = '★'/);
    });
});
