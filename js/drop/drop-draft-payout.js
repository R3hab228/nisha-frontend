// @ts-check
// ==========================================
// NISHA DROP: SELLER PAYOUT CALCULATOR & DRAFT AUTOSAVE
// ==========================================

import { getRuntimeSiteLang, tSafe } from '../core/runtime-env.js';

const DROP_DRAFT_STORAGE_KEY = 'nisha_drop_draft_v1';
const DROP_DRAFT_TTL_MS = 48 * 60 * 60 * 1000; // 48 часов
const COMMISSION_RATE = 0.08;
const COMMISSION_MIN_UAH = 30;
const COMMISSION_MAX_UAH = 400;
const MIN_DISPLAY_PRICE_UAH = 50;

/** @type {ReturnType<typeof setTimeout> | null} */
let _draftSaveTimer = null;

/**
 * Рассчитывает комиссию NISHA (8%, мин. 30 грн, макс. 400 грн) и чистую выплату продавцу.
 * @param {unknown} rawPrice
 * @returns {{ valid: boolean, price: number, commission: number, payout: number }}
 */
export function calculateSellerPayout(rawPrice) {
    const price = Number.parseInt(String(rawPrice ?? '').trim(), 10);
    if (!Number.isFinite(price) || price < MIN_DISPLAY_PRICE_UAH) {
        return { valid: false, price: 0, commission: 0, payout: 0 };
    }
    const rawCommission = Math.round(price * COMMISSION_RATE);
    const commission = Math.min(COMMISSION_MAX_UAH, Math.max(COMMISSION_MIN_UAH, rawCommission));
    const payout = Math.max(0, price - commission);
    return { valid: true, price, commission, payout };
}

/**
 * Форматирует сумму целым числом через запятую (1,454), как везде на сайте.
 * @param {number} num
 * @returns {string}
 */
function formatUahInt(num) {
    try {
        return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(num);
    } catch {
        return String(Math.round(num));
    }
}

/**
 * Обновляет компактную строку расчёта выплаты «на руки» под полем цены в DROP_ITEM.EXE.
 */
export function updateProposalPayoutHint() {
    if (typeof document === 'undefined') return;
    const hintEl = document.getElementById('propPayoutHint');
    const priceEl = /** @type {HTMLInputElement | null} */ (document.getElementById('propPrice'));
    if (!hintEl || !priceEl) return;

    const calc = calculateSellerPayout(priceEl.value);
    if (!calc.valid) {
        hintEl.hidden = true;
        hintEl.replaceChildren();
        return;
    }

    const lang = getRuntimeSiteLang();
    const uahUnit = lang === 'en' ? 'UAH' : 'грн';
    const labelPrefix = tSafe('propose.payout_prefix', { defaultValue: 'На руки:' });
    const feeTemplate = tSafe('propose.payout_fee', {
        fee: `${formatUahInt(calc.commission)} ${uahUnit}`,
        defaultValue: '(комиссия 8% — {{fee}})'
    });
    const feeText = String(feeTemplate).replaceAll('{{fee}}', `${formatUahInt(calc.commission)} ${uahUnit}`);

    const leftSpan = document.createElement('span');
    leftSpan.className = 'prop-payout-main';

    const prefixSpan = document.createElement('span');
    prefixSpan.className = 'prop-payout-label';
    prefixSpan.textContent = labelPrefix;

    const amountStrong = document.createElement('strong');
    amountStrong.className = 'prop-payout-amount';
    amountStrong.textContent = ` ${formatUahInt(calc.payout)} ${uahUnit}`;

    leftSpan.append(prefixSpan, amountStrong);

    const feeSpan = document.createElement('span');
    feeSpan.className = 'prop-payout-fee';
    feeSpan.textContent = feeText;

    hintEl.replaceChildren(leftSpan, feeSpan);
    hintEl.hidden = false;
}

/**
 * Показывает или скрывает компактную плашку «Черновик восстановлен».
 * @param {boolean} visible
 */
export function setProposalDraftBannerVisible(visible) {
    if (typeof document === 'undefined') return;
    const banner = document.getElementById('propDraftBanner');
    if (!banner) return;
    banner.hidden = !visible;
}

/**
 * Считывает текущие текстовые/выборные поля формы предложки.
 * @returns {Record<string, any> | null}
 */
function collectDraftPayload() {
    if (typeof document === 'undefined') return null;
    /** @param {string} id */
    const getVal = (id) => String((/** @type {HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null} */ (document.getElementById(id)))?.value || '').trim();

    const name = getVal('propName');
    const brand = getVal('propBrand');
    const category = getVal('propCategory');
    const size = getVal('propSize');
    const desc = getVal('propDesc');
    const cond = getVal('propCond');
    const price = getVal('propPrice');
    const minBargainPrice = getVal('propMinBargainPrice');
    const bargainEnabled = Boolean(typeof window !== 'undefined' && window._propBargainEnabled);

    const contactWrap = document.getElementById('propContactWrapper');
    const contactEl = /** @type {HTMLInputElement | null} */ (document.getElementById('propContact'));
    const isContactHidden = Boolean(contactWrap && (contactWrap.style.display === 'none' || contactWrap.hidden));
    const isProfileAuto = Boolean(contactEl?.dataset?.isProfileAuto === '1');
    const rawContact = (!isContactHidden && !isProfileAuto && contactEl) ? contactEl.value.trim() : '';
    const contact = rawContact && !rawContact.includes('|') ? rawContact : '';

    const hasMeaningfulContent = Boolean(name || brand || category || size || desc || cond || price || minBargainPrice);
    if (!hasMeaningfulContent) return null;

    return {
        name,
        brand,
        category,
        size,
        desc,
        cond,
        price,
        minBargainPrice: bargainEnabled ? minBargainPrice : '',
        bargainEnabled,
        contact,
        savedAt: Date.now()
    };
}

/** @returns {any} */
function getDraftStorage() {
    return (typeof window !== 'undefined' && (window.storage || window.safeStorage)) || null;
}

/**
 * Мгновенно сохраняет черновик формы в безопасное хранилище (или удаляет, если форма пуста).
 */
export function saveProposalDraftNow() {
    const payload = collectDraftPayload();
    const store = getDraftStorage();
    try {
        if (!payload) {
            if (store && typeof store.remove === 'function') store.remove(DROP_DRAFT_STORAGE_KEY);
            else if (typeof localStorage !== 'undefined') localStorage.removeItem(DROP_DRAFT_STORAGE_KEY);
            return;
        }
        const serialized = JSON.stringify(payload);
        if (store && typeof store.set === 'function') store.set(DROP_DRAFT_STORAGE_KEY, serialized);
        else if (typeof localStorage !== 'undefined') localStorage.setItem(DROP_DRAFT_STORAGE_KEY, serialized);
    } catch {
        // Ignore quota / private mode storage errors
    }
}

/**
 * Дебаунсированное автосохранение черновика (350ms), чтобы не нагружать ввод.
 * @param {number} [delayMs=350]
 */
export function scheduleProposalDraftSave(delayMs = 350) {
    if (_draftSaveTimer !== null) {
        clearTimeout(_draftSaveTimer);
    }
    _draftSaveTimer = setTimeout(() => {
        _draftSaveTimer = null;
        saveProposalDraftNow();
    }, delayMs);
}

/**
 * Полностью очищает сохранённый черновик предложки и скрывает баннер.
 */
export function clearProposalDraft() {
    if (_draftSaveTimer !== null) {
        clearTimeout(_draftSaveTimer);
        _draftSaveTimer = null;
    }
    const store = getDraftStorage();
    try {
        if (store && typeof store.remove === 'function') store.remove(DROP_DRAFT_STORAGE_KEY);
        else if (typeof localStorage !== 'undefined') localStorage.removeItem(DROP_DRAFT_STORAGE_KEY);
    } catch {}
    setProposalDraftBannerVisible(false);
}

/**
 * Читает и валидирует сохранённый черновик (с проверкой TTL 48ч).
 * @returns {Record<string, any> | null}
 */
export function readProposalDraft() {
    const store = getDraftStorage();
    try {
        const raw = (store && typeof store.get === 'function')
            ? store.get(DROP_DRAFT_STORAGE_KEY)
            : (typeof localStorage !== 'undefined' ? localStorage.getItem(DROP_DRAFT_STORAGE_KEY) : null);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return null;
        const savedAt = Number(parsed.savedAt || 0);
        if (!Number.isFinite(savedAt) || (Date.now() - savedAt) > DROP_DRAFT_TTL_MS) {
            if (store && typeof store.remove === 'function') store.remove(DROP_DRAFT_STORAGE_KEY);
            else if (typeof localStorage !== 'undefined') localStorage.removeItem(DROP_DRAFT_STORAGE_KEY);
            return null;
        }
        return parsed;
    } catch {
        return null;
    }
}

/**
 * Восстанавливает черновик при открытии DROP_ITEM.EXE, если форма пуста.
 * @param {{ syncCategoryFn?: ((cat: string) => void) | null, refreshSelectFn?: ((el: HTMLSelectElement | null) => void) | null }} [hooks]
 * @returns {boolean} true если черновик был восстановлен
 */
export function restoreProposalDraftIfEmpty(hooks = {}) {
    if (typeof document === 'undefined') return false;
    const draft = readProposalDraft();
    if (!draft) {
        setProposalDraftBannerVisible(false);
        return false;
    }

    // Не перезаписываем форму, если пользователь уже ввёл что-то в текущей сессии
    const coreIds = ['propName', 'propBrand', 'propCategory', 'propSize', 'propDesc', 'propCond', 'propPrice'];
    const alreadyHasData = coreIds.some((id) => {
        const el = /** @type {HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null} */ (document.getElementById(id));
        return Boolean(el && String(el.value || '').trim());
    });
    if (alreadyHasData) return false;

    /** @param {string} id @param {string} val */
    const setVal = (id, val) => {
        const el = /** @type {HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null} */ (document.getElementById(id));
        if (el && val) {
            el.value = val;
            if (id === 'propName') el.dataset.userTyped = '1';
        }
    };

    setVal('propName', String(draft.name || ''));
    setVal('propBrand', String(draft.brand || ''));
    if (draft.category) {
        setVal('propCategory', String(draft.category));
        if (typeof hooks.syncCategoryFn === 'function') {
            hooks.syncCategoryFn(String(draft.category));
        }
        if (typeof hooks.refreshSelectFn === 'function') {
            hooks.refreshSelectFn(/** @type {HTMLSelectElement | null} */ (document.getElementById('propCategory')));
        }
    }
    if (draft.size) {
        setVal('propSize', String(draft.size));
        if (typeof hooks.refreshSelectFn === 'function') {
            hooks.refreshSelectFn(/** @type {HTMLSelectElement | null} */ (document.getElementById('propSize')));
        }
    }
    setVal('propDesc', String(draft.desc || ''));
    setVal('propCond', String(draft.cond || ''));
    setVal('propPrice', String(draft.price || ''));

    // Контакт восстанавливаем только если поле видимо и пустое (не трогаем автоподстановку профиля)
    const contactWrap = document.getElementById('propContactWrapper');
    const contactEl = /** @type {HTMLInputElement | null} */ (document.getElementById('propContact'));
    const isContactHidden = Boolean(contactWrap && (contactWrap.style.display === 'none' || contactWrap.hidden));
    if (!isContactHidden && contactEl && !contactEl.value.trim() && draft.contact && !String(draft.contact).includes('|')) {
        contactEl.value = String(draft.contact);
    }

    updateProposalPayoutHint();
    setProposalDraftBannerVisible(true);
    return true;
}
