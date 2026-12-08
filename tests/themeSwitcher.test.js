// tests/themeSwitcher.test.js
import { describe, it, expect, beforeEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

/** Минимальный фейковый элемент DOM (в проекте тесты работают без jsdom) */
function createFakeEl(tag = 'div') {
    /** @type {Record<string, string>} */
    const attrs = {};
    /** @type {Record<string, Function[]>} */
    const listeners = {};
    const classes = new Set();
    /** @type {any} */
    const el = {
        tagName: tag.toUpperCase(),
        textContent: '',
        offsetWidth: 0,
        sheet: null,
        children: /** @type {any[]} */ ([]),
        classList: {
            add: (/** @type {string} */ c) => classes.add(c),
            remove: (/** @type {string} */ c) => classes.delete(c),
            contains: (/** @type {string} */ c) => classes.has(c),
            toggle: (/** @type {string} */ c, /** @type {boolean} */ force) => (force ? classes.add(c) : classes.delete(c))
        },
        getAttribute: (/** @type {string} */ k) => (k in attrs ? attrs[k] : null),
        setAttribute: (/** @type {string} */ k, /** @type {string} */ v) => { attrs[k] = String(v); },
        removeAttribute: (/** @type {string} */ k) => { delete attrs[k]; },
        hasAttribute: (/** @type {string} */ k) => k in attrs,
        addEventListener: (/** @type {string} */ type, /** @type {Function} */ fn) => { (listeners[type] ||= []).push(fn); },
        fire: (/** @type {string} */ type) => (listeners[type] || []).forEach((fn) => fn()),
        querySelector: () => null
    };
    Object.defineProperty(el, 'href', {
        get: () => attrs.href || '',
        set: (v) => { attrs.href = String(v); }
    });
    return el;
}

function installFakeDom() {
    /** @type {Record<string, any>} */
    const byId = {};
    const store = new Map();
    const meta = createFakeEl('meta');
    meta.setAttribute('content', '#000a1a');
    const head = createFakeEl('head');
    head.appendChild = (/** @type {any} */ child) => {
        head.children.push(child);
        if (child.id) byId[child.id] = child;
        // Имитируем загрузку CSS темы
        queueMicrotask(() => { child.sheet = {}; child.fire('load'); });
        return child;
    };
    /** @param {string} id */
    const makeToggle = (id) => {
        const glyph = createFakeEl('span');
        glyph.textContent = '▮';
        const btn = createFakeEl('button');
        btn.id = id;
        btn.classList.add('is-classic');
        btn.querySelector = (/** @type {string} */ sel) => (sel === '.theme-glyph' ? glyph : null);
        const row = createFakeEl('div');
        row.style = { display: '' };
        btn.closest = (/** @type {string} */ sel) => (sel === '.profile-sfx-row' ? row : null);
        btn.row = row;
        byId[id] = btn;
    };
    makeToggle('profileThemeToggleBtn');
    makeToggle('modalProfileThemeToggleBtn');

    globalThis.localStorage = /** @type {any} */ ({
        getItem: (/** @type {string} */ k) => (store.has(k) ? store.get(k) : null),
        setItem: (/** @type {string} */ k, /** @type {string} */ v) => { store.set(k, String(v)); },
        removeItem: (/** @type {string} */ k) => { store.delete(k); },
        clear: () => store.clear()
    });
    globalThis.document = /** @type {any} */ ({
        readyState: 'complete',
        documentElement: createFakeEl('html'),
        head,
        addEventListener: () => {},
        createElement: (/** @type {string} */ tag) => createFakeEl(tag),
        getElementById: (/** @type {string} */ id) => byId[id] || null,
        querySelector: (/** @type {string} */ sel) => (sel === 'meta[name="theme-color"]' ? meta : null)
    });
    return { byId, store, meta, head };
}

describe('Theme switcher — КЛАСИКА / ЗИМА (js/core/theme.js)', () => {
    /** @type {any} */
    let theme;
    /** @type {ReturnType<typeof installFakeDom>} */
    let dom;
    const prevDocument = globalThis.document;
    const prevStorage = globalThis.localStorage;

    beforeEach(async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(2027, 0, 15, 12, 0, 0));
        vi.resetModules();
        dom = installFakeDom();
        theme = await import('../js/core/theme.js');
        return () => {
            vi.useRealTimers();
            globalThis.document = prevDocument;
            globalThis.localStorage = prevStorage;
        };
    });

    it('по умолчанию классика: без data-theme и без лишнего CSS', () => {
        expect(theme.getActiveTheme()).toBe('classic');
        expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
        expect(document.getElementById('nishaThemeStylesheet')).toBeNull();
    });

    it('переключает КЛАСИКА → ЗИМА → КЛАСИКА, сохраняет выбор и обновляет оба переключателя', async () => {
        await theme.cycleTheme();

        expect(document.documentElement.getAttribute('data-theme')).toBe('winter');
        expect(localStorage.getItem('nisha_theme')).toBe('winter');
        expect(document.getElementById('nishaThemeStylesheet')?.getAttribute('href')).toBe('/themes/winter.css?v=12');
        expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe('#2a1b33');
        for (const id of ['profileThemeToggleBtn', 'modalProfileThemeToggleBtn']) {
            const btn = /** @type {HTMLElement} */ (document.getElementById(id));
            expect(btn.classList.contains('is-winter')).toBe(true);
            expect(btn.classList.contains('is-classic')).toBe(false);
            const glyphEl = /** @type {any} */ (btn.querySelector('.theme-glyph'));
            expect(glyphEl.getAttribute('data-glyph')).toBe('winter');
            expect(glyphEl.innerHTML).toBe(theme.THEME_GLYPH_SVG.winter);
            expect(glyphEl.innerHTML).toContain('viewBox="0 0 9 9"');
            expect(btn.getAttribute('aria-label')).toMatch(/ЗИМА|WINTER|winter/i);
        }

        await theme.cycleTheme();
        expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
        expect(localStorage.getItem('nisha_theme')).toBeNull();
        expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe('#000a1a');
        const classicGlyph = /** @type {any} */ (document.getElementById('profileThemeToggleBtn')?.querySelector('.theme-glyph'));
        expect(classicGlyph.getAttribute('data-glyph')).toBe('classic');
        expect(classicGlyph.innerHTML).toBe(theme.THEME_GLYPH_SVG.classic);
        expect(dom.head.children.filter((/** @type {any} */ c) => c.id === 'nishaThemeStylesheet')).toHaveLength(1);
    });

    it('показывает компактный тост темы (как у валюты), а не обычный тост', async () => {
        const registry = await import('../js/core/action-registry.js');
        const themeToast = vi.fn();
        const plainToast = vi.fn();
        registry.registerActions({ showThemeToast: themeToast, showToast: plainToast });

        await theme.cycleTheme();
        await Promise.resolve();
        expect(themeToast).toHaveBeenCalledWith('winter', expect.stringMatching(/ЗИМА|WINTER/i));
        expect(plainToast).not.toHaveBeenCalled();
    });

    it('игнорирует неизвестные значения темы', async () => {
        expect(theme.parseThemeName('WINTER')).toBe('winter');
        expect(theme.parseThemeName('summer<script>')).toBeNull();
        await theme.setTheme('bogus');
        expect(theme.getActiveTheme()).toBe('classic');
    });
});

describe('Theme wiring & isolation', () => {
    const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const winterCss = fs.readFileSync(path.join(ROOT, 'public', 'themes', 'winter.css'), 'utf8');
    const winterCore = fs.readFileSync(path.join(ROOT, 'css', '10-theme-winter-core.css'), 'utf8');
    const earlyInit = fs.readFileSync(path.join(ROOT, 'public', 'early-init.js'), 'utf8');

    it('добавляет строку «ТЕМА» под «ВАЛЮТА» в сайдбаре и модальном профиле', () => {
        for (const prefix of ['profile', 'modalProfile']) {
            const currencyIdx = indexHtml.indexOf(`id=${prefix}CurrencyToggleBtn`);
            const themeIdx = indexHtml.indexOf(`id=${prefix}ThemeToggleBtn`);
            expect(currencyIdx).toBeGreaterThan(-1);
            expect(themeIdx).toBeGreaterThan(currencyIdx);
        }
        expect(indexHtml.match(/data-action=cycle-theme/g)?.length).toBe(2);
        expect(indexHtml.match(/data-i18n=profile\.theme_label/g)?.length).toBe(2);
    });

    it('переводит пункт на все языки', () => {
        for (const lang of ['ua', 'ru', 'en']) {
            const loc = JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', `${lang}.json`), 'utf8'));
            const profile = (loc.translation || loc).profile || {};
            expect(profile.theme_label, lang).toBeTruthy();
            expect(profile.theme_classic, lang).toBeTruthy();
            expect(profile.theme_winter, lang).toBeTruthy();
        }
    });

    it('каждое правило зимней темы ограничено html[data-theme="winter"] (классика не затрагивается)', () => {
        for (const [css, minRules] of [[winterCss, 20], [winterCore, 1]]) {
            const withoutComments = String(css).replace(/\/\*[\s\S]*?\*\//g, '');
            const selectorGroups = [...withoutComments.matchAll(/([^{}@]+)\{[^{}]*\}/g)]
                .map((m) => m[1].trim())
                .filter((sel) => sel && !/^(from|to|[\d.%,\s]+)$/.test(sel));
            expect(selectorGroups.length).toBeGreaterThanOrEqual(Number(minRules));
            /** Делит список селекторов только по запятым верхнего уровня (не внутри :is(...)) */
            const splitTopLevel = (/** @type {string} */ group) => {
                const parts = [];
                let depth = 0;
                let cur = '';
                for (const ch of group) {
                    if (ch === '(') depth += 1;
                    if (ch === ')') depth -= 1;
                    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; } else { cur += ch; }
                }
                parts.push(cur);
                return parts.map((s) => s.trim()).filter(Boolean);
            };
            for (const group of selectorGroups) {
                // Псевдоэлементы внутри :is() делают невалидным всё правило — запрещаем
                const isArgs = [...group.matchAll(/:is\(([^)]*(?:\([^)]*\)[^)]*)*)\)/g)].map((m) => m[1]).join(' ');
                expect(isArgs, `pseudo-element inside :is(): ${group.slice(0, 80)}`).not.toMatch(/::/);
                for (const sel of splitTopLevel(group)) {
                    expect(sel.startsWith('html[data-theme="winter"]'), `unscoped selector: ${sel}`).toBe(true);
                }
            }
        }
    });

    it('зима меняет сами цвета элементов: фон нейтральный, без голубых/полупрозрачных подложек и свечений', () => {
        const coreNoComments = winterCore.replace(/\/\*[\s\S]*?\*\//g, '');
        const cssNoComments = winterCss.replace(/\/\*[\s\S]*?\*\//g, '');
        for (const css of [coreNoComments, cssNoComments]) {
            // Никаких полупрозрачных подложек и цветных свечений
            expect(css.match(/background(?:-color)?:\s*rgba\(/g) || []).toEqual([]);
            expect(css.match(/box-shadow:\s*(?!none)[^;]*rgba\([^)]*\)[^;]*;/g) || []).toEqual([]);
            // Страница и обёртка каталога не перекрашиваются (фон как в классике)
            expect(css).not.toMatch(/(^|[\s,])\.wrapper\s*\{/);
            expect(css).not.toMatch(/\]\s+body\s*\{/);
        }
        // Нейтральные (не синие) фоны: синий канал не доминирует над красным больше чем на 8 единиц
        for (const name of ['--bg-main', '--bg-panel', '--bg-card']) {
            const hex = (coreNoComments.match(new RegExp(`${name}:\\s*#([0-9a-f]{6})`, 'i')) || [])[1];
            expect(hex, name).toBeTruthy();
            const r = parseInt(hex.slice(0, 2), 16);
            const b = parseInt(hex.slice(4, 6), 16);
            expect(b - r, name).toBeLessThanOrEqual(8);
        }
    });

    it('снег не перехватывает клики и отключается при уменьшении движения', () => {
        expect(winterCss).toMatch(/body::after\s*\{[^}]*pointer-events:\s*none/);
        expect(winterCss).toContain('prefers-reduced-motion: reduce');
    });

    it('в шапке нет декоративных елей и связанного звука (убраны по решению владельца)', () => {
        expect(fs.existsSync(path.join(ROOT, 'public', 'themes', 'winter-trees.svg'))).toBe(false);
        expect(fs.existsSync(path.join(ROOT, 'public', 'sounds', 'ornaments.wav'))).toBe(false);
        expect(winterCss).not.toContain('winter-trees');
        const themeSrc = fs.readFileSync(path.join(ROOT, 'js', 'core', 'theme.js'), 'utf8');
        expect(themeSrc).not.toContain('winter-trees');
    });

    it('снег в шапке и заголовках окон идёт позади текста и не мешает кликам', () => {
        const rule = winterCss.match(/\.cart-dropdown-header::before\s*\{([^}]*)\}/);
        expect(rule, 'title bar snow rule').toBeTruthy();
        const body = rule ? rule[1] : '';
        expect(body).toMatch(/z-index:\s*-1/);
        expect(body).toMatch(/pointer-events:\s*none/);
        expect(body).toMatch(/border-radius:\s*inherit/);
        // Позади текста: у контейнеров заголовков свой изолированный слой
        expect(winterCss).toMatch(/\.modal-header\s*\{\s*isolation:\s*isolate/);
        expect(winterCss).toMatch(/\.header-top,\s*html\[data-theme="winter"\] \.cart-dropdown-header\s*\{[^}]*isolation:\s*isolate/);
    });

    it('снеговик в пустых состояниях машет веточкой и имеет статичную версию без движения', () => {
        const themesDir = path.join(ROOT, 'public', 'themes');
        const animated = fs.readFileSync(path.join(themesDir, 'snowman.svg'), 'utf8');
        const still = fs.readFileSync(path.join(themesDir, 'snowman-still.svg'), 'utf8');
        // Пиксельная покадровая анимация руки (без поворотов, сетка пикселей не ломается)
        for (const pose of ['pR', 'pC', 'pA', 'pB']) {
            expect(animated).toMatch(new RegExp(`class="arm ${pose}"`));
            expect(animated).toMatch(new RegExp(`\\.${pose}\\{animation:${pose} 6s step-end`));
        }
        expect(animated).not.toMatch(/rotate\(|stroke=/);
        expect(animated).toContain('shape-rendering="crispEdges"');
        expect(animated).toContain('prefers-reduced-motion:reduce');
        expect(still).not.toMatch(/animation|@keyframes/);
        for (const svg of [animated, still]) {
            expect(svg).not.toMatch(/<script|on\w+=|href=/i);
            expect(Buffer.byteLength(svg)).toBeLessThan(8 * 1024);
        }
        expect(winterCss).toMatch(/\.catalog-empty-state::before,\s*html\[data-theme="winter"\] \.cart-empty-state::before\s*\{[^}]*snowman\.svg/);
        expect(winterCss).toMatch(/low-power-mode \.cart-empty-state::before\s*\{[^}]*snowman-still\.svg/);
        const cartUi = fs.readFileSync(path.join(ROOT, 'js', 'cart', 'cart-ui.js'), 'utf8');
        expect(cartUi).toContain('class="cart-empty-state"');
        expect(cartUi).toContain('class="cart-empty-icon"');
    });

    it('иней на карточках и снежная шапочка бейджа не перехватывают клики и лежат под бейджем/звездой', () => {
        const frost = winterCss.match(/\.item-card::before,\s*html\[data-theme="winter"\] \.item-card::after\s*\{([^}]*)\}/);
        expect(frost, 'frost rule').toBeTruthy();
        const frostBody = frost ? frost[1] : '';
        expect(frostBody).toMatch(/pointer-events:\s*none/);
        const z = Number((frostBody.match(/z-index:\s*(\d+)/) || [])[1]);
        expect(z).toBeLessThan(15);
        expect(fs.existsSync(path.join(ROOT, 'public', 'themes', 'frost-corner.svg'))).toBe(true);
        expect(winterCss).toMatch(/\.system-status-bar::before,\s*html\[data-theme="winter"\] \.system-status-bar::after\s*\{[^}]*pointer-events:\s*none/);
        for (const f of ['badge-snow-mid.svg', 'badge-snow-left.svg', 'badge-snow-right.svg']) {
            expect(fs.existsSync(path.join(ROOT, 'public', 'themes', f)), f).toBe(true);
            expect(winterCss).toContain(`/themes/${f}`);
        }
    });

    it('ранний скрипт применяет только разрешённую тему до отрисовки', () => {
        expect(earlyInit).toContain("localStorage.getItem('nisha_theme') === 'winter'");
        expect(earlyInit).toContain("setAttribute('blocking', 'render')");
        expect(earlyInit).toContain("'/themes/winter.css?v=12'");
    });
});

describe('Зима — сезонная тема (1 декабря — конец февраля)', () => {
    const prevDocument = globalThis.document;
    const prevStorage = globalThis.localStorage;
    /**
     * @param {Date} date
     * @param {string | null} [storedTheme]
     */
    const boot = async (date, storedTheme = null) => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(date);
        vi.resetModules();
        const dom = installFakeDom();
        if (storedTheme) dom.store.set('nisha_theme', storedTheme);
        const theme = await import('../js/core/theme.js');
        await new Promise((r) => setTimeout(r, 0));
        return { dom, theme };
    };
    beforeEach(() => () => {
        vi.useRealTimers();
        globalThis.document = prevDocument;
        globalThis.localStorage = prevStorage;
    });

    it('isWinterSeason: декабрь, январь, февраль — да; 1 марта и ноябрь — нет', async () => {
        const { theme } = await boot(new Date(2027, 0, 10));
        expect(theme.isWinterSeason(new Date(2026, 11, 1))).toBe(true);
        expect(theme.isWinterSeason(new Date(2027, 1, 28, 23, 59))).toBe(true);
        expect(theme.isWinterSeason(new Date(2028, 1, 29))).toBe(true);
        expect(theme.isWinterSeason(new Date(2027, 2, 1, 0, 0))).toBe(false);
        expect(theme.isWinterSeason(new Date(2026, 10, 30, 23, 59))).toBe(false);
        expect(theme.isWinterSeason(new Date(2027, 6, 1))).toBe(false);
    });

    it('вне сезона выбор «зимы» сохраняется, но показывается классика и строка «ТЕМА» скрыта', async () => {
        const { dom, theme } = await boot(new Date(2027, 3, 5), 'winter');
        expect(theme.getActiveTheme()).toBe('classic');
        expect(dom.store.get('nisha_theme')).toBe('winter');
        theme.syncThemeToggleUI(false);
        expect(dom.byId.profileThemeToggleBtn.row.style.display).toBe('none');
        expect(dom.byId.modalProfileThemeToggleBtn.row.style.display).toBe('none');
        await theme.cycleTheme();
        expect(globalThis.document.documentElement.hasAttribute('data-theme')).toBe(false);
        expect(dom.store.get('nisha_theme')).toBe('winter');
    });

    it('в сезоне сохранённая «зима» возвращается сама, строка «ТЕМА» видна', async () => {
        const { dom, theme } = await boot(new Date(2027, 11, 3), 'winter');
        await new Promise((r) => setTimeout(r, 0));
        expect(theme.getActiveTheme()).toBe('winter');
        expect(dom.byId.profileThemeToggleBtn.row.style.display).toBe('');
    });

    it('early-init, 404-theme и 404-init применяют зиму только в сезоне (как isWinterSeason)', () => {
        const season = /=== 11 \|\| \w+ === 0 \|\| \w+ === 1/;
        for (const f of ['early-init.js', '404-theme.js', '404-init.js']) {
            const src = fs.readFileSync(path.join(ROOT, 'public', f), 'utf8');
            expect(src, f).toMatch(season);
        }
    });
});

describe('Тема в аккаунте (user_metadata.preferred_theme, «свежий выбор побеждает»)', () => {
    const prevDocument = globalThis.document;
    const prevStorage = globalThis.localStorage;
    /** @type {any} */
    let theme;
    /** @type {ReturnType<typeof installFakeDom>} */
    let dom;
    /** @type {any} */
    let updateUser;
    /** @type {any} */
    let user;

    beforeEach(async () => {
        vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
        vi.setSystemTime(new Date(2027, 0, 20, 12, 0, 0));
        vi.resetModules();
        dom = installFakeDom();
        updateUser = vi.fn(() => Promise.resolve({ data: {}, error: null }));
        user = { id: 'u1', user_metadata: {} };
        /** @type {any} */ (globalThis).currentUser = user;
        /** @type {any} */ (globalThis)._supabase = { auth: { updateUser } };
        theme = await import('../js/core/theme.js');
        return () => {
            vi.useRealTimers();
            delete (/** @type {any} */ (globalThis)).currentUser;
            delete (/** @type {any} */ (globalThis))._supabase;
            globalThis.document = prevDocument;
            globalThis.localStorage = prevStorage;
        };
    });

    it('смена темы залогиненным сохраняется в аккаунт (одним запросом, с задержкой)', async () => {
        const first = theme.setTheme('winter');
        await vi.advanceTimersByTimeAsync(10);
        await first;
        await theme.setTheme('classic');
        await theme.setTheme('winter');
        await vi.advanceTimersByTimeAsync(1000);
        expect(updateUser).toHaveBeenCalledTimes(1);
        const payload = updateUser.mock.calls[0][0].data;
        expect(payload.preferred_theme).toBe('winter');
        expect(payload.preferred_theme_updated_at).toBeGreaterThan(0);
        expect(Number(dom.store.get('nisha_theme_updated_at'))).toBe(payload.preferred_theme_updated_at);
    });

    it('при входе на новом устройстве применяет тему из аккаунта и не шлёт её обратно', async () => {
        user.user_metadata = { preferred_theme: 'winter', preferred_theme_updated_at: Date.now() - 5000 };
        theme.syncThemeFromUser(user);
        await vi.advanceTimersByTimeAsync(3000);
        expect(globalThis.document.documentElement.getAttribute('data-theme')).toBe('winter');
        expect(dom.store.get('nisha_theme')).toBe('winter');
        expect(updateUser).not.toHaveBeenCalled();
    });

    it('более свежий выбор на устройстве не затирается старым из аккаунта — уходит в аккаунт', async () => {
        dom.store.set('nisha_theme', 'winter');
        dom.store.set('nisha_theme_updated_at', String(Date.now()));
        user.user_metadata = { preferred_theme: 'classic', preferred_theme_updated_at: Date.now() - 60000 };
        expect(theme.syncThemeFromUser(user)).toBe('winter');
        await vi.advanceTimersByTimeAsync(1000);
        expect(updateUser).toHaveBeenCalledWith({ data: { preferred_theme: 'winter', preferred_theme_updated_at: Number(dom.store.get('nisha_theme_updated_at')) } });
    });

    it('гость без выбора и пустой аккаунт — ничего не пишем', async () => {
        expect(theme.syncThemeFromUser(user)).toBeNull();
        await vi.advanceTimersByTimeAsync(1000);
        expect(updateUser).not.toHaveBeenCalled();
    });

    it('мусор в user_metadata игнорируется', async () => {
        user.user_metadata = { preferred_theme: '<img onerror=1>', preferred_theme_updated_at: Date.now() };
        expect(theme.syncThemeFromUser(user)).toBeNull();
        expect(globalThis.document.documentElement.hasAttribute('data-theme')).toBe(false);
    });

    it('профиль вызывает синхронизацию темы рядом с валютой', () => {
        const session = fs.readFileSync(path.join(ROOT, 'js', 'profile', 'profile-session.js'), 'utf8');
        expect(session).toMatch(/getGlobalFn\('syncCurrencyFromUser'\)[\s\S]{0,300}getGlobalFn\('syncThemeFromUser'\)/);
    });
});
