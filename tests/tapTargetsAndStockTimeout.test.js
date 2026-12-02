// @ts-nocheck
import { describe, it, expect, vi, afterEach, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

const makeSb = (inImpl) => {
    const calls = {};
    const sb = {
        from: (t) => { calls.table = t; return sb; },
        select: (c) => { calls.cols = c; return sb; },
        in: (col, ids) => { calls.in = [col, ids]; return inImpl(calls); }
    };
    return { sb, calls };
};

describe('Проверка наличия перед оформлением: не дольше 2.5 с', () => {
    const saved = { window: globalThis.window, document: globalThis.document };
    beforeAll(() => {
        globalThis.window = { addEventListener: () => {}, removeEventListener: () => {} };
        globalThis.document = {
            addEventListener: () => {},
            getElementById: () => null,
            querySelector: () => null,
            querySelectorAll: () => []
        };
    });
    afterAll(() => { Object.assign(globalThis, saved); });
    afterEach(() => { vi.useRealTimers(); });

    it('лимит — 2.5 секунды', async () => {
        const mod = await import('../js/cart/checkout-form.js');
        expect(mod.CHECKOUT_STOCK_CHECK_TIMEOUT_MS).toBe(2500);
    });

    it('быстрый ответ проходит как есть, запрос можно отменить (abortSignal)', async () => {
        const { fetchCartStockWithTimeout } = await import('../js/cart/checkout-form.js');
        let signal = null;
        const { sb, calls } = makeSb(() => ({
            abortSignal: (s) => { signal = s; return Promise.resolve({ data: [{ id: 'a', status: 'available' }], error: null }); }
        }));
        const res = await fetchCartStockWithTimeout(sb, ['a']);
        expect(calls).toEqual({ table: 'items', cols: 'id, name, status', in: ['id', ['a']] });
        expect(res).toEqual({ data: [{ id: 'a', status: 'available' }], error: null });
        expect(res.timedOut).toBeUndefined();
        expect(signal).toBeInstanceOf(AbortSignal);
        expect(signal.aborted).toBe(false);
    });

    it('зависший запрос: через 2.5 с — timedOut и отмена запроса', async () => {
        vi.useFakeTimers();
        const { fetchCartStockWithTimeout } = await import('../js/cart/checkout-form.js');
        let signal = null;
        const { sb } = makeSb(() => ({ abortSignal: (s) => { signal = s; return new Promise(() => {}); } }));
        let done = null;
        fetchCartStockWithTimeout(sb, ['a']).then((r) => { done = r; });
        await vi.advanceTimersByTimeAsync(2499);
        expect(done).toBeNull();
        await vi.advanceTimersByTimeAsync(1);
        expect(done).toEqual({ data: null, error: null, timedOut: true });
        expect(signal.aborted).toBe(true);
    });

    it('ошибка сети (reject) и синхронный сбой не роняют открытие формы', async () => {
        const { fetchCartStockWithTimeout } = await import('../js/cart/checkout-form.js');
        const rejecting = makeSb(() => Promise.reject(new TypeError('Failed to fetch'))).sb;
        const r1 = await fetchCartStockWithTimeout(rejecting, ['a']);
        expect(r1.data).toBeNull();
        expect(r1.error).toBeInstanceOf(TypeError);
        const throwing = { from: () => { throw new Error('boom'); } };
        const r2 = await fetchCartStockWithTimeout(throwing, ['a']);
        expect(r2.data).toBeNull();
        expect(r2.error.message).toBe('boom');
    });

    it('ответ с ошибкой Supabase передаётся дальше — проданные вещи не выкидываются по ошибочным данным', async () => {
        const { fetchCartStockWithTimeout } = await import('../js/cart/checkout-form.js');
        const { sb } = makeSb(() => Promise.resolve({ data: null, error: { message: 'JWT expired' } }));
        expect(await fetchCartStockWithTimeout(sb, ['a'])).toEqual({ data: null, error: { message: 'JWT expired' } });
    });

    it('openCheckoutModal использует проверку с лимитом, а не прямой запрос', () => {
        const src = read('js/cart/checkout-form.js');
        expect(src).toMatch(/await fetchCartStockWithTimeout\(sb, itemIds\)/);
        expect(src).not.toMatch(/await sb\.from\('items'\)\.select\('id, name, status'\)/);
    });
});

describe('Мобильные зоны нажатия: больше, без изменения вида и без перекрытия соседей', () => {
    const extractMediaBlock = (css, re) => {
        const m = re.exec(css);
        let depth = 0;
        for (let i = m.index + m[0].length - 1; i < css.length; i++) {
            if (css[i] === '{') depth++;
            else if (css[i] === '}' && --depth === 0) return css.slice(m.index, i + 1);
        }
        return '';
    };
    const mobile = extractMediaBlock(read('css/06-mobile.css'), /@media\s*\(max-width:\s*900px\)\s*\{/);
    const rule = (sel) => {
        const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const m = mobile.match(new RegExp(`(?:^|\\n)\\s*${esc}\\s*\\{([^}]*)\\}`));
        return m ? m[1] : '';
    };
    const px = (body, prop) => {
        const m = body.match(new RegExp(`(?:^|[\\s;])${prop}:\\s*(-?\\d+)px`));
        return m ? Number(m[1]) : null;
    };

    it('меню: зона ровно до середины зазора (14px между рядами, 22px между кнопками)', () => {
        expect(rule('.top-nav')).toMatch(/column-gap:\s*22px/);
        expect(rule('.top-nav')).toMatch(/row-gap:\s*0/);
        expect(rule('.top-nav a:nth-child(-n+3)')).toMatch(/margin-bottom:\s*14px !important/);
        expect(rule('.top-nav a:nth-child(n+4)')).not.toMatch(/margin-top/);
        const hit = rule('.top-nav a::after');
        expect(hit).toMatch(/content:\s*""/);
        expect(hit).toMatch(/position:\s*absolute/);
        expect(px(hit, 'top')).toBe(-7);
        expect(px(hit, 'bottom')).toBe(-7);
        expect(px(hit, 'left')).toBe(-11);
        expect(px(hit, 'right')).toBe(-11);
        expect(rule('.top-nav a')).toBeTruthy();
        expect(mobile).toMatch(/\.top-nav a \{ position: relative; \}/);
    });

    it('сортировка «Новые | Дешевые»: по горизонтали половина зазора, по вертикали до краёв плашки', () => {
        const hit = rule('.sorting a::after');
        expect(px(hit, 'left')).toBe(-5);
        expect(px(hit, 'right')).toBe(-5);
        expect(px(hit, 'top')).toBe(-10);
        expect(px(hit, 'bottom')).toBe(-10);
        expect(rule('.sorting')).toMatch(/padding:\s*10px 8px/);
        expect(mobile).toMatch(/\.sorting a \{ position: relative; \}/);
    });

    it('крестики окон, звёздочка/снежинка на карточке и в окне товара', () => {
        expect(rule('.close-btn:not(.history-item-remove)::after')).toMatch(/inset:\s*-8px/);
        // крестик «Вы смотрели» (close-btn + history-item-remove) остаётся absolute в углу карточки
        expect(mobile).toMatch(/\.close-btn:not\(\.history-item-remove\) \{ position: relative; \}/);
        expect(mobile).not.toMatch(/\.close-btn \{ position: relative; \}/);
        expect(read('css/05-cart-footer-reviews-ui.css')).toMatch(/\.history-item-remove \{\s*position: absolute;/);
        const star = rule('.item-card .fav-star::after');
        expect([px(star, 'top'), px(star, 'bottom'), px(star, 'left'), px(star, 'right')]).toEqual([-7, -7, -9, -9]);
        const modalStar = rule('.fav-star-modal::after');
        expect([px(modalStar, 'top'), px(modalStar, 'bottom'), px(modalStar, 'left'), px(modalStar, 'right')]).toEqual([-6, -6, -8, -8]);
    });

    it('невидимые зоны: только пустой ::after, без фона/рамок; ::before звёздочки зимы не тронут', () => {
        for (const sel of ['.top-nav a::after', '.sorting a::after', '.close-btn:not(.history-item-remove)::after', '.item-card .fav-star::after', '.fav-star-modal::after']) {
            const body = rule(sel);
            expect(body, sel).toMatch(/content:\s*""/);
            expect(body, sel).not.toMatch(/background|border|box-shadow|outline/);
        }
        expect(read('public/themes/winter.css')).not.toMatch(/fav-star[^{]*::after|close-btn[^{]*::after|top-nav a[^{]*::after|sorting a[^{]*::after/);
        expect(mobile).not.toMatch(/\.top-nav::after[^}]*position:\s*absolute/);
    });
});
