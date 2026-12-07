// @ts-nocheck
import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
});

describe('Офлайн-помощники (js/core/offline-sync.js)', () => {
    it('isNetworkError различает обрыв сети и отказ сервера', async () => {
        const { isNetworkError } = await import('../js/core/offline-sync.js');
        vi.stubGlobal('navigator', { onLine: true });
        expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true);
        expect(isNetworkError({ message: 'TypeError: Load failed' })).toBe(true);
        expect(isNetworkError({ message: 'NetworkError when attempting to fetch resource.' })).toBe(true);
        expect(isNetworkError({ name: 'AbortError', message: 'aborted' })).toBe(true);
        expect(isNetworkError({ code: '42501', message: 'permission denied' })).toBe(false);
        expect(isNetworkError({ code: '23505', message: 'duplicate key value' })).toBe(false);
        expect(isNetworkError(null)).toBe(false);
        // Браузер сам сообщил, что сети нет — любая ошибка считается сетевой
        vi.stubGlobal('navigator', { onLine: false });
        expect(isNetworkError({ message: 'whatever' })).toBe(true);
    });

    it('onBackOnline вызывает обработчик с задержкой и умеет отписываться', async () => {
        vi.useFakeTimers();
        const listeners = {};
        vi.stubGlobal('window', {
            addEventListener: (ev, fn) => { listeners[ev] = fn; },
            removeEventListener: (ev) => { delete listeners[ev]; }
        });
        const { onBackOnline } = await import('../js/core/offline-sync.js');
        const fn = vi.fn();
        const off = onBackOnline(fn, 1000);
        listeners.online();
        listeners.online();
        vi.advanceTimersByTime(999);
        expect(fn).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(fn).toHaveBeenCalledTimes(1);
        off();
        expect(listeners.online).toBeUndefined();
        vi.useRealTimers();
    });

    it('корзина: неудачное сохранение в профиль помечает корзину, сеть возвращает — досылаем', () => {
        const ops = read('js/cart/cart-operations.js');
        expect(ops).toContain("export const CART_DIRTY_KEY = 'nisha_cart_dirty';");
        expect(ops).toMatch(/if \(user && sb && isBrowserOffline\(\)\) \{\s*setCartSyncPending\(true\);\s*return;/);
        expect(ops).toMatch(/if \(isNetworkError\(res\.error\)\) setCartSyncPending\(true\);\s*\} else \{\s*setCartSyncPending\(false\);/);
        expect(ops).toMatch(/onBackOnline\(\(\) => \{\s*if \(isCartSyncPending\(\) && getCurrentUser\(\)\) syncCartToServer\(\);/);
        expect(ops).toMatch(/registerActions\(\{\s*isCartSyncPending,/);
        const session = read('js/profile/profile-session.js');
        expect(session).toContain("getGlobalFn('isCartSyncPending')");
    });

    it('переводы офлайн-сообщений и подсказки заставки есть на трёх языках', () => {
        for (const l of ['ua', 'ru', 'en']) {
            const t = JSON.parse(read(`locales/${l}.json`)).translation;
            expect(t.messages.fav_offline_saved, l).toBeTruthy();
            expect(t.messages.offline_synced, l).toBeTruthy();
            expect(t.screensaver.hint, l).toBeTruthy();
        }
    });
});

describe('Заставка «Летающие окна» (js/ui/screensaver.js)', () => {
    /** Минимальная среда для canStartScreensaver */
    function stubEnv({ mqMatches = {}, active = null, theme = null, pref = null, videos = [], hidden = false, submitting = false } = {}) {
        vi.stubGlobal('window', {
            matchMedia: (q) => ({ matches: Boolean(mqMatches[q]) }),
            localStorage: { getItem: (k) => (k === 'nisha_screensaver' ? pref : null) },
            isOrderSubmitting: submitting,
            addEventListener: () => {}
        });
        vi.stubGlobal('document', {
            visibilityState: hidden ? 'hidden' : 'visible',
            fullscreenElement: null,
            activeElement: active,
            documentElement: { getAttribute: (a) => (a === 'data-theme' ? theme : null) },
            querySelectorAll: () => videos
        });
    }
    const DESKTOP = { '(hover: hover) and (pointer: fine)': true };

    it('включается только на ПК с мышью и без «уменьшения движения»', async () => {
        const { canStartScreensaver } = await import('../js/ui/screensaver.js');
        stubEnv({ mqMatches: DESKTOP });
        expect(canStartScreensaver()).toBe(true);
        stubEnv({ mqMatches: {} }); // телефон / планшет
        expect(canStartScreensaver()).toBe(false);
        stubEnv({ mqMatches: { ...DESKTOP, '(prefers-reduced-motion: reduce)': true } });
        expect(canStartScreensaver()).toBe(false);
    });

    it('не мешает: ввод текста, оформление заказа, видео со звуком, скрытая вкладка, выключено вручную', async () => {
        const { canStartScreensaver } = await import('../js/ui/screensaver.js');
        stubEnv({ mqMatches: DESKTOP, active: { tagName: 'INPUT' } });
        expect(canStartScreensaver()).toBe(false);
        stubEnv({ mqMatches: DESKTOP, active: { tagName: 'DIV', isContentEditable: true } });
        expect(canStartScreensaver()).toBe(false);
        stubEnv({ mqMatches: DESKTOP, submitting: true });
        expect(canStartScreensaver()).toBe(false);
        stubEnv({ mqMatches: DESKTOP, videos: [{ paused: false, muted: false }] });
        expect(canStartScreensaver()).toBe(false);
        stubEnv({ mqMatches: DESKTOP, videos: [{ paused: false, muted: true }] }); // беззвучные превью карточек не мешают
        expect(canStartScreensaver()).toBe(true);
        stubEnv({ mqMatches: DESKTOP, hidden: true });
        expect(canStartScreensaver()).toBe(false);
        stubEnv({ mqMatches: DESKTOP, pref: 'off' });
        expect(canStartScreensaver()).toBe(false);
    });

    it('палитра зависит от темы: классика — тёмно-синие заголовки, зима — сливовые со снежинками', async () => {
        const { getScreensaverPalette } = await import('../js/ui/screensaver.js');
        stubEnv({ theme: null });
        const classic = getScreensaverPalette();
        expect(classic.title[0]).toBe('#002244');
        expect(classic.flakes).toBe(false);
        expect(classic.lines).toContain('#00ff00');
        stubEnv({ theme: 'winter' });
        const winter = getScreensaverPalette();
        expect(winter.title).toEqual(['#3a2347', '#1d1325']);
        expect(winter).not.toHaveProperty('ctl'); // кнопок «_ □ ×» в заголовках окон нет
        expect(winter.flakes).toBe(true);
        expect(winter.lines).toEqual(expect.arrayContaining(['#2fd59a', '#a99cf5']));
    });

    it('окна не летят прямо в центр экрана и появляются вдали', async () => {
        const { spawnObject, getScreensaverPalette } = await import('../js/ui/screensaver.js');
        stubEnv({});
        const pal = getScreensaverPalette();
        for (let i = 0; i < 300; i++) {
            const o = spawnObject('win', pal);
            expect(Math.abs(o.x) >= 0.18 || Math.abs(o.y) >= 0.14).toBe(true);
            expect(o.z).toBeGreaterThan(7);
            expect(o.title).toMatch(/\.(EXE|DB|TXT)$/);
        }
    });

    it('загрузка в простое, 3 минуты бездействия; клик/клавиша не проваливаются на страницу', () => {
        const main = read('src/main.js');
        expect(main).toMatch(/import\('\.\.\/js\/ui\/screensaver\.js'\)\.then\(\(m\) => m\.initScreensaver\(\)\)/);
        const src = read('js/ui/screensaver.js');
        expect(src).toContain('export const SCREENSAVER_IDLE_MS = 3 * 60 * 1000;');
        expect(src).toMatch(/window\.addEventListener\('pointerdown', onHard, opts\)/);
        expect(src).toMatch(/window\.addEventListener\('keydown', onHard, opts\)/);
        expect(src).toMatch(/root\.addEventListener\('click', swallow\)/);
        // после закрытия отсчёт бездействия начинается заново (не включается сразу снова)
        expect(src).toMatch(/lastActivity = Date\.now\(\);\s*scheduleIdleCheck\(\);/);
        expect(src).not.toMatch(/innerHTML/);
        // стили — в ленивом файле, основной CSS не растёт
        expect(read('css/09-view-transitions-features.css')).not.toContain('nisha-screensaver');
        expect(src).toContain("import('../../css/lazy-screensaver.css')");
        const css = read('css/lazy-screensaver.css');
        expect(css).toMatch(/\.nisha-screensaver \{[^}]*position: fixed;[^}]*z-index: 2147483000;[^}]*cursor: none;/);
        expect(css).toMatch(/\.nisha-screensaver\[data-theme="winter"\] \.nisha-screensaver__hint \{[^}]*#c9c0ff/);
        expect(css).toMatch(/\.nisha-screensaver__hint \{[^}]*pointer-events: none;/);
    });
});

describe('404 — «синий экран» (классика и зима)', () => {
    const html = read('404.html');

    /** Запускает public/404-init.js в простой фейковой среде. */
    function run404({ online = true, lang = 'ru', theme = null, month = 11, path: p = '/item/42?ref=tg' } = {}) {
        const els = {};
        const mk = (id) => {
            const el = {
                id,
                textContent: '',
                children: [],
                className: '',
                appendChild(c) { this.children.push(c); return c; },
                insertBefore(c) { this.children.unshift(c); return c; },
                setAttribute(k, v) { this[k] = v; }
            };
            return el;
        };
        for (const id of ['bsod-lead', 'bsod-path-label', 'bsod-path', 'lost-msg', 'bsod-any', 'bsod-ctrl', 'bsod-btn', 'bsod-count']) els[id] = mk(id);
        const box = mk('bsod');
        const meta = mk('meta');
        const docListeners = {};
        const winListeners = {};
        const attrs = {};
        const store = { nisha_lang: lang, nisha_theme: theme };
        const RealDate = Date;
        const fixed = new RealDate(2026, month, 3, 12);
        const ctx = {
            crypto: { randomUUID: () => 'abcdef12-3456-7890-abcd-ef1234567890' },
            navigator: { onLine: online, language: 'ru-RU' },
            localStorage: { getItem: (k) => store[k] || null },
            location: { pathname: p.split('?')[0], search: p.includes('?') ? '?' + p.split('?')[1] : '', href: '' },
            matchMedia: () => ({ matches: false }),
            setInterval: vi.fn(() => 1),
            clearInterval: vi.fn(),
            Date: class extends RealDate { constructor(...a) { super(...(a.length ? a : [fixed.getTime()])); } },
            document: {
                documentElement: { setAttribute: (k, v) => { attrs[k] = v; } },
                getElementById: (id) => els[id] || null,
                querySelector: (s) => (s === '.bsod' ? box : (s.startsWith('meta') ? meta : null)),
                createElement: (tag) => mk(tag),
                createTextNode: (t) => ({ textContent: t }),
                addEventListener: (ev, fn) => { docListeners[ev] = fn; },
                title: ''
            },
            addEventListener: (ev, fn) => { winListeners[ev] = fn; }
        };
        ctx.window = ctx;
        vm.runInNewContext(read('public/404-init.js'), ctx);
        const leadText = els['bsod-lead'].textContent + els['bsod-lead'].children.map((c) => c.textContent).join('');
        return { els, box, meta, attrs, ctx, docListeners, winListeners, leadText };
    }

    it('классика: синий фон, инверсная плашка, серая кнопка Win95; цвета через OKLCH/P3', () => {
        expect(html).toMatch(/--bsod-bg: #0000aa;/);
        expect(html).toMatch(/\.bsod-label \{[^}]*background: var\(--bsod-label-bg\);[^}]*color: var\(--bsod-bg\);/);
        expect(html).toMatch(/\.reboot-btn \{[^}]*background: #c0c0c0;[^}]*border-color: #ffffff #404040 #404040 #ffffff;/);
        expect(html).toMatch(/\.reboot-btn:active \{[^}]*border-color: #404040 #ffffff #ffffff #404040;/);
        expect(html).toContain('@supports (color: oklch(0% 0 0))');
        expect(html).toContain('@media (color-gamut: p3)');
        expect(html).toContain('<meta name="robots" content="noindex">');
    });

    it('зима: сливовый «синий экран», сливочная плашка и кнопка, иней в углах и снег не перехватывают клики', () => {
        expect(html).toMatch(/html\[data-theme="winter"\] body \{[^}]*background-color: #1d1325;/);
        expect(html).toMatch(/html\[data-theme="winter"\] \.bsod-label \{[^}]*background: #f5ecdc;[^}]*color: #3a2347;/);
        expect(html).toMatch(/html\[data-theme="winter"\] body::before,\s*html\[data-theme="winter"\]::before \{[^}]*pointer-events: none;[^}]*frost-corner\.svg/);
        expect(html).toMatch(/html\[data-theme="winter"\]::before \{ right: 0; transform: scaleX\(-1\); \}/);
        expect(html).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.cursor \{ animation: none; \}/);
    });

    it('404 по-русски: адрес ошибки, путь, отсчёт, кнопка; всё через textContent', () => {
        const r = run404({ lang: 'ru' });
        expect(r.attrs.lang).toBe('ru');
        expect(r.leadText).toBe('Произошла фатальная ошибка 404 по адресу 0028:ABCDEF12 в модуле NISHA_STORE(01). Запрошенная страница не найдена.');
        expect(r.els['bsod-path'].textContent).toBe('/item/42?ref=tg');
        expect(r.els['lost-msg'].textContent).toBe('Возможно, ссылка устарела или вещь уже продана.');
        expect(r.els['bsod-count'].textContent).toBe('Автовозврат через 15 с');
        expect(r.els['bsod-btn'].textContent).toBe('В каталог');
        expect(r.ctx.document.title).toBe('404 - NISHA.EXE');
        expect(r.ctx.setInterval).toHaveBeenCalledTimes(1);
        expect(read('public/404-init.js')).not.toMatch(/innerHTML/);
    });

    it('украинский и английский', () => {
        expect(run404({ lang: 'ua' }).els['bsod-any'].textContent).toBe('Натисніть будь-яку клавішу, щоб повернутися в каталог.');
        const en = run404({ lang: 'en' });
        expect(en.attrs.lang).toBe('en');
        expect(en.leadText).toContain('A fatal exception 404 has occurred at 0028:ABCDEF12');
        expect(en.els['bsod-count'].textContent).toBe('Returning automatically in 15 s');
    });

    it('без сети: NET_0000, «соединение потеряно», ждём сеть вместо отсчёта; сеть вернулась — короткий отсчёт', () => {
        const r = run404({ online: false, lang: 'ru' });
        expect(r.leadText).toContain('ошибка NET_0000');
        expect(r.els['lost-msg'].textContent).toBe('ПОТЕРЯНО СОЕДИНЕНИЕ С САЙТОМ. ПРОВЕРЬТЕ ПОДКЛЮЧЕНИЕ К ИНТЕРНЕТУ.');
        expect(r.els['bsod-count'].textContent).toBe('Ждём подключения к сети…');
        expect(r.ctx.setInterval).not.toHaveBeenCalled();
        r.winListeners.online();
        expect(r.els['bsod-count'].textContent).toBe('Автовозврат через 3 с');
    });

    it('«любая клавиша» ведёт в каталог, но Tab и сочетания с Ctrl/Alt — нет', () => {
        const r = run404({});
        const press = (e) => r.docListeners.keydown({ preventDefault: () => {}, ...e });
        press({ key: 'Tab' });
        press({ key: 'c', ctrlKey: true });
        press({ key: 'Shift' });
        expect(r.ctx.location.href).toBe('');
        press({ key: 'Enter' });
        expect(r.ctx.location.href).toBe('/');
    });

    it('зимой (в сезоне, тема выбрана) — снеговик и подпись над экраном, тёмный theme-color', () => {
        const r = run404({ theme: 'winter', month: 0 });
        expect(r.attrs['data-theme']).toBe('winter');
        expect(r.meta.content).toBe('#1d1325');
        expect(r.box.children.map((c) => c.className)).toEqual(['lost-snowman', 'lost-snowman-note']);
        expect(r.box.children[1].textContent).toBe('ХМ... КАЖЕТСЯ, ЭТУ СТРАНИЦУ ЗАМЕЛО СНЕГОМ');
        // вне сезона зимняя тема не включается
        expect(run404({ theme: 'winter', month: 5 }).attrs['data-theme']).toBeUndefined();
    });
});
