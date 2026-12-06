// @ts-check
// ==========================================
// NISHA CATALOG — МОДУЛЬ ЗАМЕРОВ И ТУЛТИПОВ (ПК)
// ==========================================

import { getCurrentSiteLang } from './catalog-state.js';
import { invokeAction, registerActions } from '../core/action-registry.js';
import { positionAtCursor, cancelCursorPosition } from '../core/floating-ui.js';
import {
    formatMeasurementLine,
    normalizeMeasurementUnits
} from '../core/measurements-core.js';

export { normalizeMeasurementUnits };

/**
 * Форматирует и переводит отдельную строку замера.
 * @param {string} str
 * @param {'ua'|'ru'|'en'} [lang]
 * @returns {string}
 */
export function formatMeasurementItem(str, lang) {
    return formatMeasurementLine(str, lang || getCurrentSiteLang());
}

/**
 * Извлекает список замеров товара из описания/размера с кэшированием по языку.
 * @param {any} item
 * @param {'ua'|'ru'|'en'} [customLang]
 * @returns {string[]}
 */
export function extractItemMeasurements(item, customLang) {
    if (!item) return [];
    const lang = customLang || getCurrentSiteLang();
    let text = (item.description || '').trim();
    if (!text && item.size) {
        text = String(item.size).trim();
    }
    if (!text) {
        if (!item._measCache) item._measCache = {};
        item._measCache[lang] = [];
        return [];
    }

    // Невидимые символы (word joiner и т.п. из Telegram) мешают распознать «Талия38»
    text = text.replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '');
    // Точка в конце предложения перед заглавной буквой — новая строка («24 см.Вещь соответствует…»)
    text = text.replace(/\.\s*(?=[А-ЯЁІЇЄҐA-Z])/g, '\n');

    // Предобработка: разбиваем слитные замеры, записанные в одну строку, но не рвём обратный порядок ("28.5 см стелька")
    const kwSplitRegex = /(\d+(?:[\.,]\d+)?\s*(?:см|cm|с|c|мм|mm)?)(?:\s*[,;•|/\-–—]+\s*|\s+)((?:(?:довжина|длин+а)\s+р[ууы]кав[аеу]?(?:\s*(?:від|от)?\s*плеч[аея])?|(?:довжина|длин+а)\s+р[ууы]кав[аеу]?(?:\s*(?:від|от)?\s*(?:ши[їи]|горл[ае]|ворот[ае]|комір[ае]))?|(?:довжина|длин+а)\s*(?:по\s*спин[іе]|спин[иы])|(?:довжина|длин+а)\s*замк[аи]|(?:довжина|длин+а)\s*штанин[иы]|(?:загальн[ао]|общ[ая]|полн[ая])\s+(?:довжина|длин+а)|(?:обхват|об['’]?єм|об[ъь]ем)\s*(?:[ув]\s*)?(?:груд[еиейяі]+|тал[иі][їие]+|стегон|б[её]дер|пояс[ау]?)|полупояс|півпояс|напівпояс|ляха|ляжк[аи]|ляшк[аи]|колен[оа]|колін[оа]|(?:обхват\s+)?зап['’]?[яє]ст[ья][яь]?|довжина|длин+а|плеч[иіея]?|груд[иіеяь]|підмишк[иае]|подмышк[иае]|пахи|подмыхи|пог|пот|поб|напівобхват|полуобхват|обхват|р[ууы]кав[аеу]?|тал[иі][яеєїі]|пояс|стегн[ао]|бедр[ао]|штанин[аы]|вихід|выход|посадк[аи]|кроков|шагов|внутр[іе]шн|устілк[аи]|стельк[аи]|висот[аы]|высот[аы]|ширин[аы]|замок|блискавк|манжет|комір|ворот|воротник|пах)(?![а-яёa-zієїґ]))/gi;
    const splitInlineMeasurements = (/** @type {string} */ input) => input.replace(kwSplitRegex, (/** @type {string} */ full, /** @type {string} */ num, /** @type {string} */ kw, /** @type {number} */ offset, /** @type {string} */ wholeStr) => {
        const before = wholeStr.slice(0, offset);
        const clauseStart = Math.max(
            before.lastIndexOf('\n'),
            before.lastIndexOf(','),
            before.lastIndexOf(';'),
            before.lastIndexOf('•'),
            before.lastIndexOf('|')
        );
        const clausePrefix = before.slice(clauseStart + 1);
        return /[а-яёa-zієїґ]/i.test(clausePrefix) ? `${num}\n${kw}` : full;
    });
    text = splitInlineMeasurements(text);

    let lines = [];
    const kwRegex = /(?:выход\s+штанины|вихід\s+штанини|довжина\s+замк[аи]|длина\s+замка|довжина\s+рукава|длина\s+рукава|полуобхват\s+груд[еиейяі]|(?:обхват|об['’]?єм|об[ъь]ем)\s*(?:[ув]\s*)?(?:груд[еиейяі]+|тал[иі][їие]+|стегон|б[её]дер|пояс[ау]?)|груд[иеяьі]\s+повністю|грудь\s+полностью|довжина|длин+а|р[ууы]кав|плеч[иіея]|груд[иіеяь]|подмышк[иае]|підмишк[иае]|пахи|подмыхи|полуобхват|напівобхват|обхват|пог|пот|поб|стелька|устілка|пояс|вихід|выход|штанина|бедра|стегна|тал[иі][яеєїі]|висота|высота|ширина|замок|блискавк|посадка|кроковий|шаговый|внутр[іе]шн|манжет|ворот|комір|шов|пах|ляха|ляжк|ляшк|колен|колін|запяст|зап['’]ястя)/i;
    // Замеры в скобках после фразы: «…непомітно (довжина-70 см, …)» — скобку превращаем в перенос строки
    text = text.replace(new RegExp(`\\(\\s*(?=(?:${kwRegex.source})[\\s\\-–—:]*\\d)`, 'gi'), '\n');
    const measureLinePattern = /^[\-\–—\•\*\s]*[а-яёa-zієїґ\s\(\)\/]{2,35}[\s\-–—:]+\d{1,3}(?:[\.,]\d+)?\s*(?:см|mm|мм|с|c)?$/i;
    const isStopLine = (/** @type {string} */ str) => /^(?:стан|состояние|дефект|дефекти|нюанс|контакт|тг|tg|ціна|цена|город|місто|доставка|отправка|відправка|размер|розмір)[:\s]|(?:\d+\s*\/\s*\d+)|(?:грн|uah|\$|€|t\.me|\@)/i.test(str);
    // Пункты делим по , ; • | и « / », но запятая внутри числа («19,5») не делит
    const ITEM_SEP_RE = /,(?!\d)|[;•|]|\s+\/\s+/;
    // «Розмер 38», «сайз: 39» — это размер, а не замер
    const isSizeLabel = (/** @type {string} */ str) => /^[\s\-–—•*]*(?:размер|розмер|розмір|сайз|size)(?![а-яёa-zієїґ])/i.test(str);
    // Срезаем буллиты, открывающие/закрывающие скобки и нумерацию списков ("1. ...", "2) ..."), не затрагивая десятичные значения ("28.5 стелька")
    const stripListPrefix = (/** @type {string} */ str) => str.trim().replace(/^[\(\[\-\–—\•\*\s]*(?:\d+(?:\.(?!\d)|\))\s*)?/, '').replace(/[\)\]]+$/, '').trim();

    // 1. Поиск по маркеру замеров
    const markerRegex = /(?:заміри|замеры|параметри|параметры|промери|виміри|measurements?)[:\s\-\n]/i;
    const markerMatch = text.search(markerRegex);

    if (markerMatch !== -1) {
        const afterMarker = text.slice(markerMatch).replace(/^(?:заміри|замеры|параметри|параметры|промери|виміри|measurements?)[:\s\-]*/i, '');
        const rawLines = afterMarker.split(/\r?\n/);

        for (const rawLine of rawLines) {
            const clean = rawLine.trim();
            if (!clean) {
                if (lines.length > 0) break;
                continue;
            }
            if (isStopLine(clean)) break;

            const subLines = splitInlineMeasurements(clean).split(/\r?\n/);
            for (const subLine of subLines) {
                const subItems = subLine.split(ITEM_SEP_RE);
                for (const sub of subItems) {
                    const s = stripListPrefix(sub);
                    if (s && /\d+/.test(s) && !isSizeLabel(s) && (kwRegex.test(s) || measureLinePattern.test(s))) {
                        const formatted = formatMeasurementItem(s, lang);
                        if (formatted) lines.push(formatted);
                    }
                }
            }
        }
    }

    // 2. Если маркера "заміри:" нет: сканируем построчно и по предложениям
    if (lines.length === 0) {
        const rawLines = text.split(/\r?\n/);

        for (const rLine of rawLines) {
            const clean = rLine.trim();
            if (!clean || isStopLine(clean)) continue;

            const subLines = splitInlineMeasurements(clean).split(/\r?\n/);
            for (const subLine of subLines) {
                const sl = subLine.trim();
                if (!sl) continue;

                if (ITEM_SEP_RE.test(sl)) {
                    const parts = sl.split(ITEM_SEP_RE);
                    for (const p of parts) {
                        const cp = stripListPrefix(p);
                        if (cp && /\d+/.test(cp) && !isSizeLabel(cp) && (kwRegex.test(cp) || measureLinePattern.test(cp))) {
                            const formatted = formatMeasurementItem(cp, lang);
                            if (formatted) lines.push(formatted);
                        }
                    }
                } else if (/\d+/.test(sl) && !isSizeLabel(sl) && (kwRegex.test(sl) || measureLinePattern.test(sl))) {
                    const cp = stripListPrefix(sl);
                    const formatted = formatMeasurementItem(cp, lang);
                    if (formatted) lines.push(formatted);
                }
            }
        }
    }

    // 3. Fallback: прямой поиск регуляркой всех изолированных пар "параметр + число"
    if (lines.length === 0) {
        const inlineMatches = text.match(/(?:(?:(?:обхват|об['’]?єм|об[ъь]ем)\s*(?:[ув]\s*)?(?:груд[еиейяі]+|тал[иі][їие]+|стегон|б[её]дер|пояс[ау]?)|довжина|длин+а|р[ууы]кав|плеч[иіея]|груд[иіеяь]|підмишк[иае]|подмышк[иае]|пахи|подмыхи|полуобхват|напівобхват|пог|пот|поб|стелька|устілка|пояс|вихід|выход|штанина|бедра|стегна|тал[иі][яеєїі]|висота|высота|ширина|замок|блискавк)[\s\-–—:]*\d+(?:[\.,]\d+)?\s*(?:см|mm|мм|с|c)?|\d+(?:[\.,]\d+)?\s*(?:см|mm|мм|с|c)?\s*(?:стелька|устілка))/gi);
        if (inlineMatches && inlineMatches.length > 0) {
            lines = inlineMatches.map((/** @type {string} */ m) => formatMeasurementItem(m, lang)).filter(Boolean);
        }
    }

    // Финальная санитария: если каким-то чудом в строке осталось больше одного замера
    const sanitizedLines = [];
    for (const l of lines) {
        const splitLine = splitInlineMeasurements(l);
        if (splitLine !== l) {
            const parts = splitLine.split(/\r?\n/);
            for (const p of parts) {
                const sp = p.trim();
                if (sp) {
                    const f = formatMeasurementItem(sp, lang);
                    if (f) sanitizedLines.push(f);
                }
            }
        } else {
            sanitizedLines.push(l);
        }
    }

    // Убираем дубликаты строк и ограничиваем до 8 пунктов
    /** @type {string[]} */
    const unique = [];
    for (const l of sanitizedLines) {
        if (!unique.includes(l)) unique.push(l);
    }
    const finalResult = unique.slice(0, 8);
    if (!item._measCache) item._measCache = {};
    item._measCache[lang] = finalResult;
    return finalResult;
}

/** @type {HTMLElement | null} */
let _tooltipEl = null;
let _isTooltipVisible = false;
/** @type {ReturnType<typeof setTimeout> | null} */
let _tooltipHideTimer = null;

function getMeasurementsTooltip() {
    if (_tooltipEl && _tooltipEl.isConnected) return _tooltipEl;
    _tooltipEl = document.getElementById('measurementsTooltip');
    if (!_tooltipEl) {
        _tooltipEl = document.createElement('div');
        _tooltipEl.id = 'measurementsTooltip';
        _tooltipEl.className = 'measurements-tooltip';
        document.body.appendChild(_tooltipEl);
    }
    return _tooltipEl;
}

/**
 * Показывает интерактивный тултип замеров рядом с курсором на десктопе.
 * @param {any} itemOrId
 * @param {MouseEvent|TouchEvent} e
 */
export const showItemMeasurementsTooltip = function(itemOrId, e) {
    // Не показываем на сенсорных мобильных устройствах
    if (('ontouchstart' in window || navigator.maxTouchPoints > 0) && window.innerWidth <= 768) return;

    // Не показываем плашку замеров при наведении на кнопку "В корзину" и на фото карточки (оно и так крупное, плашка его закрывает)
    const targetEl = /** @type {Element | null} */ (e && e.target);
    if (targetEl && typeof targetEl.closest === 'function' && targetEl.closest('.grid-cart-btn, [data-action="add-to-cart"], .card-slider-wrapper')) {
        return;
    }

    let item = itemOrId;
    if (typeof itemOrId === 'string') {
        item = (window.allItems || []).find(i => i.id === itemOrId);
    }
    if (!item) return;

    // Если у переданного объекта нет description, ищем актуальный в window.allItems
    if (!item.description && item.id && Array.isArray(window.allItems)) {
        const fresh = window.allItems.find(i => i.id === item.id);
        if (fresh && fresh.description) {
            item = fresh;
        }
    }

    const currentLang = getCurrentSiteLang();
    const measures = (item._measCache && (typeof globalThis.hasOwn === 'function' ? globalThis.hasOwn(item._measCache, currentLang) : Object.hasOwn(item._measCache, currentLang)))
        ? item._measCache[currentLang]
        : extractItemMeasurements(item, currentLang);
    if (!measures || measures.length === 0) return;

    const tooltip = getMeasurementsTooltip();

    const titles = {
        ru: '[ ЗАМЕРЫ ]',
        ua: '[ ЗАМІРИ ]',
        en: '[ MEASUREMENTS ]'
    };
    const headerTitle = titles[currentLang] || titles.ru;

    if (typeof tooltip.replaceChildren === 'function') {
        tooltip.replaceChildren();
    } else {
        tooltip.textContent = '';
    }

    const headerEl = document.createElement('div');
    headerEl.className = 'measurements-tooltip-header';
    headerEl.textContent = headerTitle;
    tooltip.appendChild(headerEl);

    const listEl = document.createElement('ul');
    listEl.className = 'measurements-tooltip-list';
    measures.forEach((/** @type {any} */ m) => {
        const li = document.createElement('li');
        li.className = 'measurements-tooltip-item';
        const dot = document.createElement('span');
        dot.className = 'measurements-dot';
        const text = document.createElement('span');
        text.className = 'measurements-text';
        text.textContent = String(m);
        li.appendChild(dot);
        li.appendChild(text);
        listEl.appendChild(li);
    });
    tooltip.appendChild(listEl);

    if (_tooltipHideTimer) {
        clearTimeout(_tooltipHideTimer);
        _tooltipHideTimer = null;
    }
    tooltip.style.display = 'block';
    tooltip.classList.add('visible');
    _isTooltipVisible = true;
    invokeAction('moveItemMeasurementsTooltip', e);
};

/** @type {number | null} */
let _tooltipMoveRafId = null;
/** @type {{ x: number, y: number } | null} */
let _pendingTooltipPos = null;

/**
 * Позиционирует тултип замеров с учётом границ окна (rAF-троттлинг: не чаще 1 раза за кадр).
 * @param {MouseEvent|TouchEvent} e
 */
export const moveItemMeasurementsTooltip = function(e) {
    if (!e || !_isTooltipVisible) return;
    // Если курсор оказался над кнопкой корзины или над фото — прячем плашку замеров
    const targetEl = /** @type {Element | null} */ (e.target);
    if (targetEl && typeof targetEl.closest === 'function' && targetEl.closest('.grid-cart-btn, [data-action="add-to-cart"], .card-slider-wrapper')) {
        invokeAction('hideItemMeasurementsTooltip');
        return;
    }
    const tooltip = getMeasurementsTooltip();
    if (!tooltip || tooltip.style.display === 'none') return;

    const evt = /** @type {any} */ (e);
    const clientX = (evt.clientX !== undefined) ? evt.clientX : (evt.touches && evt.touches[0] ? evt.touches[0].clientX : null);
    const clientY = (evt.clientY !== undefined) ? evt.clientY : (evt.touches && evt.touches[0] ? evt.touches[0].clientY : null);
    if (clientX === null || clientY === null) return;

    _pendingTooltipPos = { x: clientX, y: clientY };
    if (typeof requestAnimationFrame !== 'function') {
        positionAtCursor(tooltip, clientX, clientY, {
            offsetX: 16,
            offsetY: 16,
            flipPadding: 12,
            shiftPadding: 10
        });
        return;
    }
    if (_tooltipMoveRafId !== null) return;
    _tooltipMoveRafId = requestAnimationFrame(() => {
        _tooltipMoveRafId = null;
        if (!_isTooltipVisible || !_pendingTooltipPos) return;
        const pos = _pendingTooltipPos;
        _pendingTooltipPos = null;
        const curTooltip = getMeasurementsTooltip();
        if (!curTooltip || curTooltip.style.display === 'none') return;
        positionAtCursor(curTooltip, pos.x, pos.y, {
            offsetX: 16,
            offsetY: 16,
            flipPadding: 12,
            shiftPadding: 10
        });
    });
};

/**
 * Возвращает текущую видимость тултипа замеров.
 * @returns {boolean}
 */
export const isItemMeasurementsTooltipVisible = function() {
    return !!_isTooltipVisible;
};

/**
 * Плавно скрывает активный тултип замеров.
 */
export const hideItemMeasurementsTooltip = function() {
    if (!_isTooltipVisible) return;
    _isTooltipVisible = false;
    _pendingTooltipPos = null;
    if (_tooltipMoveRafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(_tooltipMoveRafId);
        _tooltipMoveRafId = null;
    }
    const tooltip = getMeasurementsTooltip();
    if (tooltip) {
        cancelCursorPosition(tooltip);
        tooltip.classList.remove('visible');
        if (_tooltipHideTimer) clearTimeout(_tooltipHideTimer);
        _tooltipHideTimer = setTimeout(() => {
            _tooltipHideTimer = null;
            if (!_isTooltipVisible) {
                tooltip.style.display = 'none';
            }
        }, 150);
    }
};

registerActions({
    showItemMeasurementsTooltip,
    moveItemMeasurementsTooltip,
    isItemMeasurementsTooltipVisible,
    hideItemMeasurementsTooltip
});

if (typeof window !== 'undefined') {
    window.isItemMeasurementsTooltipVisible = isItemMeasurementsTooltipVisible;
    window.hideItemMeasurementsTooltip = hideItemMeasurementsTooltip;

    // Прячем тултип при скролле страницы (без нагрузки на скролл, когда тултип закрыт)
    window.addEventListener('scroll', () => {
        if (_isTooltipVisible) invokeAction('hideItemMeasurementsTooltip');
    }, { passive: true });
}
