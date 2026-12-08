// @ts-check
// ==========================================
// NISHA CORE — ОПРОСЫ В РАССЫЛКАХ
// Админ создаёт опрос в Telegram-боте, он приходит как обычная рассылка (site_broadcasts.poll_options).
// Голос и результаты идут через бэкенд (/api/broadcast-poll): один голос на аккаунт или устройство.
// ==========================================

import { hasAction, invokeAction } from './action-registry.js';
import { getRuntimeApiClient, getRuntimeFingerprint, getRuntimeStorage, tSafe } from './runtime-env.js';

const MAX_OPTIONS = 6;
const MAX_OPTION_LEN = 60;
const VISITOR_ID_KEY = 'nisha_visitor_id';
/** Сколько показываем результаты после голоса и как долго окно гаснет */
const RESULTS_HOLD_MS = 1400;
const ALREADY_VOTED_HOLD_MS = 800;
const FADE_OUT_MS = 480;

/** @type {Promise<void> | null} */
let stylesPromise = null;

/**
 * Подгружает стили опроса один раз. Не блокирует показ дольше таймаута.
 * @param {number} [timeoutMs=1500]
 * @returns {Promise<void>}
 */
export function ensurePollStyles(timeoutMs = 1500) {
    if (!stylesPromise) {
        stylesPromise = import(/** @type {string} */ ('../../css/lazy-broadcast-poll.css'))
            .then(() => {})
            .catch(() => {});
    }
    return Promise.race([stylesPromise, new Promise(resolve => setTimeout(resolve, timeoutMs))]).then(() => {});
}

/** @param {unknown} value */
function escapeHtml(value) {
    return String(value ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}

/**
 * Варианты ответа из рассылки: 2-6 непустых строк, иначе опроса нет.
 * @param {any} bData
 * @returns {string[]}
 */
export function getPollOptions(bData) {
    const raw = bData && bData.poll_options;
    if (!Array.isArray(raw)) return [];
    const options = raw
        .map(o =>
            String(o ?? '')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, MAX_OPTION_LEN)
        )
        .filter(Boolean);
    return options.length >= 2 && options.length <= MAX_OPTIONS ? options : [];
}

/**
 * Каркас опроса для окна рассылки: кнопки вариантов, интерактив подключает mountBroadcastPolls.
 * @param {any} bData
 * @returns {string}
 */
export function buildPollHtml(bData) {
    const options = getPollOptions(bData);
    const id = bData && typeof bData.id === 'string' ? bData.id : '';
    if (options.length === 0 || !id) return '';
    const buttons = options
        .map(
            (text, idx) =>
                `<button type="button" class="broadcast-poll-opt" data-poll-idx="${idx}"><span class="broadcast-poll-label">${escapeHtml(text)}</span></button>`
        )
        .join('');
    const title = tSafe('broadcast_poll.title', 'ОПРОС');
    return `<div class="broadcast-poll" data-poll-id="${escapeHtml(id)}"><div class="broadcast-poll-head">▸ ${escapeHtml(title)}</div><div class="broadcast-poll-options" role="group">${buttons}</div><div class="broadcast-poll-status" role="status" aria-live="polite"></div></div>`;
}

/**
 * Идентификатор устройства для гостя. Вошедшего пользователя бэкенд определяет по токену.
 * @returns {string}
 */
export function getPollViewerId() {
    const fp = getRuntimeFingerprint();
    if (fp && !String(fp).startsWith('guest_')) return String(fp);
    const store = getRuntimeStorage();
    try {
        const saved = store && store.get(VISITOR_ID_KEY);
        if (saved) return String(saved);
    } catch {}
    const fresh =
        'user_' +
        (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID().replaceAll('-', '').slice(0, 16)
            : Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
    try {
        if (store) store.set(VISITOR_ID_KEY, fresh);
    } catch {}
    return fresh;
}

/**
 * Рисует результаты на месте кнопок: процент, полоса, отметка выбора.
 * @param {HTMLElement} root
 * @param {{ counts: number[], total: number, myVote: number | null }} data
 */
function renderResults(root, data) {
    const total = Math.max(0, Number(data.total) || 0);
    root.classList.add('is-voted');
    root.classList.remove('is-busy');
    root.querySelectorAll('.broadcast-poll-opt').forEach(node => {
        const btn = /** @type {HTMLButtonElement} */ (node);
        const idx = Number(btn.dataset.pollIdx);
        const votes = Number(data.counts[idx]) || 0;
        const pct = total > 0 ? Math.round((votes / total) * 100) : 0;
        const mine = data.myVote === idx;

        btn.disabled = true;
        btn.classList.toggle('is-mine', mine);
        btn.setAttribute('aria-pressed', mine ? 'true' : 'false');
        btn.title = `${votes}`;

        let fill = btn.querySelector('.broadcast-poll-fill');
        if (!fill) {
            fill = document.createElement('span');
            fill.className = 'broadcast-poll-fill';
            fill.setAttribute('aria-hidden', 'true');
            btn.prepend(fill);
        }
        let pctEl = btn.querySelector('.broadcast-poll-pct');
        if (!pctEl) {
            pctEl = document.createElement('span');
            pctEl.className = 'broadcast-poll-pct';
            btn.append(pctEl);
        }
        pctEl.textContent = `${mine ? '✓ ' : ''}${pct}%`;
        // Следующий кадр, чтобы полоса плавно выросла с нуля
        const fillEl = /** @type {HTMLElement} */ (fill);
        const run = () => fillEl.style.setProperty('--poll-fill', `${pct}%`);
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(run));
        else run();
    });

    const status = /** @type {HTMLElement | null} */ (root.querySelector('.broadcast-poll-status'));
    if (status) {
        status.classList.remove('is-error');
        const totalText = tSafe('broadcast_poll.total', { count: total, defaultValue: `Всего голосов: ${total}` });
        const votedText = tSafe('broadcast_poll.voted', 'Твой голос учтён');
        status.textContent = data.myVote !== null ? `${votedText} · ${totalText}` : totalText;
    }
}

/**
 * @param {HTMLElement} root
 * @param {string} message
 */
function showError(root, message) {
    const status = /** @type {HTMLElement | null} */ (root.querySelector('.broadcast-poll-status'));
    if (!status) return;
    status.classList.add('is-error');
    status.textContent = message;
}

/** @returns {boolean} */
function prefersReducedMotion() {
    try {
        return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
        return false;
    }
}

/** Звук успешного голоса и тост «Спасибо за голос» */
function celebrateVote() {
    try {
        if (hasAction('playSound')) invokeAction('playSound', 'chimes', { kind: 'success' });
    } catch {}
}

function showThanksToast() {
    const message = tSafe('broadcast_poll.thanks', 'Спасибо за голос :)');
    try {
        const toastFn =
            typeof window !== 'undefined' && typeof window.showToast === 'function'
                ? window.showToast
                : hasAction('showToast')
                  ? (/** @type {any[]} */ ...args) => invokeAction('showToast', ...args)
                  : null;
        if (toastFn) toastFn(message, 'success');
    } catch {}
}

/**
 * Даёт секунду посмотреть результаты, затем плавно гасит окно рассылки и закрывает его
 * (закрытие отмечает рассылку просмотренной). Тост появляется, пока окно гаснет.
 * @param {HTMLElement} root
 * @param {{ celebrate: boolean }} opts
 */
function closePollModalSmoothly(root, { celebrate }) {
    const overlay = /** @type {any} */ (
        typeof root.closest === 'function' ? root.closest('.terminal-modal-overlay') : null
    );
    setTimeout(
        () => {
            if (celebrate) showThanksToast();
            if (!overlay || !overlay.isConnected) return;
            const fadeMs = prefersReducedMotion() ? 0 : FADE_OUT_MS;
            overlay.style.pointerEvents = 'none';
            overlay.style.transition = `opacity ${fadeMs}ms ease`;
            overlay.style.opacity = '0';
            const box = overlay.firstElementChild;
            if (box && box.style) {
                box.style.transition = `transform ${fadeMs}ms ease`;
                box.style.transform = 'translateY(8px) scale(0.97)';
            }
            setTimeout(() => {
                if (!overlay.isConnected) return;
                if (typeof overlay._nishaDismiss === 'function') overlay._nishaDismiss();
                if (overlay.isConnected) overlay.remove();
            }, fadeMs + 30);
        },
        celebrate ? RESULTS_HOLD_MS : ALREADY_VOTED_HOLD_MS
    );
}

/**
 * Подключает голосование ко всем опросам внутри окна рассылки.
 * @param {ParentNode} container
 */
export function mountBroadcastPolls(container) {
    const roots = Array.from(container.querySelectorAll('.broadcast-poll'));
    roots.forEach(node => {
        const root = /** @type {HTMLElement} */ (node);
        if (root.dataset.pollMounted === '1') return;
        root.dataset.pollMounted = '1';
        const pollId = root.dataset.pollId || '';
        if (!pollId) return;
        const api = getRuntimeApiClient();
        const viewerId = getPollViewerId();
        let busy = false;

        // Если этот зритель уже голосовал (другая вкладка, прошлый визит), сразу показываем результаты
        if (api) {
            Promise.resolve(
                api.get(`/api/broadcast-poll/${encodeURIComponent(pollId)}?viewerId=${encodeURIComponent(viewerId)}`, {
                    timeout: 8000,
                    retries: 0,
                })
            )
                .then(res => {
                    if (busy || root.classList.contains('is-voted')) return;
                    if (res && res.success && Number.isInteger(res.myVote) && Array.isArray(res.counts)) {
                        renderResults(root, res);
                        closePollModalSmoothly(root, { celebrate: false });
                    }
                })
                .catch(() => {});
        }

        root.addEventListener('click', e => {
            const target = /** @type {Element | null} */ (e.target);
            const btn = target && typeof target.closest === 'function' ? target.closest('.broadcast-poll-opt') : null;
            if (!btn || !root.contains(btn) || busy || root.classList.contains('is-voted')) return;
            const optionIdx = Number(/** @type {HTMLElement} */ (btn).dataset.pollIdx);
            if (!Number.isInteger(optionIdx)) return;
            const client = getRuntimeApiClient();
            if (!client) {
                showError(root, tSafe('broadcast_poll.error', 'Не удалось отправить голос. Попробуй ещё раз.'));
                return;
            }

            busy = true;
            root.classList.add('is-busy');
            const status = /** @type {HTMLElement | null} */ (root.querySelector('.broadcast-poll-status'));
            if (status) {
                status.classList.remove('is-error');
                status.textContent = '';
            }

            Promise.resolve(
                client.post(
                    '/api/broadcast-poll/vote',
                    { broadcastId: pollId, optionIdx, viewerId },
                    { timeout: 10000, retries: 0 }
                )
            )
                .then(res => {
                    if (res && res.success && Array.isArray(res.counts)) {
                        renderResults(root, res);
                        celebrateVote();
                        closePollModalSmoothly(root, { celebrate: true });
                    } else {
                        throw new Error('bad poll response');
                    }
                })
                .catch(() => {
                    root.classList.remove('is-busy');
                    showError(root, tSafe('broadcast_poll.error', 'Не удалось отправить голос. Попробуй ещё раз.'));
                })
                .finally(() => {
                    busy = false;
                });
        });
    });
}
