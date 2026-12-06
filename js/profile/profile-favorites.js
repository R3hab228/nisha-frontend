// @ts-check
// ==========================================
// NISHA PROFILE FAVORITES / LIKES MODULE
// ==========================================

import {
    profileState,
    getSupabase,
    getStore,
    getCatalog,
    tProfile,
    notifyToast,
    getGlobalFn,
    bindWindowFn,
    syncProfileFavoritesCounters
} from './profile-state.js';
import { getRuntimeOpenedItem } from '../core/runtime-env.js';
import { isBrowserOffline, isNetworkError, onBackOnline } from '../core/offline-sync.js';

let isTogglingFav = false; // Защита от двойного клика

// ==========================================
// ОФЛАЙН-ИЗБРАННОЕ
// Без сети звёздочка ставится/снимается сразу, а изменение ложится в очередь
// (по товару хранится только последнее действие) и уходит в БД, когда сеть вернётся.
// ==========================================
export const FAV_PENDING_KEY = 'nisha_fav_pending';
let isFlushingFavs = false;

/**
 * @typedef {{ id: string|number, fav: boolean, userId: string }} PendingFav
 */

/**
 * @returns {PendingFav[]}
 */
export function readPendingFavorites() {
    const store = getStore();
    const raw = (store && typeof store.getJSON === 'function') ? store.getJSON(FAV_PENDING_KEY, []) : [];
    if (!Array.isArray(raw)) return [];
    return raw.filter((/** @type {any} */ p) => p && p.id != null && typeof p.fav === 'boolean' && typeof p.userId === 'string');
}

/**
 * @param {PendingFav[]} list
 */
function writePendingFavorites(list) {
    const store = getStore();
    if (store && typeof store.setJSON === 'function') store.setJSON(FAV_PENDING_KEY, list);
}

/**
 * Ставит изменение избранного в очередь (по товару хранится только последнее действие).
 * @param {string|number} itemId
 * @param {boolean} fav
 */
export function queuePendingFavorite(itemId, fav) {
    const userId = profileState.currentUser && profileState.currentUser.id;
    if (!userId) return;
    const list = readPendingFavorites().filter(p => !(p.userId === userId && String(p.id) === String(itemId)));
    list.push({ id: itemId, fav, userId });
    writePendingFavorites(list);
}

/**
 * Накладывает ещё не отправленные изменения текущего пользователя на список из БД,
 * чтобы загрузка с сервера не стёрла то, что человек отметил без сети.
 * @param {any[]} serverFavs
 * @returns {any[]}
 */
export function applyPendingFavorites(serverFavs) {
    const userId = profileState.currentUser && profileState.currentUser.id;
    let next = Array.isArray(serverFavs) ? [...serverFavs] : [];
    if (!userId) return next;
    for (const p of readPendingFavorites()) {
        if (p.userId !== userId) continue;
        const has = next.some(id => String(id) === String(p.id));
        if (p.fav && !has) next.push(p.id);
        if (!p.fav && has) next = next.filter(id => String(id) !== String(p.id));
    }
    return next;
}

/**
 * Досылает очередь офлайн-изменений избранного в БД. Сетевая ошибка оставляет запись в очереди,
 * прочие (товар удалён, уже в избранном) убирают её, чтобы очередь не застревала навсегда.
 * @returns {Promise<number>} сколько изменений отправлено
 */
export async function flushPendingFavorites() {
    if (isFlushingFavs || isBrowserOffline()) return 0;
    const user = profileState.currentUser;
    const sb = getSupabase();
    if (!user || !sb) return 0;
    const mine = readPendingFavorites().filter(p => p.userId === user.id);
    if (mine.length === 0) return 0;

    isFlushingFavs = true;
    let sent = 0;
    /** @type {PendingFav[]} */
    const done = [];
    try {
        for (const p of mine) {
            try {
                const res = p.fav
                    ? await sb.from('favorites').insert([{ user_id: user.id, item_id: p.id }])
                    : await sb.from('favorites').delete().match({ user_id: user.id, item_id: p.id });
                const err = res && res.error;
                if (err && isNetworkError(err)) break;
                // 23505 — уже в избранном (например, отмечено с другого устройства): считаем успехом
                if (!err || err.code === '23505') sent++;
                done.push(p);
            } catch (err) {
                if (isNetworkError(err)) break;
                done.push(p);
            }
        }
    } finally {
        isFlushingFavs = false;
        if (done.length > 0) {
            // Перечитываем очередь: пока шла отправка, человек мог снова нажать звёздочку —
            // такую (новую) запись не трогаем.
            const rest = readPendingFavorites().filter(p => !done.some(d =>
                d.userId === p.userId && String(d.id) === String(p.id) && d.fav === p.fav));
            writePendingFavorites(rest);
        }
    }
    if (sent > 0) {
        notifyToast(tProfile('messages.offline_synced', 'Сеть вернулась — изменения сохранены'), 'success');
    }
    return sent;
}
bindWindowFn('flushPendingFavorites', flushPendingFavorites);

onBackOnline(() => { flushPendingFavorites(); });

/**
 * Updates the header favorites badge count.
 */
export function updateFavBadge() {
    if (typeof document === 'undefined') return;
    const badge = document.getElementById('favCountBadge');
    const favs = Array.isArray(profileState.favorites) ? profileState.favorites : [];
    if (badge) badge.textContent = `[${favs.length}]`;
}
bindWindowFn('updateFavBadge', updateFavBadge);

/**
 * Persists favorites to storage/reactive store and syncs profile counters + badge.
 * @param {any[]} nextFavs
 */
function persistFavoritesCache(nextFavs) {
    profileState.favorites = nextFavs;
    const store = getStore();
    if (store && typeof store.setJSON === 'function') {
        store.setJSON('nisha_cached_favorites', nextFavs);
    }
    syncProfileFavoritesCounters(nextFavs);
    updateFavBadge();
}

/**
 * Loads authenticated user's favorite item IDs from Supabase and syncs UI/filter state.
 */
export async function loadFavorites() {
    if (!profileState.currentUser) return;
    const sb = getSupabase();
    if (!sb) return;

    const { data, error } = await sb.from('favorites').select('item_id').eq('user_id', profileState.currentUser.id);
    if (data && !error) {
        const nextFavs = applyPendingFavorites(data.map((/** @type {any} */ f) => f.item_id));
        persistFavoritesCache(nextFavs);
        flushPendingFavorites();

        if (window.showingOnlyFavs && typeof globalThis.applyFilters === 'function') {
            globalThis.applyFilters();
        } else if (window.showingOnlyFavs) {
            getGlobalFn('applyFilters')?.();
        }
    } else {
        updateFavBadge();
    }
}
bindWindowFn('loadFavorites', loadFavorites);

/**
 * Executes single favorite toggle with 300ms double-click guard, DOM star sync, and Supabase mutation.
 * @param {string|number} itemId
 */
export async function executeToggleFav(itemId) {
    if (isTogglingFav) return;
    isTogglingFav = true;
    setTimeout(() => { isTogglingFav = false; }, 300);

    const hapticFn = getGlobalFn('triggerHaptic');
    if (hapticFn) hapticFn('light');

    const currentFavs = Array.isArray(profileState.favorites) ? profileState.favorites : [];
    const isFav = currentFavs.includes(itemId);
    const nextFavs = isFav ? currentFavs.filter(id => id !== itemId) : [...currentFavs, itemId];

    persistFavoritesCache(nextFavs);

    if (typeof window !== 'undefined' && window.analytics && typeof window.analytics.trackFavorite === 'function') {
        window.analytics.trackFavorite(itemId, !isFav);
    }

    if (typeof document !== 'undefined') {
        // Звезда в сетке товаров
        const gridStar = document.querySelector(`.item-card[data-id="${itemId}"] .fav-star`);
        if (gridStar) {
            gridStar.classList.toggle('active', !isFav);
        }

        // Звезда в открытой модалке товара
        const opened = getRuntimeOpenedItem();
        if (opened && opened.id === itemId) {
            const modalStar = document.getElementById('modalFavStar');
            if (modalStar) {
                modalStar.classList.toggle('active', !isFav);
            }
        }
    }

    // Синхронизация с БД и уведомление
    const catalog = getCatalog();
    const itemObj = catalog.find(i => i.id === itemId);
    let imgUrl = null;
    if (itemObj) {
        const imgFn = getGlobalFn('getOptimizedImageUrl');
        if (imgFn) imgUrl = imgFn(itemObj, true);
    }

    const sb = getSupabase();
    if (sb && profileState.currentUser && isBrowserOffline()) {
        queuePendingFavorite(itemId, !isFav);
        notifyToast(tProfile('messages.fav_offline_saved', 'Нет сети: избранное сохранено, синхронизируем позже'), 'info', imgUrl);
        return;
    }
    if (sb && profileState.currentUser) {
        try {
            if (isFav) {
                const delRes = await sb.from('favorites').delete().match({ user_id: profileState.currentUser.id, item_id: itemId });
                if (delRes && delRes.error) throw delRes.error;
                const favToastDelFn = getGlobalFn('showFavoriteToast');
                if (favToastDelFn) {
                    favToastDelFn(itemObj, false, imgUrl);
                } else {
                    notifyToast(tProfile('messages.fav_remove', 'Удалено из избранного'), 'success', imgUrl);
                }
            } else {
                const insRes = await sb.from('favorites').insert([{ user_id: profileState.currentUser.id, item_id: itemId }]);
                if (insRes && insRes.error) throw insRes.error;
                const favToastAddFn = getGlobalFn('showFavoriteToast');
                if (favToastAddFn) {
                    favToastAddFn(itemObj, true, imgUrl);
                } else {
                    notifyToast(tProfile('messages.fav_add', 'Добавлено в избранное'), 'success', imgUrl);
                }
            }
        } catch (err) {
            if (isNetworkError(err)) {
                // Сеть пропала посреди запроса: оставляем звёздочку и досылаем позже
                queuePendingFavorite(itemId, !isFav);
                notifyToast(tProfile('messages.fav_offline_saved', 'Нет сети: избранное сохранено, синхронизируем позже'), 'info', imgUrl);
                return;
            }
            console.error('Ошибка лайка:', err);
            // Откатываем оптимистичное состояние при ошибке записи в БД
            persistFavoritesCache(currentFavs);
            if (typeof document !== 'undefined') {
                const gridStar = document.querySelector(`.item-card[data-id="${itemId}"] .fav-star`);
                if (gridStar) gridStar.classList.toggle('active', isFav);
                const opened = getRuntimeOpenedItem();
                if (opened && opened.id === itemId) {
                    const modalStar = document.getElementById('modalFavStar');
                    if (modalStar) modalStar.classList.toggle('active', isFav);
                }
            }
            notifyToast(tProfile('messages.fav_sync_error', 'Не удалось сохранить избранное'), 'error');
        }
    }
}

/**
 * Handles favorite toggle button click under Web Lock protection when available.
 * @param {Event|null} event
 * @param {string|number} itemId
 */
export async function toggleFav(event, itemId) {
    getGlobalFn('triggerVibration')?.(150);
    if (event) {
        event.preventDefault();
        event.stopPropagation();
    }

    if (!profileState.currentUser) {
        notifyToast(tProfile('messages.cart_error_auth', 'Пожалуйста, войдите в аккаунт'), 'error');
        return;
    }

    const lockFn = getGlobalFn('withWebLock');
    if (lockFn) {
        return await lockFn('nisha_fav_lock', async () => executeToggleFav(itemId));
    }
    return await executeToggleFav(itemId);
}
bindWindowFn('toggleFav', toggleFav);

/**
 * Toggles the catalog "only favorites" filter view.
 */
export function filterFavorites() {
    if (!profileState.currentUser) {
        notifyToast(tProfile('messages.cart_error_auth', 'Пожалуйста, войдите в аккаунт'), 'error');
        return;
    }
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
        window.scrollTo(0, 0);
    }
    const currentFavState = window.showingOnlyFavs || false;
    window.showingOnlyFavs = !currentFavState;
    const store = getStore();
    if (store && store.session) {
        store.session.set('nisha_showing_favs', window.showingOnlyFavs);
    } else {
        try {
            if (typeof sessionStorage !== 'undefined') {
                sessionStorage.setItem('nisha_showing_favs', window.showingOnlyFavs);
            }
        } catch {}
    }

    if (typeof document !== 'undefined') {
        const favNav = document.getElementById('favNav');
        if (favNav) favNav.style.color = window.showingOnlyFavs ? '#fff' : 'var(--accent-yellow)';
    }

    const applyFiltersFn = getGlobalFn('applyFilters');
    if (applyFiltersFn) {
        return applyFiltersFn(false, false);
    }
}
bindWindowFn('filterFavorites', filterFavorites);
