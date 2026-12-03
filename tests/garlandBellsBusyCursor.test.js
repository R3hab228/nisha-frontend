// @ts-nocheck
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
    garlandBulbAt, garlandNoteHz, nextSweepState,
    GARLAND_TILE_PX, GARLAND_BULB_CENTERS, GARLAND_SCALE, GARLAND_SWEEP_EGG
} from '../js/core/garland-bells.js';

const ROOT = path.resolve(__dirname, '..');

describe('звенящая гирлянда', () => {
    it('находит лампочку под точкой и не реагирует между лампочками', () => {
        expect(garlandBulbAt(17, 10)).toMatchObject({ index: 0, bulb: 0 });
        expect(garlandBulbAt(49, 10)).toMatchObject({ index: 1, bulb: 1 });
        expect(garlandBulbAt(GARLAND_TILE_PX + 81, 10)).toMatchObject({ index: 5, bulb: 2, centerX: GARLAND_TILE_PX + 81 });
        expect(garlandBulbAt(33, 10)).toBeNull(); // провод между лампочками
        expect(garlandBulbAt(17, 40)).toBeNull(); // ниже гирлянды — это уже шапка
        expect(garlandBulbAt(-3, 10)).toBeNull();
    });

    it('для пальца допуск шире', () => {
        expect(garlandBulbAt(17 + 11, 10)).toBeNull();
        expect(garlandBulbAt(17 + 11, 10, { tolerance: 12 })).toMatchObject({ index: 0 });
    });

    it('ноты идут вверх слева направо, ночью на октаву ниже', () => {
        expect(garlandNoteHz(0)).toBeCloseTo(523.25, 1);
        expect(garlandNoteHz(1)).toBeGreaterThan(garlandNoteHz(0));
        expect(garlandNoteHz(GARLAND_SCALE.length)).toBeCloseTo(garlandNoteHz(0), 5); // по кругу
        expect(garlandNoteHz(3, { night: true })).toBeCloseTo(garlandNoteHz(3) / 2, 5);
    });

    it('считает пробег подряд и сбрасывает при прыжке', () => {
        let s = { last: -1, dir: 0, run: 0 };
        for (let i = 0; i < GARLAND_SWEEP_EGG; i++) s = nextSweepState(s, i);
        expect(s.run).toBe(GARLAND_SWEEP_EGG);
        expect(nextSweepState(s, 20).run).toBe(1);
        expect(nextSweepState({ last: 5, dir: 1, run: 4 }, 4)).toEqual({ last: 4, dir: -1, run: 2 });
    });

    it('сама гирлянда не изменилась, огоньки и снежок только поверх и без кликов', () => {
        const svg = fs.readFileSync(path.join(ROOT, 'public/themes/garland.svg'), 'utf8');
        expect(svg).toContain('viewBox="0 0 48 8"');
        expect(GARLAND_BULB_CENTERS).toEqual([17, 49, 81]);
        const css = fs.readFileSync(path.join(ROOT, 'public/themes/winter.css'), 'utf8');
        const block = (sel) => css.slice(css.indexOf(`${sel} {`), css.indexOf('}', css.indexOf(`${sel} {`)));
        expect(block('html[data-theme="winter"] header .garland-spark')).toMatch(/pointer-events: none/);
        expect(block('html[data-theme="winter"] header .garland-flake')).toMatch(/pointer-events: none/);
    });
});

describe('песочные часы Win95', () => {
    let mod;
    let classes;
    beforeEach(async () => {
        vi.useFakeTimers();
        classes = new Set();
        globalThis.document = {
            documentElement: { classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c) } },
            addEventListener() {},
            removeEventListener() {}
        };
        globalThis.window = { matchMedia: () => ({ matches: true }) };
        vi.resetModules();
        mod = await import('../js/core/busy-cursor.js');
    });
    afterEach(() => {
        mod.resetBusyCursorForTests();
        vi.useRealTimers();
        delete globalThis.document;
        delete globalThis.window;
    });

    it('показывает часы только после задержки и снимает по завершении', async () => {
        mod.markInteractionForTests();
        let done;
        const p = mod.trackBusy(new Promise((r) => { done = r; }));
        vi.advanceTimersByTime(mod.SHOW_DELAY_MS - 10);
        expect(classes.has(mod.BUSY_CURSOR_CLASS)).toBe(false);
        vi.advanceTimersByTime(20);
        expect(classes.has(mod.BUSY_CURSOR_CLASS)).toBe(true);
        done('ok');
        await expect(p).resolves.toBe('ok');
        expect(classes.has(mod.BUSY_CURSOR_CLASS)).toBe(false);
    });

    it('быстрые ответы не мигают часами, ошибки тоже снимают часы', async () => {
        mod.markInteractionForTests();
        await mod.trackBusy(Promise.resolve(1));
        vi.advanceTimersByTime(mod.SHOW_DELAY_MS + 10);
        expect(classes.has(mod.BUSY_CURSOR_CLASS)).toBe(false);
        const failing = mod.trackBusy(Promise.reject(new Error('x')));
        await expect(failing).rejects.toThrow('x');
        vi.advanceTimersByTime(mod.SHOW_DELAY_MS + 10);
        expect(classes.has(mod.BUSY_CURSOR_CLASS)).toBe(false);
    });

    it('фоновые запросы без недавнего клика часы не показывают', () => {
        mod.markInteractionForTests(Date.now() - mod.USER_WAIT_WINDOW_MS - 50);
        mod.trackBusy(new Promise(() => {}));
        vi.advanceTimersByTime(mod.SHOW_DELAY_MS + 10);
        expect(classes.has(mod.BUSY_CURSOR_CLASS)).toBe(false);
    });

    it('часы не висят дольше страховочного предела', () => {
        mod.markInteractionForTests();
        mod.trackBusy(new Promise(() => {}));
        vi.advanceTimersByTime(mod.SHOW_DELAY_MS + 10);
        expect(classes.has(mod.BUSY_CURSOR_CLASS)).toBe(true);
        vi.advanceTimersByTime(mod.MAX_BUSY_MS);
        expect(classes.has(mod.BUSY_CURSOR_CLASS)).toBe(false);
    });

    it('без мыши (телефон) курсор не трогаем', () => {
        globalThis.window.matchMedia = () => ({ matches: false });
        mod.markInteractionForTests();
        mod.trackBusy(new Promise(() => {}));
        vi.advanceTimersByTime(mod.SHOW_DELAY_MS + 10);
        expect(classes.has(mod.BUSY_CURSOR_CLASS)).toBe(false);
    });
});
