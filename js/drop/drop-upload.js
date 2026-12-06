// @ts-check
// ==========================================
// NISHA DROP UPLOAD QUEUE, RETRY & CONCURRENT COMPRESSION
// ==========================================

import { resolveAction } from '../core/action-registry.js';
import { getRuntimeApiClient, getTurnstileApi, tSafe } from '../core/runtime-env.js';
import { compressImage } from './drop-images.js';

/** @type {Promise<any>} */
let proposalUploadChain = Promise.resolve();
let activeProposalUploads = 0;

/** @param {BeforeUnloadEvent} e */
function onProposalBeforeUnload(e) {
    if (activeProposalUploads > 0) {
        e.preventDefault();
        e.returnValue = '';
    }
}

function updateProposalBeforeUnloadListener() {
    if (typeof window === 'undefined') return;
    if (activeProposalUploads > 0) {
        window.addEventListener('beforeunload', onProposalBeforeUnload);
    } else {
        window.removeEventListener('beforeunload', onProposalBeforeUnload);
    }
}

export function resetProposalTurnstileWidget() {
    if (typeof window !== 'undefined') {
        window._turnstilePropToken = null;
    }
    const g = /** @type {any} */ (globalThis);
    const propWidgetId = (typeof g.turnstilePropWidgetId !== 'undefined')
        ? g.turnstilePropWidgetId
        : (typeof window !== 'undefined' ? window.turnstilePropWidgetId : null);
    const tsApi = getTurnstileApi();
    if (tsApi && propWidgetId !== null && propWidgetId !== undefined && typeof tsApi.reset === 'function') {
        try { tsApi.reset(propWidgetId); } catch {}
    }
}

/**
 * Tracks an in-flight proposal upload so `beforeunload` protects active transfers.
 * @template T
 * @param {() => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function withActiveProposalUpload(fn) {
    activeProposalUploads++;
    updateProposalBeforeUnloadListener();
    try {
        return await fn();
    } finally {
        activeProposalUploads = Math.max(0, activeProposalUploads - 1);
        updateProposalBeforeUnloadListener();
    }
}

/**
 * Compresses proposal images concurrently (up to 3 workers) while updating button progress text.
 * @param {Array<any>} proposalItems
 * @param {HTMLElement} btn
 * @returns {Promise<Array<any>>}
 */
export async function compressProposalFilesWithProgress(proposalItems, btn) {
    const allPrecompressed = proposalItems.every((item) => Boolean(item.compressedFile));
    if (allPrecompressed) {
        return proposalItems.map((item) => item.compressedFile);
    }

    const compressText = tSafe('propose.compressing', { defaultValue: 'СЖАТИЕ ФОТО' });
    let compressedDone = proposalItems.filter((item) => Boolean(item.compressedFile)).length;
    btn.textContent = `[ ${compressText}: ${compressedDone}/${proposalItems.length} ]`;

    const compressedFiles = new Array(proposalItems.length);
    const COMPRESS_CONCURRENCY = 3;
    let nextIndex = 0;

    const compressWorker = async () => {
        while (nextIndex < proposalItems.length) {
            const idx = nextIndex++;
            const item = proposalItems.at(idx);
            if (item.compressedFile) {
                compressedFiles[idx] = item.compressedFile;
                continue;
            }
            const result = item.compressedPromise
                ? await item.compressedPromise
                : await compressImage(item.file);
            item.compressedFile = result;
            compressedFiles[idx] = result;
            compressedDone++;
            btn.textContent = `[ ${compressText}: ${compressedDone}/${proposalItems.length} ]`;
        }
    };

    await Promise.all(
        Array.from({ length: Math.min(COMPRESS_CONCURRENCY, proposalItems.length) }, compressWorker)
    );
    return compressedFiles;
}

/**
 * @param {FormData} formData
 * @param {number} [maxAttempts=3]
 */
export async function sendProposalFormDataWithRetry(formData, maxAttempts = 3) {
    let lastError = null;
    const sleepFn = resolveAction('sleep') || ((/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms)));

    const client = /** @type {any} */ (getRuntimeApiClient());
    if (!client || typeof client.fetchRaw !== 'function') {
        throw new Error('API client unavailable');
    }

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
            const res = await client.fetchRaw('/api/propose-files', {
                method: 'POST',
                body: formData,
                timeout: 45000,
                retries: 0
            });
            if (res.ok) {
                return true;
            }
            const errText = await res.text().catch(() => '');
            lastError = new Error(`HTTP ${res.status}: ${errText}`);
            console.warn(`[PROPOSAL UPLOAD] Attempt ${attempt}/${maxAttempts} failed:`, lastError.message);
            // Одноразовый Turnstile-токен и 4xx ошибки клиента не должны повторяться с тем же FormData
            if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
                if (res.status === 403) resetProposalTurnstileWidget();
                throw lastError;
            }
        } catch (err) {
            lastError = err;
            const errMsg = err instanceof Error ? err.message : String(err || '');
            if (err && /^HTTP 4\d\d:/.test(errMsg) && !/^HTTP (408|429):/.test(errMsg)) {
                throw err;
            }
            console.warn(`[PROPOSAL UPLOAD] Network error on attempt ${attempt}/${maxAttempts}:`, errMsg);
        }
        if (attempt < maxAttempts) {
            await sleepFn(1500 * attempt);
        }
    }
    throw lastError || new Error('Upload failed');
}

/** @param {FormData} formData */
export function enqueueProposalUpload(formData) {
    activeProposalUploads++;
    updateProposalBeforeUnloadListener();
    proposalUploadChain = proposalUploadChain
        .then(() => sendProposalFormDataWithRetry(formData, 3))
        .catch((err) => {
            console.error('[PROPOSAL BACKGROUND UPLOAD FAILED]', err);
            if (typeof globalThis.showToast === 'function') {
                const errMsg = tSafe('propose.err_network', 'Ошибка отправки вещи на сервер. Проверьте интернет и попробуйте еще раз.');
                globalThis.showToast(errMsg, 'error');
            }
        })
        .finally(() => {
            activeProposalUploads = Math.max(0, activeProposalUploads - 1);
            updateProposalBeforeUnloadListener();
        });
    return proposalUploadChain;
}
