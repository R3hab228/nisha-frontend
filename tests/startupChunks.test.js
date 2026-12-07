import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

describe('Первая загрузка: корзина, оформление заказа и профиль не грузятся сразу', () => {
    it('main.js сразу подключает только состояние корзины и профиля, а не их UI', () => {
        const main = read('src/main.js');
        expect(main).toContain("import '../js/cart/cart-state.js';");
        expect(main).toContain("import '../js/profile/profile-state.js';");
        expect(main).not.toContain("import '../js/cart/cart-core.js';");
        expect(main).not.toContain("import '../js/profile/profile-core.js';");
    });

    it('lazy-loader подгружает корзину и профиль по требованию и прогревает их при наведении', () => {
        const lazy = read('js/core/lazy-loader.js');
        expect(lazy).toContain("import('../cart/cart-core.js')");
        expect(lazy).toContain("import('../profile/profile-core.js')");
        expect(lazy).toContain('warmCommerceOnIntent');
        // профиль до загрузки app-cart спрашивает синхронно, есть ли неотправленная корзина
        expect(lazy).toContain("registerAction('isCartSyncPending', isCartSyncPendingLite");
        expect(read('js/cart/cart-operations.js')).toContain("export const CART_DIRTY_KEY = 'nisha_cart_dirty';");
    });

    it('vite.config.mjs захватывает модули группами по приоритету: сначала библиотеки и стартовые чанки', () => {
        const cfg = read('vite.config.mjs');
        expect(cfg).not.toMatch(/manualChunks\s*\(/);
        expect(cfg).toContain('priority: CHUNK_GROUP_ORDER.length - index');
        const order = cfg.slice(
            cfg.indexOf('const CHUNK_GROUP_ORDER'),
            cfg.indexOf('];', cfg.indexOf('const CHUNK_GROUP_ORDER'))
        );
        const pos = name => order.indexOf(`'${name}'`);
        for (const lazyName of ['app-cart', 'app-checkout', 'app-profile', 'app-profile-modal', 'app-product']) {
            expect(pos(lazyName)).toBeGreaterThan(pos('app-catalog'));
        }
        // каждое имя чанка из chunkNameFor должно быть в списке групп, иначе модуль уйдёт в случайный чанк
        const names = new Set([...cfg.matchAll(/return '((?:app|vendor|feature)[a-z0-9-]*)';/g)].map(m => m[1]));
        for (const name of names) expect(pos(name), name).toBeGreaterThanOrEqual(0);
    });

    it('в собранном index.html нет modulepreload ленивых чанков (если есть dist)', () => {
        const indexPath = path.join(ROOT, 'dist', 'index.html');
        if (!fs.existsSync(indexPath)) return;
        const html = fs.readFileSync(indexPath, 'utf8');
        const preloads = [...html.matchAll(/rel="?modulepreload"?[^>]*href="?\/assets\/([^"\s>]+)/g)].map(m => m[1]);
        expect(preloads.length).toBeGreaterThan(0);
        for (const lazyName of ['app-cart-', 'app-checkout-', 'app-profile-', 'app-novaposhta-', 'feature-sentry']) {
            expect(preloads.filter(file => file.startsWith(lazyName))).toEqual([]);
        }
    });
});
