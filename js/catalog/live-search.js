// @ts-check

import {
    storage,
    escapeHtml,
    sanitizeCssMediaUrl,
    formatPrice,
    toCDN,
    applyFilters,
    showPopoverSafe,
    hidePopoverSafe,
    isPopoverOpenSafe
} from '../../src/modules/index.js';
import { hasAction, invokeAction, registerActions } from '../core/action-registry.js';
import { getRuntimeCatalog, tSafe } from '../core/runtime-env.js';
import { pushBackLayer, removeBackLayerFromUI } from '../ui/back-gesture.js';

/** @param {any} item */
function isItemBargainEnabled(item) {
    if (!item || item.status === 'sold') return false;
    if (item.is_bargain === true || String(item.is_bargain) === 'true' || item.is_bargain === 1) return true;
    if (item.min_bargain_price !== null && item.min_bargain_price !== undefined && Number(item.min_bargain_price) > 0) return true;
    if (typeof item.description === 'string' && /(?:\[\s*(?:торг|bargain)|(?:^|[^\p{L}\p{N}_])торг(?![\p{L}\p{N}_]))/iu.test(item.description)) return true;
    return false;
}

// ==========================================
// NISHA LIVE SEARCH & SEARCH HISTORY MODULE
// ==========================================

/** @type {ReturnType<typeof setTimeout> | undefined} */
let searchDebounce;
let currentLiveSearchSeq = 0;
/** @type {any} */
let cachedFuseInstance = null;
/** @type {any} */
let cachedFuseItemsRef = null;

function getLiveSearchFuse() {
    const FuseClass = window.Fuse || (typeof Fuse !== 'undefined' ? Fuse : null);
    if (!FuseClass) return null;
    const items = getRuntimeCatalog();
    if (!cachedFuseInstance || cachedFuseItemsRef !== items) {
        cachedFuseItemsRef = items;
        const fuseOptions = {
            includeScore: true, 
            includeMatches: true, 
            threshold: 0.4, 
            ignoreLocation: true, 
            useExtendedSearch: true, 
            keys: [
                { name: 'tags', weight: 1.0 }, 
                { name: 'brand', weight: 0.8 }, 
                { name: 'name', weight: 0.8 }, 
                { name: 'size', weight: 0.8 }
            ]
        };
        cachedFuseInstance = new FuseClass(items, fuseOptions);
    }
    return cachedFuseInstance;
}

const liveSearchMemoCache = new Map();
const MAX_SEARCH_MEMO = 25;

function invalidateLiveSearchFuse() {
    cachedFuseInstance = null;
    cachedFuseItemsRef = null;
    liveSearchMemoCache.clear();
    currentLiveSearchSeq++;
}

// Функция сохранения истории поиска (с защитой от квоты localStorage)
/** @param {string} term */
function saveRecentSearch(term) {
    if (!term || term.length < 2) return;
    let history = storage ? /** @type {any} */ (storage).getJSON('nisha_search_history', []) : [];
    if (!Array.isArray(history)) history = [];
    history = history.filter((/** @type {string} */ t) => t.toLowerCase() !== term.toLowerCase());
    history.unshift(term);
    if (history.length > 8) history.pop();
    
    if (storage) {
        /** @type {any} */ (storage).setJSON('nisha_search_history', history);
    }
}

/** @param {HTMLElement | null} dropdown */
function positionLiveSearchDropdown(dropdown) {
    if (!dropdown) return;
    const wrapper = (dropdown.closest && dropdown.closest('.search-wrapper')) || document.querySelector('.search-wrapper');
    if (!wrapper) return;
    const rect = wrapper.getBoundingClientRect();
    
    // Viewport calculation respecting mobile virtual keyboard
    const viewportHeight = (typeof window !== 'undefined' && window.visualViewport && window.visualViewport.height) 
        ? window.visualViewport.height 
        : (typeof window !== 'undefined' ? (window.innerHeight || document.documentElement.clientHeight) : 800);
    
    // Dropdown MUST ALWAYS be anchored strictly below the search input
    const topPos = Math.round(rect.bottom);
    
    // Available height strictly below search input to keyboard/viewport edge
    const spaceBelow = Math.max(120, Math.round(viewportHeight - topPos - 8));
    const maxHeight = Math.min(spaceBelow, Math.round(viewportHeight * 0.55));

    dropdown.style.setProperty('position', 'fixed', 'important');
    dropdown.style.setProperty('top', `${topPos}px`, 'important');
    dropdown.style.setProperty('bottom', 'auto', 'important');
    dropdown.style.setProperty('left', `${Math.round(rect.left)}px`, 'important');
    dropdown.style.setProperty('width', `${Math.round(rect.width)}px`, 'important');
    dropdown.style.setProperty('max-height', `${maxHeight}px`, 'important');
    dropdown.style.setProperty('margin', '0', 'important');
}

let _isLiveSearchOpen = false;

/** Длительность затухания меню при закрытии. */
export const SEARCH_DROPDOWN_CLOSE_MS = 180;
/** @type {Animation | null} текущая анимация закрытия (Web Animations: перекрывает CSS-анимацию появления) */
let _closeAnim = null;
/** @type {Promise<void> | null} промис идущего закрытия — повторный closeSearch возвращает его, а не перезапускает */
let _closePromise = null;

/**
 * Мгновенно скрывает меню без CSS-переходов: иначе display/overlay allow-discrete держали бы его
 * отрисованным ещё 0.2s, а fill-forwards анимация появления вернула бы непрозрачность («призрак»).
 * @param {HTMLElement} dropdown
 */
function hideDropdownNow(dropdown) {
    dropdown.style.transition = 'none';
    dropdown.classList.remove('is-closing');
    hidePopoverSafe(dropdown);
    dropdown.style.display = 'none';
    void dropdown.offsetHeight;
    dropdown.style.transition = '';
}

/** @param {HTMLElement} dropdown */
function cancelDropdownClose(dropdown) {
    const anim = _closeAnim;
    _closeAnim = null;
    _closePromise = null;
    dropdown.classList.remove('is-closing');
    if (anim) { try { anim.cancel(); } catch {} }
}

/** @param {HTMLElement | null} dropdown */
function openSearchDropdown(dropdown) {
    if (!dropdown) return;
    _isLiveSearchOpen = true;
    // Повторное открытие во время затухания: отменяем закрытие, меню остаётся на месте
    cancelDropdownClose(dropdown);
    showPopoverSafe(dropdown);
    dropdown.style.display = 'block';
    positionLiveSearchDropdown(dropdown);
    pushBackLayer({
        key: 'search:main',
        type: 'search',
        id: 'main',
        onBackClose: () => closeSearch({ fromBackGesture: true })
    });
}

// Отображение истории поиска
function showSearchHistory() {
    const dropdown = document.getElementById('liveSearchDropdown');
    if (!dropdown) return;
    const history = storage ? /** @type {any} */ (storage).getJSON('nisha_search_history', []) : [];
    if (!Array.isArray(history) || history.length < 4) return;

    const t = (/** @type {string} */ k, /** @type {string} */ def) => tSafe(k, { defaultValue: def });
    const recentQueriesText = t('search.recent_queries', 'НЕДАВНИЕ ЗАПРОСЫ');
    const clearText = t('search.clear_history', 'ОЧИСТИТЬ');

    let html = `<div class="search-history-title"><span>${recentQueriesText}</span><span class="search-history-clear" data-action="clear-search-history">[ ${clearText} ]</span></div>`;
    history.forEach(term => {
        const safeTermHtml = escapeHtml(term);
        html += `<div class="search-history-item" data-action="apply-search-history" data-term="${safeTermHtml}">
                    <span>> ${safeTermHtml}</span>
                 </div>`;
    });
    dropdown.innerHTML = html;
    openSearchDropdown(dropdown);
    document.body.classList.add('search-lock');
    if (hasAction('stopLenis')) invokeAction('stopLenis');
}

function handleLiveSearch() {
    clearTimeout(searchDebounce);
    const dropdown = document.getElementById('liveSearchDropdown');
    const searchInput = /** @type {HTMLInputElement | null} */ (document.getElementById('mainSearch'));
    if (!searchInput) return;
    const searchTerm = searchInput.value.trim();

    if (searchTerm.length === 0) {
        const history = storage ? /** @type {any} */ (storage).getJSON('nisha_search_history', []) : [];
        if (Array.isArray(history) && history.length >= 4) {
            showSearchHistory();
        } else {
            if (dropdown) {
                hidePopoverSafe(dropdown);
                dropdown.style.display = 'none';
                dropdown.style.removeProperty('position');
                dropdown.style.removeProperty('top');
                dropdown.style.removeProperty('left');
                dropdown.style.removeProperty('width');
            }
            document.body.classList.remove('search-lock');
            if (hasAction('startLenis')) invokeAction('startLenis');
        }
        return; 
    }

    if (searchTerm.length < 2) {
        if (dropdown) {
            hidePopoverSafe(dropdown);
            dropdown.style.display = 'none';
            dropdown.style.removeProperty('position');
            dropdown.style.removeProperty('top');
            dropdown.style.removeProperty('left');
            dropdown.style.removeProperty('width');
        }
        document.body.classList.remove('search-lock');
        if (hasAction('startLenis')) invokeAction('startLenis');
        return; 
    }

    const seq = ++currentLiveSearchSeq;
    searchDebounce = setTimeout(async () => {
        const cleanSearchTerm = searchTerm.replaceAll('#', '').trim().toLowerCase();
        let results = liveSearchMemoCache.get(cleanSearchTerm);
        if (!results) {
            const searchWorker = invokeAction('getSearchWorker');
            if (searchWorker && typeof searchWorker.searchLive === 'function') {
                results = await searchWorker.searchLive(cleanSearchTerm, 8);
            } else {
                const priceQuery = (typeof globalThis.parsePriceSearchQuery === 'function')
                    ? globalThis.parsePriceSearchQuery(cleanSearchTerm)
                    : (hasAction('parsePriceSearchQuery') ? invokeAction('parsePriceSearchQuery', cleanSearchTerm) : null);
                const canCheckPrice = typeof globalThis.itemMatchesPrice === 'function' || hasAction('itemMatchesPrice');
                const checkPriceFn = (/** @type {any} */ itm, /** @type {any} */ pq) => (typeof globalThis.itemMatchesPrice === 'function'
                    ? globalThis.itemMatchesPrice(itm, pq)
                    : invokeAction('itemMatchesPrice', itm, pq));

                const collected = [];
                const seenIds = new Set();

                if (priceQuery && canCheckPrice) {
                    const allItemsList = getRuntimeCatalog();
                    for (let i = 0; i < allItemsList.length; i++) {
                        const itm = allItemsList[i];
                        if (!itm || itm.status === 'sold') continue;
                        if (checkPriceFn(itm, priceQuery)) {
                            if (!seenIds.has(itm.id)) {
                                seenIds.add(itm.id);
                                collected.push({ item: itm, matches: [], score: 0, isPriceMatch: true });
                                if (collected.length >= 8) break;
                            }
                        }
                    }
                }

                const fuse = getLiveSearchFuse();
                if (fuse && collected.length < 8) {
                    const queryVariants = (typeof globalThis.expandSearchQuery === 'function') 
                        ? globalThis.expandSearchQuery(cleanSearchTerm) 
                        : [cleanSearchTerm];
                    
                    for (const variant of queryVariants) {
                        const subResults = fuse.search(variant);
                        subResults.forEach((/** @type {any} */ r) => {
                            if (r.item && r.item.status === 'sold') return;
                            if (!seenIds.has(r.item.id)) {
                                seenIds.add(r.item.id);
                                collected.push(r);
                            }
                        });
                        if (collected.length >= 8) break;
                    }
                }
                results = collected.slice(0, 8);
            }

            if (results && results.length > 0) {
                if (liveSearchMemoCache.size >= MAX_SEARCH_MEMO) {
                    const oldestKey = liveSearchMemoCache.keys().next().value;
                    liveSearchMemoCache.delete(oldestKey);
                }
                liveSearchMemoCache.set(cleanSearchTerm, results);
            }
        } 

        // Исключаем Race Condition: если за время асинхронного поиска запрос устарел или поле изменилось — не рендерим
        if (seq !== currentLiveSearchSeq) return;
        if (searchInput.value.trim() !== searchTerm) return;

        if (results && results.length > 0) {
            document.body.classList.add('search-lock');
            if (hasAction('stopLenis')) invokeAction('stopLenis');
            
            let html = '';
            results.forEach((/** @type {any} */ result) => {
                const rawItem = result.item;
                if (!rawItem) return;
                const catItem = (window.allItems && window.allItems.find(i => String(i.id) === String(rawItem.id))) || {};
                const item = { ...rawItem, ...catItem };
                if (item.is_bargain === undefined) item.is_bargain = rawItem.is_bargain;
                if (item.min_bargain_price === undefined) item.min_bargain_price = rawItem.min_bargain_price;
                if (!item.description && rawItem.description) item.description = rawItem.description;
                if (!item || item.status === 'sold') return;
                const isReserved = item.status === 'reserved';
                const reservedBadgeHtml = isReserved ? '<div class="live-search-reserved-badge">RESERVED</div>' : '';
                const rawImg = (item.thumbnails && item.thumbnails.length > 0) ? item.thumbnails[0] : ((item.images && item.images[0]) ? item.images[0] : '');
                const img = toCDN(rawImg);
                const safeImg = typeof sanitizeCssMediaUrl === 'function'
                    ? sanitizeCssMediaUrl(img)
                    : (/^https?:\/\/|^\/(?!\/)/i.test(String(img || '').trim())
                        ? escapeHtml(String(img).trim().replaceAll('\\', '%5C').replaceAll("'", '%27').replaceAll('"', '%22').replaceAll('(', '%28').replaceAll(')', '%29'))
                        : '');
                const rawItemName = String(item.name || '');
                
                let highlightedName = escapeHtml(rawItemName);
                if (result.matches) {
                    const nameMatch = result.matches.find((/** @type {any} */ m) => m.key === 'name');
                    if (nameMatch) {
                        let tempName = '';
                        let lastIdx = 0;
                        nameMatch.indices.forEach((/** @type {[number, number]} */ [start, end]) => {
                            tempName += escapeHtml(rawItemName.slice(lastIdx, start));
                            tempName += `<span style="color: var(--accent-green); background: rgba(0,255,0,0.1);">${escapeHtml(rawItemName.slice(start, end + 1))}</span>`;
                            lastIdx = end + 1;
                        });
                        tempName += escapeHtml(rawItemName.slice(lastIdx));
                        highlightedName = tempName;
                    }
                }

                const formattedSearchPrice = formatPrice(item.price);
                let priceHtml = formattedSearchPrice;
                if (item.is_sale && item.old_price) {
                    const formattedOld = formatPrice(item.old_price);
                    priceHtml = `<span style="color:#666; text-decoration:line-through; font-size:10px; margin-right:4px;">${formattedOld}</span>${formattedSearchPrice}`;
                }

                const priceQuery = (typeof globalThis.parsePriceSearchQuery === 'function')
                    ? globalThis.parsePriceSearchQuery(cleanSearchTerm)
                    : (hasAction('parsePriceSearchQuery') ? invokeAction('parsePriceSearchQuery', cleanSearchTerm) : null);
                const canCheckPrice = typeof globalThis.itemMatchesPrice === 'function' || hasAction('itemMatchesPrice');
                const checkPriceFn = (/** @type {any} */ itm, /** @type {any} */ pq) => (typeof globalThis.itemMatchesPrice === 'function'
                    ? globalThis.itemMatchesPrice(itm, pq)
                    : invokeAction('itemMatchesPrice', itm, pq));
                if (priceQuery && canCheckPrice && checkPriceFn(item, priceQuery)) {
                    priceHtml = `<span style="color: var(--accent-green); text-shadow: 0 0 6px rgba(0,255,0,0.5); font-weight: bold;">★ ${priceHtml}</span>`;
                }

                const hasBargain = isItemBargainEnabled(item);
                const t = tSafe;
                const rawBargainText = t('search.bargain_badge', { defaultValue: 'ТОРГ' });
                const bargainText = (typeof rawBargainText === 'string' && !rawBargainText.includes('search.')) ? rawBargainText : 'ТОРГ';
                const bargainBadgeHtml = hasBargain
                    ? `<span class="live-search-bargain-badge">${bargainText}</span>`
                    : '';

                html += `
                    <div class="live-search-item ${isReserved ? 'reserved-item' : ''}" data-action="select-live-search-item" data-id="${escapeHtml(item.id)}">
                        <div class="live-search-img"${safeImg ? ` style="background-image: url('${safeImg}')"` : ''}>${reservedBadgeHtml}</div>
                        <div class="live-search-info">
                            <span class="live-search-title">${highlightedName}</span>
                            <span class="live-search-price">${priceHtml}</span>
                        </div>
                        ${bargainBadgeHtml}
                    </div>`;
            });

            if (dropdown) {
                if (html) {
                    if (hasAction('yieldToMain')) await invokeAction('yieldToMain');
                    if (seq !== currentLiveSearchSeq) return;
                    if (searchInput.value.trim() !== searchTerm) return;
                    dropdown.innerHTML = html;
                    openSearchDropdown(dropdown);
                } else {
                    const noMatchesText = tSafe('search.no_matches', { defaultValue: 'СОВПАДЕНИЙ НЕТ' });
        dropdown.innerHTML = `<div class="live-search-empty">[ ${noMatchesText} ]</div>`;
                    openSearchDropdown(dropdown);
                    document.body.classList.remove('search-lock');
                    if (hasAction('startLenis')) invokeAction('startLenis');
                }
            }
        } else if (dropdown) {
            const noMatchesText = tSafe('search.no_matches', { defaultValue: 'СОВПАДЕНИЙ НЕТ' });
        dropdown.innerHTML = `<div class="live-search-empty">[ ${noMatchesText} ]</div>`;
            openSearchDropdown(dropdown);
            document.body.classList.remove('search-lock');
            if (hasAction('startLenis')) invokeAction('startLenis');
        }
    }, 250);
}

/**
 * Закрывает live-поиск. Обычное закрытие — с затуханием (0.18s), immediate — сразу.
 * @param {{ immediate?: boolean, fromBackGesture?: boolean }} [options={}]
 * @returns {Promise<void>} резолвится, когда меню полностью скрыто
 */
function closeSearch(options = {}) {
    clearTimeout(searchDebounce);
    currentLiveSearchSeq++;
    const immediate = Boolean(options && options.immediate);
    _isLiveSearchOpen = false;
    if (!options || !options.fromBackGesture) {
        removeBackLayerFromUI('search:main');
    }
    const dropdown = document.getElementById('liveSearchDropdown');
    const searchInput = document.getElementById('mainSearch');
    const isDropdownOpen = Boolean(dropdown && (
        isPopoverOpenSafe(dropdown) ||
        (dropdown.style && dropdown.style.display === 'block')
    ));
    const wasSearchLocked = Boolean(document.body && document.body.classList && document.body.classList.contains('search-lock'));
    if (!isDropdownOpen && !wasSearchLocked) {
        return Promise.resolve();
    }
    /** @type {Promise<void>} */
    let hidden = Promise.resolve();
    if (dropdown) {
        const reduceMotion = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
            && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (_closePromise && !immediate) {
            // Закрытие уже идёт (например, light-dismiss по pointerdown на крестике) — не перезапускаем его
            hidden = _closePromise;
        } else if (immediate || reduceMotion || !isDropdownOpen || typeof dropdown.animate !== 'function') {
            cancelDropdownClose(dropdown);
            hideDropdownNow(dropdown);
        } else {
            // Меню тает на месте (inline top/left/width не трогаем — без скачка) и только потом скрывается.
            dropdown.classList.add('is-closing');
            /** @type {Animation | null} */
            let anim = null;
            try {
                anim = dropdown.animate(
                    [{ opacity: 1, transform: 'translateY(0)' }, { opacity: 0, transform: 'translateY(-6px)' }],
                    { duration: SEARCH_DROPDOWN_CLOSE_MS, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' }
                );
            } catch {}
            _closeAnim = anim;
            hidden = new Promise((resolve) => {
                const done = () => {
                    clearTimeout(fallbackTimer);
                    if (_closeAnim === anim) {
                        _closeAnim = null;
                        _closePromise = null;
                        if (!_isLiveSearchOpen) hideDropdownNow(dropdown);
                        if (anim) { try { anim.cancel(); } catch {} }
                    }
                    resolve();
                };
                // Страховка: если анимация не завершится (вкладка в фоне и т.п.), всё равно скрываем
                const fallbackTimer = setTimeout(done, SEARCH_DROPDOWN_CLOSE_MS + 120);
                if (anim) anim.finished.then(done, done);
                else done();
            });
            if (anim && _closeAnim === anim) _closePromise = hidden;
        }
    }
    document.body.classList.remove('search-lock');
    const hasOpenModal = typeof document.querySelectorAll === 'function' && Array.from(document.querySelectorAll('.modal-overlay')).some(el => {
        const m = /** @type {HTMLElement} */ (el);
        return m && !m.classList?.contains('closing') && (m.style?.display === 'flex' || m.style?.display === 'block');
    });
    if (!hasOpenModal && hasAction('startLenis')) invokeAction('startLenis');
    if (searchInput) searchInput.blur();
    return hidden;
}

registerActions({
    saveRecentSearch,
    showSearchHistory,
    handleLiveSearch,
    closeSearch,
    invalidateLiveSearchFuse,
    openSearchDropdown,
    positionLiveSearchDropdown
});

// Слушатели строки главного поиска
const mainSearchInput = /** @type {HTMLInputElement | null} */ (document.getElementById('mainSearch'));
if (mainSearchInput) {
    mainSearchInput.addEventListener('keydown', function(e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            saveRecentSearch(this.value.trim());
            applyFilters();
            closeSearch();
        } else if (e.key === 'Escape') {
            closeSearch();
        }
    });
    mainSearchInput.addEventListener('input', function() {
        const clearBtn = document.getElementById('clearSearchBtn');
        if (clearBtn) clearBtn.style.display = this.value.length > 0 ? 'block' : 'none';
    });
    mainSearchInput.addEventListener('focus', () => {
        mainSearchInput.placeholder = tSafe('search.placeholder', 'Поиск...');
    });
    mainSearchInput.addEventListener('blur', () => {
        if (mainSearchInput.value.length === 0) {
            invokeAction('startSearchTypewriter');
        }
    });
}

document.addEventListener('click', (e) => {
    const targetEl = /** @type {Element | null} */ (e.target);
    if (!targetEl || !targetEl.isConnected) return;
    if (!targetEl.closest('.search-wrapper')) {
        closeSearch();
    }
});

document.addEventListener('touchstart', (e) => {
    const targetEl = /** @type {Element | null} */ (e.target);
    if (targetEl && targetEl.closest('#liveSearchDropdown')) {
        const searchInput = document.getElementById('mainSearch');
        if (searchInput && document.activeElement === searchInput) {
            searchInput.blur();
        }
    }
}, { passive: true });


// Native Popover API Light Dismiss Sync
if (typeof document !== 'undefined') {
    const initLiveSearchPopoverSync = () => {
        const liveSearchDropEl = /** @type {(HTMLElement & { _popoverBound?: boolean }) | null} */ (document.getElementById('liveSearchDropdown'));
        if (liveSearchDropEl && !liveSearchDropEl._popoverBound) {
            liveSearchDropEl._popoverBound = true;
            liveSearchDropEl.addEventListener('toggle', (/** @type {any} */ evt) => {
                if (evt.newState === 'closed') {
                    closeSearch();
                }
            });
        }
    };
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initLiveSearchPopoverSync);
    } else {
        initLiveSearchPopoverSync();
    }
}

// Reposition live search dropdown on orientation, resize, visualViewport change, and page scroll (rAF-throttled)
if (typeof window !== 'undefined') {
    let _repositionRafId = 0;
    const runReposition = () => {
        _repositionRafId = 0;
        const dropdown = document.getElementById('liveSearchDropdown');
        if (dropdown && (
            isPopoverOpenSafe(dropdown) ||
            (dropdown.style && dropdown.style.display === 'block')
        )) {
            positionLiveSearchDropdown(dropdown);
        }
    };
    const handleReposition = () => {
        if (!_isLiveSearchOpen || _repositionRafId) return;
        if (typeof requestAnimationFrame === 'function') {
            _repositionRafId = requestAnimationFrame(runReposition);
        } else {
            runReposition();
        }
    };

    window.addEventListener('resize', handleReposition, { passive: true });
    window.addEventListener('scroll', handleReposition, { passive: true });
    if (window.visualViewport) {
        window.visualViewport.addEventListener('resize', handleReposition, { passive: true });
        window.visualViewport.addEventListener('scroll', handleReposition, { passive: true });
    }
}
