// @ts-check
// ==========================================
// NISHA CATALOG — «Вид»: плитка или таблица (как «Таблица» в Проводнике Win95). Только ПК.
// ==========================================
// Переключатель стоит в строке сортировки перед «Сортировка:». Таблица — это те же карточки
// (клик, избранное, корзина, страницы работают как обычно), только разложенные строками:
// css/lazy-catalog-view.css (ленивый файл, основной CSS не растёт).
// Выбор запоминается; на телефоне и узком окне всегда плитка.

import { hasAction, invokeAction, onAppEvent } from '../core/action-registry.js';
import { tSafe } from '../core/runtime-env.js';

export const CATALOG_VIEW_KEY = 'nisha_catalog_view';
export const LIST_VIEW_CLASS = 'is-list-view';
/** Ширина, с которой каталог считается ПК (как в catalog-pagination: > 900px) */
const DESKTOP_QUERY = '(hover: hover) and (pointer: fine) and (min-width: 901px)';
const SVG_NS = 'http://www.w3.org/2000/svg';
/** Пиксельные значки 12×12 */
const ICONS = {
    grid: 'M1 1h4v4H1zM7 1h4v4H7zM1 7h4v4H1zM7 7h4v4H7z',
    list: 'M1 1h2v2H1zM4 1h7v2H4zM1 5h2v2H1zM4 5h7v2H4zM1 9h2v2H1zM4 9h7v2H4z'
};

/**
 * @param {unknown} value
 * @returns {'grid'|'list'}
 */
export function normalizeCatalogView(value) {
    return value === 'list' ? 'list' : 'grid';
}

/** @returns {'grid'|'list'} */
export function readCatalogView() {
    try {
        return normalizeCatalogView(typeof localStorage !== 'undefined' ? localStorage.getItem(CATALOG_VIEW_KEY) : null);
    } catch {
        return 'grid';
    }
}

/** @param {'grid'|'list'} view */
export function saveCatalogView(view) {
    try {
        if (typeof localStorage !== 'undefined') localStorage.setItem(CATALOG_VIEW_KEY, normalizeCatalogView(view));
    } catch {}
}

function isDesktop() {
    try {
        return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(DESKTOP_QUERY).matches;
    } catch {
        return false;
    }
}

function prefersReducedMotion() {
    try {
        return window.matchMedia('(prefers-reduced-motion: reduce)').matches
            || document.documentElement.classList.contains('low-power-mode');
    } catch {
        return true;
    }
}

/** @param {'grid'|'list'} kind */
function makeIcon(kind) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 12 12');
    svg.setAttribute('width', '12');
    svg.setAttribute('height', '12');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.setAttribute('shape-rendering', 'crispEdges');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', ICONS[kind]);
    path.setAttribute('fill', 'currentColor');
    svg.appendChild(path);
    return svg;
}

/**
 * @param {string} key
 * @param {string} fallback
 */
function textEl(key, fallback, className = '') {
    const span = document.createElement('span');
    if (className) span.className = className;
    span.setAttribute('data-i18n', key);
    span.textContent = tSafe(key, fallback);
    return span;
}

/** @type {HTMLElement | null} */ let switchEl = null;
/** @type {HTMLElement | null} */ let headEl = null;
/** @type {'grid'|'list'} */ let currentView = 'grid';
let started = false;

/** Переводит подсказки кнопок и шапки (тексты с data-i18n переводит сам i18n). */
function translateTitles() {
    if (!switchEl) return;
    for (const btn of /** @type {NodeListOf<HTMLButtonElement>} */ (switchEl.querySelectorAll('.view-btn'))) {
        const label = btn.dataset.view === 'list'
            ? tSafe('sort.view_list', 'Таблица')
            : tSafe('sort.view_grid', 'Плитка');
        btn.title = label;
        btn.setAttribute('aria-label', label);
    }
    switchEl.setAttribute('aria-label', tSafe('sort.view', 'Вид:').replace(/:\s*$/, ''));
    const priceBtn = headEl && headEl.querySelector('.lv-sort-price');
    if (priceBtn) priceBtn.setAttribute('title', tSafe('sort.cheap', 'Дешевые'));
    const favCol = headEl && headEl.querySelector('.lv-col-fav');
    if (favCol) favCol.setAttribute('title', tSafe('grid.col_fav_full', 'Избранное'));
}

function buildSwitch() {
    const wrap = document.createElement('span');
    wrap.className = 'view-switch';
    wrap.setAttribute('role', 'group');
    wrap.appendChild(textEl('sort.view', 'Вид:', 'view-switch-label'));
    for (const view of /** @type {Array<'grid'|'list'>} */ (['grid', 'list'])) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'view-btn';
        btn.dataset.view = view;
        btn.appendChild(makeIcon(view));
        btn.addEventListener('click', () => setCatalogView(view, { animate: true }));
        wrap.appendChild(btn);
    }
    const sep = document.createElement('span');
    sep.className = 'view-switch-sep';
    sep.setAttribute('aria-hidden', 'true');
    sep.textContent = '|';
    wrap.appendChild(sep);
    return wrap;
}

/** Шапка таблицы, как у «Проводника»: колонки — выпуклые серые кнопки; «Цена» сортирует. */
function buildHead() {
    const head = document.createElement('div');
    head.className = 'list-view-head';
    head.setAttribute('aria-hidden', 'true');
    head.appendChild(textEl('grid.col_photo', 'Фото'));
    head.appendChild(textEl('grid.col_name', 'Название'));
    head.appendChild(textEl('grid.col_size', 'Размер'));
    head.appendChild(textEl('grid.col_condition', 'Состояние'));
    const price = document.createElement('button');
    price.type = 'button';
    price.tabIndex = -1;
    price.className = 'lv-sort-price';
    price.appendChild(textEl('grid.col_price', 'Цена'));
    const arrow = document.createElement('span');
    arrow.className = 'lv-sort-arrow';
    price.appendChild(arrow);
    price.addEventListener('click', () => {
        const cheap = document.getElementById('sort-cheap');
        const isCheap = !!(cheap && cheap.classList.contains('active-sort'));
        const target = document.getElementById(isCheap ? 'sort-new' : 'sort-cheap');
        if (target) target.click(); // та же сортировка, что и ссылками «Новые | Дешевые»
    });
    head.appendChild(price);
    head.appendChild(textEl('grid.col_cart', 'Корзина'));
    // Узкая колонка со звездой — сокращение, полное слово в подсказке
    head.appendChild(textEl('grid.col_fav', 'Изб.', 'lv-col-fav'));
    return head;
}

/** Стрелка у «Цены» показывает, включена ли сортировка «Дешевые». */
function syncPriceArrow() {
    const cheap = document.getElementById('sort-cheap');
    if (headEl) headEl.classList.toggle('is-sorted-cheap', !!(cheap && cheap.classList.contains('active-sort')));
}

/** Применяет вид без анимации (с учётом ширины окна). */
function applyView() {
    const grid = document.getElementById('itemsGrid');
    const desktop = isDesktop();
    const list = desktop && currentView === 'list';
    if (grid) grid.classList.toggle(LIST_VIEW_CLASS, list);
    if (!list && kbdRow) setKbdRow(null);
    if (headEl) headEl.hidden = !list;
    if (switchEl) {
        switchEl.hidden = !desktop;
        for (const btn of /** @type {NodeListOf<HTMLButtonElement>} */ (switchEl.querySelectorAll('.view-btn'))) {
            btn.setAttribute('aria-pressed', String(btn.dataset.view === currentView));
        }
    }
    syncPriceArrow();
}

/**
 * Переключает вид каталога.
 * @param {'grid'|'list'} view
 * @param {{ animate?: boolean }} [opts]
 */
export function setCatalogView(view, opts = {}) {
    const next = normalizeCatalogView(view);
    if (next === currentView && started) { applyView(); return; }
    currentView = next;
    saveCatalogView(next);
    if (opts.animate && hasAction('playSound')) invokeAction('playSound', 'menu', { kind: 'ui' });
    const doc = /** @type {any} */ (document);
    // Карточки уже с view-transition-name — браузер сам «перетекает» из плитки в строки
    if (opts.animate && typeof doc.startViewTransition === 'function' && !prefersReducedMotion()) {
        try { doc.startViewTransition(applyView); return; } catch {}
    }
    applyView();
}

// ---------- Клавиатура в таблице: ↑/↓ — выбор строки, Enter — открыть товар ----------
export const KBD_ACTIVE_CLASS = 'is-kbd-active';
/** @type {HTMLElement | null} */ let kbdRow = null;
/** id последнего выбранного товара: строка может перерисоваться (окно товара, обновление каталога) */
/** @type {string | null} */ let kbdItemId = null;

/** Текущая строка: та же, что была, или перерисованная строка того же товара. */
function resolveKbdRow(/** @type {HTMLElement[]} */ rows) {
    if (kbdRow && kbdRow.isConnected && rows.includes(kbdRow)) return kbdRow;
    if (!kbdItemId) return null;
    return rows.find((r) => r.getAttribute('data-id') === kbdItemId) || null;
}

/** Строки таблицы, которые можно выбрать (без скелетонов). */
function listRows() {
    const grid = document.getElementById('itemsGrid');
    if (!grid || !grid.classList.contains(LIST_VIEW_CLASS)) return [];
    return /** @type {HTMLElement[]} */ ([...grid.querySelectorAll(':scope > .item-card[data-id]:not(.skeleton-card)')]);
}

/** @param {HTMLElement | null} row @param {boolean} [scroll] */
function setKbdRow(row, scroll = false) {
    if (kbdRow && kbdRow !== row) kbdRow.classList.remove(KBD_ACTIVE_CLASS);
    kbdRow = row;
    if (!row) { kbdItemId = null; return; }
    kbdItemId = row.getAttribute('data-id');
    row.classList.add(KBD_ACTIVE_CLASS);
    if (scroll) {
        // Шапка таблицы липкая — оставляем под ней место, чтобы строка не пряталась
        row.style.scrollMarginTop = '110px';
        row.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    }
}

/** Клавиши не перехватываем, если человек печатает или открыто окно/панель. */
function isKeyboardBusy(/** @type {KeyboardEvent} */ e) {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return true;
    const el = /** @type {HTMLElement | null} */ (document.activeElement);
    if (el && (el.isContentEditable || /^(?:INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return true;
    if (document.body && document.body.style.overflow === 'hidden') return true;
    return Boolean(document.querySelector('.modal-overlay.is-open, .modal-overlay.closing, dialog[open]'));
}

/** @param {KeyboardEvent} e */
export function handleListKeydown(e) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Enter') return;
    if (currentView !== 'list' || !isDesktop() || isKeyboardBusy(e)) return;
    const rows = listRows();
    if (!rows.length) return;
    const current = resolveKbdRow(rows);
    const idx = current ? rows.indexOf(current) : -1;
    if (e.key === 'Enter') {
        // Enter работает только когда строка уже выбрана стрелками (иначе не мешаем кнопкам и ссылкам)
        if (idx === -1) return;
        const focused = document.activeElement;
        if (focused && focused !== document.body && focused.closest && focused.closest('button, a, [role="button"]')) return;
        e.preventDefault();
        const title = /** @type {HTMLElement | null} */ (rows[idx].querySelector('.item-title'));
        (title || rows[idx]).click(); // тот же путь, что и клик мышью: откроется окно товара
        return;
    }
    e.preventDefault();
    // Пока ходим стрелками, рамка «наведения» под неподвижной мышью не мешает (снимается при движении мыши)
    const grid = document.getElementById('itemsGrid');
    if (grid) grid.classList.add('is-kbd-nav');
    let next;
    if (idx === -1) {
        // Первое нажатие — первая строка, видимая на экране
        next = rows.find((r) => r.getBoundingClientRect().bottom > 120) || rows[0];
    } else {
        next = rows[Math.min(rows.length - 1, Math.max(0, idx + (e.key === 'ArrowDown' ? 1 : -1)))];
    }
    setKbdRow(next, true);
}

/** После закрытия окна товара снова подсвечиваем строку, с которой его открыли, — стрелки идут дальше от неё. */
function restoreKbdRowAfterModal() {
    if (currentView !== 'list' || !kbdItemId) return;
    const row = resolveKbdRow(listRows());
    if (!row) return;
    const grid = document.getElementById('itemsGrid');
    if (grid) grid.classList.add('is-kbd-nav');
    setKbdRow(row);
}

/** Мышь над строкой — стрелки продолжают с неё. Ушла мышь — рамку снимаем, но строку помним. */
function bindListKeyboard(/** @type {HTMLElement} */ grid) {
    document.addEventListener('keydown', handleListKeydown);
    grid.addEventListener('mousemove', (e) => {
        if (currentView !== 'list') return;
        grid.classList.remove('is-kbd-nav');
        const row = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('.item-card[data-id]'));
        if (row && row !== kbdRow && !row.classList.contains('skeleton-card')) setKbdRow(row);
    });
    grid.addEventListener('mouseleave', () => {
        if (kbdRow && !grid.classList.contains('is-kbd-nav')) kbdRow.classList.remove(KBD_ACTIVE_CLASS);
    });
    const modal = document.getElementById('productModal');
    if (modal && typeof MutationObserver === 'function') {
        let wasOpen = modal.classList.contains('is-open');
        new MutationObserver(() => {
            const open = modal.classList.contains('is-open');
            if (wasOpen && !open) restoreKbdRowAfterModal();
            wasOpen = open;
        }).observe(modal, { attributes: true, attributeFilter: ['class'] });
    }
}

/** Ставит переключатель «Вид» перед сортировкой (вызывается из app.js). */
export function initCatalogView() {
    if (started || typeof document === 'undefined') return;
    const sortLabel = document.querySelector('.sorting [data-i18n="sort.sorting"]');
    const sortGroup = sortLabel && sortLabel.parentElement;
    const grid = document.getElementById('itemsGrid');
    if (!sortGroup || !grid) return;
    started = true;
    currentView = readCatalogView();
    import('../../css/lazy-catalog-view.css').catch(() => {}).then(() => {
        switchEl = buildSwitch();
        sortGroup.insertBefore(switchEl, sortGroup.firstChild);
        headEl = buildHead();
        grid.before(headEl);
        translateTitles();
        applyView();
        const cheap = document.getElementById('sort-cheap');
        if (cheap && typeof MutationObserver === 'function') {
            new MutationObserver(syncPriceArrow).observe(cheap, { attributes: true, attributeFilter: ['class'] });
        }
        try {
            const mq = window.matchMedia(DESKTOP_QUERY);
            if (typeof mq.addEventListener === 'function') mq.addEventListener('change', applyView);
        } catch {}
        onAppEvent('nisha:language-changed', translateTitles);
        bindListKeyboard(grid);
    });
    // ← и → вместе в ленте — зум фото без захода в карточку (отдельный маленький модуль)
    import('./feed-zoom.js').then((m) => m.initFeedZoom()).catch(() => {});
}
