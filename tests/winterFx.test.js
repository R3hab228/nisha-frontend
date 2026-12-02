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
    const pairs = ['snowman-happy', 'snowman-lost', 'snowflake-loader', 'night-stars'];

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
        const html = read(path.join(ROOT, '404.html'));
        expect(html).toContain('.lost-snowman');
    });
});
