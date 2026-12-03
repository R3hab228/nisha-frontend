// @ts-check
// ==========================================
// NISHA DROP — WEB SHARE TARGET INBOX
// «Поделиться → NISHA» в галерее телефона: sw.js принимает файлы и открывает
// /?action=drop&share=<id>. Здесь забираем их из временного кэша, открываем окно Drop
// и добавляем фото в заявку (сжатие, HEIC, превью — как при обычном выборе файлов).
// ==========================================

import { tSafe } from '../core/runtime-env.js';
import { hasAction, invokeAction } from '../core/action-registry.js';

export const SHARE_CACHE = 'nisha-share-target';
export const SHARE_PREFIX = '/__share-target/';
export const SHARE_MAX_FILES = 5;
/** Служебные значения параметра share (не id): нет фото / ошибка SW / SW не было. */
const SHARE_STATUSES = new Set(['empty', 'error', 'nosw']);
const SHARE_ID_RE = /^[a-z0-9]{6,32}$/;

/**
 * @typedef {{ files: File[], total: number }} SharedPayload
 */

/**
 * Забирает присланные файлы из кэша и сразу удаляет их (повторно открыть ту же ссылку — пусто).
 * @param {string} id
 * @returns {Promise<SharedPayload|null>} null — если данных нет (устарели, уже забраны, нет Cache API)
 */
export async function takeSharedFiles(id) {
    if (!SHARE_ID_RE.test(String(id || ''))) return null;
    if (typeof caches === 'undefined' || typeof caches.open !== 'function') return null;
    const cache = await caches.open(SHARE_CACHE);
    const indexKey = `${SHARE_PREFIX}${id}/index`;
    const indexRes = await cache.match(indexKey);
    if (!indexRes) return null;

    /** @type {any} */
    let meta = null;
    try { meta = await indexRes.json(); } catch {}
    const list = meta && Array.isArray(meta.files) ? meta.files.slice(0, SHARE_MAX_FILES) : [];
    /** @type {File[]} */
    const files = [];
    for (const entry of list) {
        if (!entry || typeof entry.key !== 'string' || !entry.key.startsWith(`${SHARE_PREFIX}${id}/`)) continue;
        const res = await cache.match(entry.key);
        if (!res) continue;
        const blob = await res.blob();
        const type = String(entry.type || blob.type || '');
        files.push(new File([blob], String(entry.name || 'photo.jpg'), {
            type,
            lastModified: Number(entry.lastModified) || Date.now()
        }));
    }

    // Удаляем всё, что относится к этой отправке
    const keys = await cache.keys();
    await Promise.all(keys
        .filter(req => new URL(req.url).pathname.startsWith(`${SHARE_PREFIX}${id}/`))
        .map(req => cache.delete(req)));

    const total = meta && Number(meta.total) > 0 ? Number(meta.total) : files.length;
    return { files, total };
}

/**
 * @param {string} msg
 * @param {'success'|'error'|'info'} type
 */
function toast(msg, type) {
    if (hasAction('showToast')) invokeAction('showToast', msg, type);
    else if (typeof window !== 'undefined' && typeof window.showToast === 'function') window.showToast(msg, type);
}

/**
 * Открывает окно Drop. Модуль Drop грузится лениво — заглушка сама его подтянет.
 * @returns {Promise<void>}
 */
async function openDrop() {
    if (hasAction('openProposeModal')) {
        await invokeAction('openProposeModal');
    } else if (typeof window !== 'undefined' && typeof window.openProposeModal === 'function') {
        await window.openProposeModal();
    }
}

/**
 * Обработка запуска «Поделиться → NISHA»: открыть Drop и добавить фото.
 * @param {string|null} share значение параметра share из URL (id или статус)
 * @returns {Promise<number>} сколько файлов добавлено
 */
export async function openDropFromShare(share) {
    const value = String(share || '');
    await openDrop();

    if (!value) return 0;
    const failedMsg = tSafe('propose.share_failed', 'Не удалось получить фото — добавьте их вручную');
    if (SHARE_STATUSES.has(value)) {
        toast(value === 'empty'
            ? tSafe('propose.share_empty', 'Среди отправленного нет фото или видео — добавьте их вручную')
            : failedMsg, 'error');
        return 0;
    }

    /** @type {SharedPayload|null} */
    let payload = null;
    try {
        payload = await takeSharedFiles(value);
    } catch (err) {
        console.warn('[Drop] Share Target: не удалось прочитать файлы', err);
    }
    if (!payload || payload.files.length === 0) {
        toast(failedMsg, 'error');
        return 0;
    }

    if (hasAction('handleNewProposalFiles')) {
        await invokeAction('handleNewProposalFiles', payload.files);
    } else if (typeof window !== 'undefined' && typeof window.handleNewProposalFiles === 'function') {
        await window.handleNewProposalFiles(payload.files);
    }

    const added = payload.files.length;
    if (payload.total > added) {
        toast(tSafe('propose.share_partial', { added, total: payload.total, defaultValue: `Добавлено ${added} из ${payload.total}: максимум 5 файлов, только фото и видео до 60 МБ` }), 'info');
    } else {
        toast(tSafe('propose.share_added', { count: added, defaultValue: `Фото добавлены в заявку: ${added}` }), 'success');
    }
    return added;
}
