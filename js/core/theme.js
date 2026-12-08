// @ts-check
// ==========================================
// NISHA THEME SWITCHER — КЛАСИКА (терминал) / ЗИМА
// ==========================================
// Классическая тема — это текущий дизайн сайта без изменений.
// Зимняя тема подключается отдельным файлом /themes/winter.css только у тех, кто её выбрал
// (0 байт для остальных), а public/early-init.js применяет выбор ещё до первой отрисовки (без мигания).

import { hasAction, invokeAction, registerActions } from './action-registry.js';
import { getRuntimeSupabase, getRuntimeUser, tSafe } from './runtime-env.js';
import { syncWinterFx } from './winter-fx.js';

/** @typedef {'classic' | 'winter'} ThemeName */

export const THEME_STORAGE_KEY = 'nisha_theme';
export const THEME_UPDATED_AT_KEY = 'nisha_theme_updated_at';
const REMOTE_SYNC_DEBOUNCE_MS = 700;

/**
 * Зимняя тема сезонная: с 1 декабря до конца февраля (по местному времени устройства).
 * Вне сезона сайт показывает классику, а выбор «зимы» сохраняется и сам вернётся следующей зимой.
 * Та же проверка продублирована в public/early-init.js, 404-init.js и 404-theme.js (до первой отрисовки).
 * @param {Date} [date]
 * @returns {boolean}
 */
export function isWinterSeason(date = new Date()) {
    const month = date.getMonth();
    return month === 11 || month === 0 || month === 1;
}

/**
 * Тема, которую реально показываем для выбора пользователя (зима вне сезона → классика).
 * @param {ThemeName} name
 * @param {Date} [date]
 * @returns {ThemeName}
 */
export function resolveEffectiveTheme(name, date = new Date()) {
    return name === 'winter' && !isWinterSeason(date) ? 'classic' : name;
}
/** @type {readonly ThemeName[]} */
export const THEME_ORDER = Object.freeze(/** @type {ThemeName[]} */ (['classic', 'winter']));

// Пиксельные иконки на одной сетке 9×9: одинаковый размер и точный центр в любом браузере
// (символ ❄ брался из шрифта эмодзи с другими метриками и «съезжал»). Цвет — currentColor кнопки.
const GLYPH_SVG_OPEN = '<svg class="theme-glyph-svg" viewBox="0 0 9 9" width="1em" height="1em" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true" focusable="false"><path d="';
const GLYPH_SVG_CLOSE = '"/></svg>';
export const THEME_GLYPH_SVG = Object.freeze({
    // Ретро-монитор с приглашением >_ (симметричный — ровно по центру)
    classic: `${GLYPH_SVG_OPEN}M0 0h9v1H0zM0 1h1v5H0zM8 1h1v5H8zM0 6h9v1H0zM2 2h1v1H2zM3 3h1v1H3zM2 4h1v1H2zM4 4h2v1H4zM4 7h1v1H4zM2 8h5v1H2z${GLYPH_SVG_CLOSE}`,
    // Пиксельная снежинка
    winter: `${GLYPH_SVG_OPEN}M4 0h1v9H4zM0 4h9v1H0zM1 1h1v1H1zM2 2h1v1H2zM3 3h1v1H3zM5 3h1v1H5zM6 2h1v1H6zM7 1h1v1H7zM1 7h1v1H1zM2 6h1v1H2zM3 5h1v1H3zM5 5h1v1H5zM6 6h1v1H6zM7 7h1v1H7z${GLYPH_SVG_CLOSE}`
});

/** @type {Record<ThemeName, { i18nKey: string, fallback: string, themeColor: string, stylesheet: string | null }>} */
const THEME_META = {
    classic: { i18nKey: 'profile.theme_classic', fallback: 'КЛАСИКА', themeColor: '#000a1a', stylesheet: null },
    winter: { i18nKey: 'profile.theme_winter', fallback: 'ЗИМА', themeColor: '#2a1b33', stylesheet: '/themes/winter.css?v=12' }
};

const THEME_LINK_ID = 'nishaThemeStylesheet';
const TOGGLE_IDS = ['profileThemeToggleBtn', 'modalProfileThemeToggleBtn'];

/**
 * @param {unknown} value
 * @returns {ThemeName | null}
 */
export function parseThemeName(value) {
    const clean = String(value || '').trim().toLowerCase();
    return (THEME_ORDER).includes(/** @type {ThemeName} */ (clean)) ? /** @type {ThemeName} */ (clean) : null;
}

/** @returns {ThemeName} */
function readStoredTheme() {
    try {
        if (typeof localStorage !== 'undefined') {
            return parseThemeName(localStorage.getItem(THEME_STORAGE_KEY)) || 'classic';
        }
    } catch {}
    return 'classic';
}

/** @returns {number} */
function readStoredThemeUpdatedAt() {
    try {
        if (typeof localStorage !== 'undefined') return Number(localStorage.getItem(THEME_UPDATED_AT_KEY)) || 0;
    } catch {}
    return 0;
}

/**
 * Выбор пользователя на этом устройстве или null, если он тему ни разу не выбирал.
 * @returns {ThemeName | null}
 */
function readLocalThemeChoice() {
    try {
        if (typeof localStorage === 'undefined') return null;
        const stored = parseThemeName(localStorage.getItem(THEME_STORAGE_KEY));
        if (stored) return stored;
        return readStoredThemeUpdatedAt() > 0 ? 'classic' : null;
    } catch {}
    return null;
}

/**
 * @param {ThemeName} name
 * @param {number} [updatedAt]
 */
function writeStoredTheme(name, updatedAt) {
    try {
        if (typeof localStorage === 'undefined') return;
        // Классика — без ключа темы: early-init.js тогда вообще не трогает отрисовку
        if (name === 'classic') localStorage.removeItem(THEME_STORAGE_KEY);
        else localStorage.setItem(THEME_STORAGE_KEY, name);
        if (updatedAt) localStorage.setItem(THEME_UPDATED_AT_KEY, String(updatedAt));
    } catch {}
}

/** @returns {ThemeName} */
export function getActiveTheme() {
    if (typeof document !== 'undefined' && document.documentElement) {
        const fromDom = parseThemeName(document.documentElement.getAttribute('data-theme'));
        if (fromDom) return fromDom;
    }
    return resolveEffectiveTheme(readStoredTheme());
}

/** @type {ReturnType<typeof setTimeout> | null} */
let _remoteThemeSyncTimer = null;

/**
 * Отложенно сохраняет выбранную тему в Supabase `user_metadata` (как валюту):
 * после входа на другом устройстве / в Telegram тема подтягивается сама.
 * Гостям — только localStorage.
 * @param {ThemeName} name
 * @param {number} updatedAt
 */
function syncThemeToAccount(name, updatedAt) {
    const activeUser = /** @type {any} */ (getRuntimeUser());
    if (!activeUser || typeof activeUser !== 'object') return;
    if (!activeUser.user_metadata || typeof activeUser.user_metadata !== 'object') activeUser.user_metadata = {};
    activeUser.user_metadata.preferred_theme = name;
    activeUser.user_metadata.preferred_theme_updated_at = updatedAt;

    const sb = /** @type {any} */ (getRuntimeSupabase());
    if (!sb || !sb.auth || typeof sb.auth.updateUser !== 'function') return;
    if (_remoteThemeSyncTimer !== null) clearTimeout(_remoteThemeSyncTimer);
    _remoteThemeSyncTimer = setTimeout(() => {
        _remoteThemeSyncTimer = null;
        try {
            Promise.resolve(sb.auth.updateUser({
                data: { preferred_theme: name, preferred_theme_updated_at: updatedAt }
            })).catch(() => {});
        } catch {}
    }, REMOTE_SYNC_DEBOUNCE_MS);
}

/** @param {ThemeName} name */
function getThemeLabel(name) {
    const meta = THEME_META[name];
    return String(tSafe(meta.i18nKey, meta.fallback) || meta.fallback);
}

/**
 * Подключает CSS темы и ждёт его загрузки, чтобы переключение было без «полуперекрашенного» кадра.
 * @param {ThemeName} name
 * @returns {Promise<void>}
 */
function ensureThemeStylesheet(name) {
    if (typeof document === 'undefined' || !document.head) return Promise.resolve();
    const href = THEME_META[name].stylesheet;
    const existing = /** @type {HTMLLinkElement | null} */ (document.getElementById(THEME_LINK_ID));
    if (!href) return Promise.resolve();
    if (existing && existing.getAttribute('href') === href) {
        return existing.sheet ? Promise.resolve() : new Promise((resolve) => {
            existing.addEventListener('load', () => resolve(), { once: true });
            existing.addEventListener('error', () => resolve(), { once: true });
            setTimeout(resolve, 2500);
        });
    }
    return new Promise((resolve) => {
        const link = existing || document.createElement('link');
        link.id = THEME_LINK_ID;
        link.rel = 'stylesheet';
        link.addEventListener('load', () => resolve(), { once: true });
        link.addEventListener('error', () => resolve(), { once: true });
        link.href = href;
        if (!existing) document.head.appendChild(link);
        setTimeout(resolve, 2500);
    });
}

/** @param {ThemeName} name */
function applyThemeColorMeta(name) {
    if (typeof document === 'undefined') return;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', THEME_META[name].themeColor);
}

/**
 * Обновляет переключатели «ТЕМА» в сайдбаре и модальном профиле.
 * @param {boolean} [animate]
 */
export function syncThemeToggleUI(animate = false) {
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
    const name = getActiveTheme();
    const label = getThemeLabel(name);
    const aria = `${String(tSafe('profile.theme_label', 'ТЕМА:')).replace(/:\s*$/, '')}: ${label}`;
    const inSeason = isWinterSeason();
    TOGGLE_IDS.forEach((id) => {
        const btn = document.getElementById(id);
        if (!btn) return;
        // Вне зимнего сезона выбирать нечего — прячем строку «ТЕМА:» целиком
        const row = typeof btn.closest === 'function' ? /** @type {HTMLElement | null} */ (btn.closest('.profile-sfx-row')) : null;
        if (row && row.style) row.style.display = inSeason ? '' : 'none';
        THEME_ORDER.forEach((t) => btn.classList.toggle(`is-${t}`, t === name));
        if (animate) {
            btn.classList.remove('is-switching');
            void btn.offsetWidth;
            btn.classList.add('is-switching');
            setTimeout(() => btn.classList.remove('is-switching'), 300);
        }
        btn.setAttribute('data-theme-name', name);
        btn.setAttribute('aria-label', aria);
        btn.setAttribute('title', aria);
        const glyph = btn.querySelector('.theme-glyph');
        if (glyph && glyph.getAttribute('data-glyph') !== name) {
            // Статичная доверенная разметка из констант модуля (без пользовательских данных)
            glyph.innerHTML = THEME_GLYPH_SVG[name];
            glyph.setAttribute('data-glyph', name);
        }
    });
}

/**
 * Эффекты зимы (ночь, снежный след курсора) — декоративные: их сбой никогда не ломает смену темы.
 * @param {ThemeName} name
 */
function safeSyncWinterFx(name) {
    try { syncWinterFx(name); } catch {}
}

/**
 * Применяет тему: сначала грузит её CSS, затем одним кадром переключает атрибут <html data-theme>.
 * @param {unknown} rawName
 * persist — запомнить выбор на устройстве; syncRemote — сохранить в аккаунт (по умолчанию да).
 * Вне сезона выбор «зимы» сохраняется, но показывается классика.
 * @param {{ persist?: boolean, animate?: boolean, syncRemote?: boolean, updatedAt?: number }} [opts]
 * @returns {Promise<ThemeName>}
 */
export async function setTheme(rawName, opts = {}) {
    const chosen = parseThemeName(rawName) || 'classic';
    const name = resolveEffectiveTheme(chosen);
    const { persist = true, animate = false, syncRemote = true } = opts;
    await ensureThemeStylesheet(name);
    if (typeof document !== 'undefined' && document.documentElement) {
        if (name === 'classic') document.documentElement.removeAttribute('data-theme');
        else document.documentElement.setAttribute('data-theme', name);
    }
    applyThemeColorMeta(name);
    if (persist) {
        const updatedAt = Number(opts.updatedAt) > 0 ? Number(opts.updatedAt) : Date.now();
        writeStoredTheme(chosen, updatedAt);
        if (syncRemote) syncThemeToAccount(chosen, updatedAt);
    }
    syncThemeToggleUI(animate);
    safeSyncWinterFx(name);
    return name;
}

/**
 * Синхронизирует тему между устройством и аккаунтом при входе / проверке сессии.
 * Last-Write-Wins по времени выбора, как у валюты: более свежий выбор никогда не затирается.
 * @param {any} user
 * @returns {ThemeName | null}
 */
export function syncThemeFromUser(user) {
    const meta = user && typeof user === 'object' && user.user_metadata && typeof user.user_metadata === 'object' ? user.user_metadata : null;
    const remote = meta ? parseThemeName(meta.preferred_theme) : null;
    const remoteAt = meta ? Number(meta.preferred_theme_updated_at) || 0 : 0;
    const local = readLocalThemeChoice();
    const localAt = readStoredThemeUpdatedAt();

    if (remote && (!local || remoteAt > localAt)) {
        const effectiveAt = remoteAt || Date.now();
        if (remote !== local || resolveEffectiveTheme(remote) !== getActiveTheme()) {
            setTheme(remote, { persist: true, syncRemote: false, updatedAt: effectiveAt }).catch(() => {});
        } else {
            writeStoredTheme(remote, effectiveAt);
        }
        return remote;
    }
    // Свежее на этом устройстве (или в аккаунте ещё пусто) — отправляем в аккаунт
    if (local && (local !== remote || localAt > remoteAt)) {
        syncThemeToAccount(local, localAt || Date.now());
    }
    return local || remote;
}

/**
 * Циклически переключает тему по клику: КЛАСИКА (курсор ▮) → ЗИМА (пиксельная снежинка) → КЛАСИКА.
 * Вне зимнего сезона переключать нечего (строка «ТЕМА:» скрыта).
 * @returns {Promise<ThemeName>}
 */
export function cycleTheme() {
    if (!isWinterSeason()) return Promise.resolve(getActiveTheme());
    const current = getActiveTheme();
    const idx = THEME_ORDER.indexOf(current);
    const next = THEME_ORDER[(idx + 1) % THEME_ORDER.length];
    invokeAction('playSound', 'menu', { kind: 'ui' });
    const result = setTheme(next, { animate: true });
    result.then((applied) => {
        // Компактный тост того же размера, что и при смене валюты/языка/звука
        if (hasAction('showThemeToast')) {
            invokeAction('showThemeToast', applied, getThemeLabel(applied));
        } else {
            invokeAction('showToast', `${String(tSafe('profile.theme_label', 'ТЕМА:')).replace(/:\s*$/, '')}: ${getThemeLabel(applied)}`, 'info');
        }
    }).catch(() => {});
    return result;
}

// Синхронизация UI при загрузке, смене языка и между вкладками
if (typeof document !== 'undefined') {
    const bootThemeUI = () => {
        const effective = resolveEffectiveTheme(readStoredTheme());
        if (getActiveTheme() !== effective) {
            // Расхождение (например, сезон закончился, а страница пришла из старого кэша) — без записи в хранилище
            setTheme(effective, { persist: false }).catch(() => {});
        } else {
            applyThemeColorMeta(getActiveTheme());
            syncThemeToggleUI(false);
            safeSyncWinterFx(getActiveTheme());
        }
        try {
            const i18n = typeof window !== 'undefined' ? /** @type {any} */ (window).i18next : null;
            if (i18n && typeof i18n.on === 'function') i18n.on('languageChanged', () => syncThemeToggleUI(false));
        } catch {}
    };
    if (document.readyState === 'loading' && typeof document.addEventListener === 'function') {
        document.addEventListener('DOMContentLoaded', bootThemeUI);
    } else {
        bootThemeUI();
    }
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('storage', (ev) => {
        if (ev && ev.key === THEME_STORAGE_KEY) {
            setTheme(parseThemeName(ev.newValue) || 'classic', { persist: false }).catch(() => {});
        }
    });
    const w = /** @type {any} */ (window);
    w.cycleTheme = cycleTheme;
    w.setTheme = setTheme;
    w.getActiveTheme = getActiveTheme;
    w.syncThemeToggleUI = syncThemeToggleUI;
    w.syncThemeFromUser = syncThemeFromUser;
}

registerActions({ cycleTheme, setTheme, getActiveTheme, syncThemeToggleUI, syncThemeFromUser });
