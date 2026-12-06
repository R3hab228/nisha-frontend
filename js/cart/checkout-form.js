// @ts-check
// ==========================================
// NISHA CHECKOUT — MODAL OPEN, AUTOFILL & DROPDOWN DISMISS
// ==========================================

import {
    cartState,
    clearDropdownInlineStyles,
    getActiveCart,
    setActiveCart,
    getSupabaseClient,
    setSelectedCityRefState,
    setSelectedBranchRefState
} from './cart-state.js';
import {
    sanitizePromoField,
    saveCheckoutDraft,
    restoreCheckoutDraft,
    clearCheckoutDraft,
    closePaymentDropdown,
    normalizePaymentMethodRu,
    selectPaymentMethod,
    togglePaymentDropdown,
    initPaymentPopoverSync,
    applyPromoCode
} from './checkout-promo.js';
import { updateCartUI, closeCartDropdown } from './cart-ui.js';
import { syncCartToServer } from './cart-operations.js';
import {
    updateNPClearButtons,
    hideNPDropdowns,
    calculateDeliveryCost
} from './novaposhta-helpers.js';
import {
    ensureCityRef,
    ensureBranchRef,
    loadNPBranches,
    autoDetectCity
} from './novaposhta-delivery.js';
import { hasAction, invokeAction, registerActions } from '../core/action-registry.js';
import { getLenisInstance, getRuntimeProfile, getRuntimeStorage, getRuntimeUser, tSafe } from '../core/runtime-env.js';

export {
    sanitizePromoField,
    saveCheckoutDraft,
    restoreCheckoutDraft,
    clearCheckoutDraft,
    closePaymentDropdown,
    normalizePaymentMethodRu,
    selectPaymentMethod,
    togglePaymentDropdown,
    initPaymentPopoverSync,
    applyPromoCode
};

/** Сколько ждём быструю проверку наличия перед открытием формы. Дальше открываем форму без неё:
 * сервер всё равно повторно проверяет и бронирует вещи при оформлении заказа. */
export const CHECKOUT_STOCK_CHECK_TIMEOUT_MS = 2500;

/**
 * Проверка наличия товаров корзины с ограничением по времени: на зависшей мобильной сети
 * кнопка не остаётся навсегда в «[ ПРОВЕРКА НАЛИЧИЯ... ]». Ошибка сети тоже не блокирует открытие формы.
 * @param {any} sb — клиент Supabase
 * @param {Array<string | number>} itemIds
 * @param {number} [timeoutMs]
 * @returns {Promise<{ data: any[] | null, error: any, timedOut?: boolean }>}
 */
export async function fetchCartStockWithTimeout(sb, itemIds, timeoutMs = CHECKOUT_STOCK_CHECK_TIMEOUT_MS) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer;
    try {
        let query = sb.from('items').select('id, name, status').in('id', itemIds);
        if (controller && query && typeof query.abortSignal === 'function') {
            query = query.abortSignal(controller.signal);
        }
        const request = Promise.resolve(query).then(
            (/** @type {any} */ res) => ({ data: res ? res.data : null, error: res ? res.error : null }),
            (/** @type {any} */ err) => ({ data: null, error: err || new Error('stock_check_failed') })
        );
        const timeout = new Promise((resolve) => {
            timer = setTimeout(() => {
                if (controller) {
                    try { controller.abort(); } catch { /* уже отменён */ }
                }
                resolve({ data: null, error: null, timedOut: true });
            }, timeoutMs);
        });
        return /** @type {{ data: any[] | null, error: any, timedOut?: boolean }} */ (await Promise.race([request, timeout]));
    } catch (err) {
        return { data: null, error: err };
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Открывает модальное окно оформления заказа с проверкой наличия и автоподстановкой профиля.
 * @returns {Promise<void>}
 */
export async function openCheckoutModal() {
    if (cartState.isCheckoutOpening) return;
    const btn = /** @type {HTMLElement | null} */ (document.querySelector('.cart-panel .cart-checkout-btn'));
    if (!btn) return;

    cartState.isCheckoutOpening = true;
    const originalText = btn.textContent;
    btn.textContent = tSafe('checkout.checking_stock', '[ ПРОВЕРКА НАЛИЧИЯ... ]');
    btn.style.pointerEvents = 'none';

    try {
        let currentCart = getActiveCart();
        const itemIds = currentCart.map(i => i.id);
        const sb = getSupabaseClient();

        let hasSoldItems = false;
        if (sb && itemIds.length > 0) {
            const { data: dbItems, error, timedOut } = await fetchCartStockWithTimeout(sb, itemIds);
            if (timedOut || error) {
                console.warn('[checkout] stock pre-check skipped:', timedOut ? 'timeout' : 'network error');
            }

            if (dbItems && !error) {
                currentCart = currentCart.filter(cartItem => {
                    const cId = String(cartItem?.id || cartItem?.item_id || cartItem).trim();
                    const dbItem = dbItems.find((/** @type {any} */ i) => String(i.id).trim() === cId);
                    if (dbItem && dbItem.status === 'sold') {
                        const itemBoughtMsg = tSafe('checkout.item_bought_toast', `Товар "${cartItem.name}" уже кто-то купил! 😢`, { name: cartItem.name });
                        globalThis.showToast(itemBoughtMsg, 'error');
                        hasSoldItems = true;
                        return false;
                    }
                    return true;
                });
            }
        }

        if (hasSoldItems) {
            setActiveCart(currentCart);
            await syncCartToServer();
            updateCartUI();
            btn.textContent = originalText;
            btn.style.pointerEvents = 'auto';
            if (currentCart.length === 0) closeCartDropdown();
            return;
        }

        btn.textContent = originalText;
        btn.style.pointerEvents = 'auto';

        closeCartDropdown();
        hideNPDropdowns();

        if (hasAction('stopLenis')) invokeAction('stopLenis');
        else {
            const activeLenis = getLenisInstance();
            if (activeLenis) activeLenis.stop();
        }

        if (typeof globalThis.openModal === 'function') {
            globalThis.openModal('checkoutModal');
        } else {
            const checkoutModal = document.getElementById('checkoutModal');
            if (checkoutModal) {
                checkoutModal.inert = false;
                checkoutModal.removeAttribute('inert');
                checkoutModal.setAttribute('aria-hidden', 'false');
                checkoutModal.style.display = 'flex';
            }
            document.body.style.overflow = 'hidden';
            if (typeof globalThis.triggerModalTypewriter === 'function') globalThis.triggerModalTypewriter('checkoutModal');
        }
        if (typeof window !== 'undefined' && window.analytics && typeof window.analytics.trackCheckoutStart === 'function') {
            window.analytics.trackCheckoutStart(currentCart);
        }
        if (hasAction('warmupBackendServer')) invokeAction('warmupBackendServer', true);
        if (typeof globalThis.updateProposeAndCheckoutFields === 'function') globalThis.updateProposeAndCheckoutFields();
        if (typeof globalThis.initTurnstileWidgets === 'function') setTimeout(globalThis.initTurnstileWidgets, 100);

        const orderNameEl = /** @type {(HTMLInputElement & Record<string, any>) | null} */ (document.getElementById('orderName'));
        if (orderNameEl) {
            if (hasAction('attachFullNameAutoCapitalize')) {
                invokeAction('attachFullNameAutoCapitalize', orderNameEl);
            } else if (!orderNameEl._lettersOnlyBound) {
                orderNameEl._lettersOnlyBound = true;
                orderNameEl.addEventListener('input', function() {
                    this.value = this.value.replace(/[^a-zA-Zа-яА-ЯёЁіІїЇєЄґҐ\s\-'\u2019]/g, '');
                });
            }

            if (typeof orderNameEl.addEventListener === 'function' && !orderNameEl._autofillShieldBound) {
                orderNameEl._autofillShieldBound = true;
                if (orderNameEl.value && typeof orderNameEl.value.trim === 'function' && orderNameEl.value.trim()) {
                    orderNameEl._lastExplicitValue = orderNameEl.value.trim();
                }
                orderNameEl.addEventListener('input', () => {
                    if (document.activeElement === orderNameEl) {
                        orderNameEl.dataset.userTyped = '1';
                        orderNameEl._lastExplicitValue = orderNameEl.value;
                    } else if (orderNameEl._lastExplicitValue && orderNameEl.value !== orderNameEl._lastExplicitValue) {
                        orderNameEl.value = orderNameEl._lastExplicitValue;
                        saveCheckoutDraft();
                    }
                });
            }
        }

        /** @type {ReturnType<typeof setTimeout> | null} */
        let draftSaveTimer = null;
        const debouncedSaveCheckoutDraft = () => {
            if (draftSaveTimer !== null) clearTimeout(draftSaveTimer);
            draftSaveTimer = setTimeout(() => {
                draftSaveTimer = null;
                saveCheckoutDraft();
            }, 250);
        };
        const flushSaveCheckoutDraft = () => {
            if (draftSaveTimer !== null) {
                clearTimeout(draftSaveTimer);
                draftSaveTimer = null;
            }
            saveCheckoutDraft();
        };

        ['orderName', 'orderPhone', 'orderCity', 'orderBranch'].forEach(fieldId => {
            const el = /** @type {(HTMLElement & Record<string, any>) | null} */ (document.getElementById(fieldId));
            if (el && !el._draftBound) {
                el._draftBound = true;
                el.addEventListener('input', debouncedSaveCheckoutDraft);
                el.addEventListener('blur', flushSaveCheckoutDraft);
                el.addEventListener('change', flushSaveCheckoutDraft);
            }
        });

        const promoEl = /** @type {(HTMLInputElement & Record<string, any>) | null} */ (document.getElementById('promoInput'));
        if (promoEl && !promoEl._guardBound && typeof promoEl.addEventListener === 'function') {
            promoEl._guardBound = true;
            promoEl.addEventListener('change', sanitizePromoField);
            promoEl.addEventListener('focus', sanitizePromoField);
            promoEl.addEventListener('animationstart', sanitizePromoField);
            promoEl.addEventListener('input', () => {
                if (document.activeElement !== promoEl) sanitizePromoField();
            });
        }

        hideNPDropdowns();

        const activeProfile = getRuntimeProfile();
        const deliveryStore = getRuntimeStorage();
        const cachedDelivery = deliveryStore ? deliveryStore.getJSON('nisha_profile_delivery', null) : null;
        const cachedRefs = deliveryStore ? deliveryStore.getJSON('nisha_profile_delivery_refs', null) : null;

        const profFullNameEl = /** @type {HTMLInputElement | null} */ (document.getElementById('profileDeliveryFullName') || document.getElementById('modalProfileDeliveryFullName'));
        const profPhoneEl = /** @type {HTMLInputElement | null} */ (document.getElementById('profilePhone') || document.getElementById('modalProfilePhone'));
        const profCityEl = /** @type {HTMLInputElement | null} */ (document.getElementById('profileDeliveryCity') || document.getElementById('modalProfileDeliveryCity'));
        const profBranchEl = /** @type {HTMLInputElement | null} */ (document.getElementById('profileDeliveryBranch') || document.getElementById('modalProfileDeliveryBranch'));
        const profAddrEl = /** @type {HTMLInputElement | null} */ (document.getElementById('profileDeliveryAddress') || document.getElementById('modalProfileDeliveryAddress'));

        const profileFullName = (activeProfile?.full_name || cachedDelivery?.full_name || profFullNameEl?.value || '').trim();
        const profilePhone = (activeProfile?.phone || window.userProfile?.phone || profPhoneEl?.value || (deliveryStore ? (deliveryStore.get('nisha_last_phone') || deliveryStore.get('user_phone')) : '') || '').trim();
        const profileAddress = (activeProfile?.delivery_address || cachedDelivery?.delivery_address || profAddrEl?.value || '').trim();
        const profCityVal = (profCityEl?.value || '').trim();
        const profBranchVal = (profBranchEl?.value || activeProfile?.delivery_branch || cachedDelivery?.delivery_branch || '').trim();

        const parsed = (typeof globalThis.parseDeliveryAddress === 'function')
            ? globalThis.parseDeliveryAddress(profileAddress)
            : (hasAction('parseDeliveryAddress') ? invokeAction('parseDeliveryAddress', profileAddress) : null);
        const pCity = (parsed && parsed.city) ? parsed.city : (profCityVal || profileAddress);
        const pBranch = (parsed && parsed.branch) ? parsed.branch : profBranchVal;

        const savedCityRef = activeProfile?.delivery_city_ref || cachedRefs?.cityRef || cachedDelivery?.delivery_city_ref || window.profileSelectedCityRef?.desktop || window.profileSelectedCityRef?.modal || '';
        const savedBranchRef = activeProfile?.delivery_branch_ref || cachedRefs?.branchRef || cachedDelivery?.delivery_branch_ref || window.profileSelectedBranchRef?.desktop || window.profileSelectedBranchRef?.modal || '';

        const nameInput = /** @type {(HTMLInputElement & Record<string, any>) | null} */ (document.getElementById('orderName'));
        const phoneInput = /** @type {HTMLInputElement | null} */ (document.getElementById('orderPhone'));
        const cityInput = /** @type {(HTMLInputElement & Record<string, any>) | null} */ (document.getElementById('orderCity'));
        const branchInput = /** @type {(HTMLInputElement & Record<string, any>) | null} */ (document.getElementById('orderBranch'));

        const alreadyFilled = !!(cityInput && cityInput.value.trim() && branchInput && branchInput.value.trim() && ((typeof window !== 'undefined' && window.selectedCityRef) || cartState.selectedCityRef));

        if (alreadyFilled) {
            if (branchInput) branchInput.readOnly = false;
            if (nameInput && !nameInput.value.trim() && profileFullName) nameInput.value = profileFullName;
            if (phoneInput && !phoneInput.value.trim() && profilePhone) {
                if (typeof globalThis.formatPhoneInput === 'function') globalThis.formatPhoneInput(phoneInput, profilePhone);
                else phoneInput.value = profilePhone;
            } else if (phoneInput && phoneInput.value.trim() && typeof globalThis.formatPhoneInput === 'function') {
                globalThis.formatPhoneInput(phoneInput);
            }
        } else {
            restoreCheckoutDraft();

            if (nameInput && !nameInput.value.trim() && profileFullName) {
                nameInput.value = profileFullName;
                nameInput._lastExplicitValue = profileFullName;
            }

            if (phoneInput && !phoneInput.value.trim() && profilePhone) {
                if (typeof globalThis.formatPhoneInput === 'function') globalThis.formatPhoneInput(phoneInput, profilePhone);
                else phoneInput.value = profilePhone;
            } else if (phoneInput && phoneInput.value.trim() && typeof globalThis.formatPhoneInput === 'function') {
                globalThis.formatPhoneInput(phoneInput);
            }

            if (cityInput && !cityInput.value.trim()) {
                if (pCity) {
                    cityInput.value = pCity;
                    if (savedCityRef) setSelectedCityRefState(savedCityRef);
                } else {
                    const store = getRuntimeStorage();
                    const pastOrder = store ? store.getJSON('nisha_checkout_data', null) : null;
                    if (pastOrder && pastOrder.city) {
                        cityInput.value = pastOrder.city;
                        if (pastOrder.cityRef) setSelectedCityRefState(pastOrder.cityRef);
                    } else {
                        autoDetectCity();
                    }
                }
            }

            if (cityInput && cityInput.value.trim() && branchInput) {
                branchInput.readOnly = false;
            }

            if (branchInput && !branchInput.value.trim()) {
                if (pBranch) {
                    branchInput.value = pBranch;
                    branchInput.readOnly = false;
                    if (savedBranchRef) setSelectedBranchRefState(savedBranchRef);
                } else {
                    const store = getRuntimeStorage();
                    const pastOrder = store ? store.getJSON('nisha_checkout_data', null) : null;
                    if (pastOrder && pastOrder.branch && (!pastOrder.city || pastOrder.city === (cityInput?.value || '').trim())) {
                        branchInput.value = pastOrder.branch;
                        branchInput.readOnly = false;
                        if (pastOrder.branchRef) setSelectedBranchRefState(pastOrder.branchRef);
                    }
                }
            }
        }

        const currentCityVal = (cityInput?.value || '').trim();
        const currentBranchVal = (branchInput?.value || '').trim();

        if (currentCityVal) {
            if (!((typeof window !== 'undefined' && window.selectedCityRef) || cartState.selectedCityRef)) {
                ensureCityRef().then(ref => {
                    if (!ref) return;
                    const bVal = (branchInput?.value || '').trim();
                    if (bVal && !((typeof window !== 'undefined' && window.selectedBranchRef) || cartState.selectedBranchRef)) {
                        ensureBranchRef(bVal).catch(() => {});
                    } else {
                        loadNPBranches('', false).catch(() => {});
                    }
                    hideNPDropdowns();
                }).catch(() => {});
            } else {
                if (currentBranchVal && !((typeof window !== 'undefined' && window.selectedBranchRef) || cartState.selectedBranchRef)) {
                    ensureBranchRef(currentBranchVal).catch(() => {});
                } else {
                    if ((typeof window !== 'undefined' && window.selectedBranchRef) || cartState.selectedBranchRef) {
                        calculateDeliveryCost();
                    }
                    loadNPBranches('', false).catch(() => {});
                }
            }
        }

        if (nameInput && nameInput.value.trim()) {
            nameInput._lastExplicitValue = nameInput.value.trim();
        }

        const runPostOpenSync = () => {
            sanitizePromoField();
            updateNPClearButtons();
            hideNPDropdowns();
        };
        sanitizePromoField();
        updateNPClearButtons();
        if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(runPostOpenSync);
        }
        if (cartState._postOpenAutofillTimer) {
            clearTimeout(cartState._postOpenAutofillTimer);
        }
        cartState._postOpenAutofillTimer = setTimeout(() => {
            cartState._postOpenAutofillTimer = null;
            runPostOpenSync();
        }, 450);

        if (branchInput && !branchInput._unlockBound) {
            branchInput._unlockBound = true;
            const unlockOnly = () => {
                const cVal = (/** @type {HTMLInputElement | null} */ (document.getElementById('orderCity')))?.value.trim();
                if (cVal && cVal.length >= 2) {
                    branchInput.readOnly = false;
                }
            };
            const unlockAndLoad = () => {
                const cVal = (/** @type {HTMLInputElement | null} */ (document.getElementById('orderCity')))?.value.trim();
                if (cVal && cVal.length >= 2) {
                    branchInput.readOnly = false;
                    globalThis.scrollNPFieldIntoModalView(branchInput);
                    const bd = document.getElementById('branchDropdown');
                    if (!bd || bd.style.display !== 'block') {
                        loadNPBranches('', true);
                    }
                }
            };
            branchInput.addEventListener('click', unlockAndLoad);
            branchInput.addEventListener('touchstart', unlockOnly, { passive: true });
        }

        if (cityInput && !cityInput._scrollBound) {
            cityInput._scrollBound = true;
            cityInput.addEventListener('focus', () => {
                globalThis.scrollNPFieldIntoModalView(cityInput);
            });
        }

        if (branchInput && !branchInput._enterBound) {
            branchInput._enterBound = true;
            branchInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    const bd = document.getElementById('branchDropdown');
                    if (bd) {
                        const firstItem = /** @type {(HTMLElement & Record<string, any>) | null} */ (bd.querySelector('.branch-item, div[data-branch-ref]'));
                        if (firstItem && !window.selectedBranchRef) {
                            if (typeof firstItem._selectItem === 'function') {
                                firstItem._selectItem();
                            } else if (typeof firstItem.click === 'function') {
                                firstItem.click();
                            }
                        }
                        bd.style.display = 'none';
                    }
                    branchInput.blur();
                }
            });
        }

        if (cityInput && !cityInput._enterBound) {
            cityInput._enterBound = true;
            cityInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    const cd = document.getElementById('cityDropdown');
                    if (cd) {
                        const firstCity = /** @type {(HTMLElement & Record<string, any>) | null} */ (cd.querySelector('.city-item, div'));
                        if (firstCity && !window.selectedCityRef) {
                            if (typeof firstCity._selectItem === 'function') {
                                firstCity._selectItem();
                            } else if (typeof firstCity.click === 'function') {
                                firstCity.click();
                            }
                        }
                        cd.style.display = 'none';
                    }
                    cityInput.blur();
                }
            });
        }

        const saveWrap = document.getElementById('saveDeliveryToProfileWrap');
        const isAuth = !!getRuntimeUser();
        if (saveWrap) {
            saveWrap.style.display = isAuth ? 'flex' : 'none';
        }

        if ((/** @type {HTMLInputElement | null} */ (document.getElementById('orderPhone')))?.value && typeof globalThis.checkPhoneAuth === 'function') {
            globalThis.checkPhoneAuth();
        }

        if (cartState.selectedCityRef && cartState.selectedBranchRef && getActiveCart().length > 0) {
            calculateDeliveryCost();
        }
    } finally {
        btn.textContent = originalText;
        btn.style.pointerEvents = 'auto';
        setTimeout(() => { cartState.isCheckoutOpening = false; }, 400);
    }
}

/**
 * Единый обработчик кликов и тапов вне выпадающих меню (города, отделения, оплата, корзина, язык).
 * @param {Event} e
 */
export function handleDropdownsOutsideClick(e) {
    const target = /** @type {Element | null} */ (e && e.target);
    if (!target || typeof target.closest !== 'function') return;
    if (!target.closest('#orderCity') && !target.closest('#cityDropdown') && !target.closest('#clearOrderCityBtn')) {
        const cd = document.getElementById('cityDropdown');
        if (cd) cd.style.display = 'none';
    }
    if (!target.closest('#orderBranch') && !target.closest('#branchDropdown') && !target.closest('#clearOrderBranchBtn')) {
        const bd = document.getElementById('branchDropdown');
        if (bd) bd.style.display = 'none';
    }
    if (!target.closest('#paymentDisplay') && !target.closest('#paymentDropdown')) {
        closePaymentDropdown();
    }
    if (!target.closest('#cartInfoWrapper') && !target.closest('#cartDropdown')) {
        const cartDrop = document.getElementById('cartDropdown');
        if (cartDrop && cartDrop.classList.contains('active')) {
            if (hasAction('closeCartDropdown')) {
                invokeAction('closeCartDropdown');
            } else {
                cartDrop.classList.remove('active');
                clearDropdownInlineStyles(cartDrop);
                const panel = document.getElementById('cartPanel');
                if (panel) panel.classList.remove('dropdown-open');
                const fab = /** @type {HTMLElement | null} */ (document.querySelector('.fab-propose'));
                if (fab) {
                    fab.style.removeProperty('display');
                    fab.style.removeProperty('opacity');
                    fab.style.removeProperty('pointer-events');
                }
            }
        }
    }
    if (!target.closest('#footerLangWrapper')) {
        const langWrap = document.getElementById('footerLangWrapper');
        if (langWrap) {
            langWrap.classList.remove('active');
            const menu = langWrap.querySelector('.footer-lang-menu');
            if (menu) invokeAction('detachFloatingPopover', menu);
        }
    }
}

if (typeof document !== 'undefined') {
    if (typeof window !== 'undefined' && 'PointerEvent' in window) {
        document.addEventListener('pointerdown', handleDropdownsOutsideClick, { passive: true });
    } else {
        document.addEventListener('mousedown', handleDropdownsOutsideClick);
        document.addEventListener('touchstart', handleDropdownsOutsideClick, { passive: true });
    }
}

registerActions({
    sanitizePromoField,
    saveCheckoutDraft,
    restoreCheckoutDraft,
    clearCheckoutDraft,
    closePaymentDropdown,
    normalizePaymentMethodRu,
    selectPaymentMethod,
    togglePaymentDropdown,
    applyPromoCode,
    openCheckoutModal
});

if (typeof window !== 'undefined') {
    window.clearCheckoutDraft = clearCheckoutDraft;
}
