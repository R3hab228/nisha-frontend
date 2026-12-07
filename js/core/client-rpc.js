// @ts-check
// ==========================================
// NISHA CLIENT RPC (серверные замены прямых вызовов Supabase RPC)
// ==========================================
// Просмотры товара и проверка занятости контакта идут через бэкенд: там действуют лимиты, а права на сами
// функции у клиентских ролей отозваны. Любая ошибка сети не должна ломать интерфейс, поэтому помощники
// возвращают null вместо исключения.

import { getRuntimeApiClient } from './runtime-env.js';

/**
 * Засчитывает просмотр товара. Возвращает актуальное число просмотров или null, если просмотр не засчитан.
 * @param {string} itemId
 * @param {string} viewerId
 * @returns {Promise<number | null>}
 */
export async function recordItemView(itemId, viewerId) {
    const api = getRuntimeApiClient();
    if (!api) return null;
    try {
        const res = await api.post('/api/item-view', { itemId, viewerId }, { timeout: 8000, retries: 0 });
        if (!res || res.success !== true) return null;
        const views = Number(res.views);
        return res.views !== null && Number.isFinite(views) ? views : null;
    } catch {
        return null;
    }
}

/**
 * Проверяет, свободен ли телефон/Telegram. true/false - ответ сервера; null - проверить не удалось
 * (сеть, лимит, нет сессии): вызывающий код пропускает проверку, как и раньше при ошибке RPC.
 * @param {'phone' | 'tg'} type
 * @param {string} value
 * @returns {Promise<boolean | null>}
 */
export async function checkContactAvailable(type, value) {
    const api = getRuntimeApiClient();
    if (!api) return null;
    try {
        const res = await api.post('/api/profile/check-contact', { type, value }, { timeout: 8000, retries: 0 });
        if (!res || res.success !== true || typeof res.available !== 'boolean') return null;
        return res.available;
    } catch {
        return null;
    }
}
