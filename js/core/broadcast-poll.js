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
/** Локальный флаг: пока он не включён, «свой вариант» в опросе видит только тот, кто его включил (?pollCustom=1) */
export const POLL_CUSTOM_FLAG_KEY = 'nisha_poll_custom';
const CUSTOM_MIN = 2;
export const CUSTOM_MAX = 120;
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
 * Включён ли «свой вариант» на этом устройстве. Ссылка с ?pollCustom=1 включает, ?pollCustom=0 выключает.
 * @returns {boolean}
 */
export function isPollCustomEnabled() {
    const store = getRuntimeStorage();
    try {
        const search = typeof location !== 'undefined' ? String(location.search || '') : '';
        const param = search ? new URLSearchParams(search).get('pollCustom') : null;
        if (param === '1' && store) store.set(POLL_CUSTOM_FLAG_KEY, '1');
        if (param === '0' && store && typeof store.remove === 'function') store.remove(POLL_CUSTOM_FLAG_KEY);
        if (param === '1') return true;
        if (param === '0') return false;
        return Boolean(store && store.get(POLL_CUSTOM_FLAG_KEY) === '1');
    } catch {
        return false;
    }
}

/**
 * Блок «Свой вариант»: кнопка раскрывает поле ввода. Показывается, если опрос это разрешает и флаг включён.
 * @returns {string}
 */
function buildCustomHtml() {
    const btn = tSafe('broadcast_poll.custom_btn', 'Свой вариант');
    const placeholder = tSafe('broadcast_poll.custom_placeholder', 'Напиши свой вариант…');
    const send = tSafe('broadcast_poll.custom_send', 'ОТПРАВИТЬ');
    return `<div class="broadcast-poll-custom"><button type="button" class="broadcast-poll-custom-toggle" aria-expanded="false">${escapeHtml(btn)}</button><form class="broadcast-poll-custom-form" hidden><textarea class="broadcast-poll-custom-input" rows="2" maxlength="${CUSTOM_MAX}" autocomplete="off" aria-label="${escapeHtml(btn)}" placeholder="${escapeHtml(placeholder)}"></textarea><div class="broadcast-poll-custom-row"><span class="broadcast-poll-custom-count">0/${CUSTOM_MAX}</span><button type="submit" class="broadcast-poll-custom-send cart-checkout-btn btn-target" disabled>${escapeHtml(send)}</button></div></form></div>`;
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
    const hint = tSafe('broadcast_poll.hint', 'Нажми на вариант, чтобы проголосовать');
    const custom = bData.allow_custom === true && isPollCustomEnabled() ? buildCustomHtml() : '';
    return `<div class="broadcast-poll" data-poll-id="${escapeHtml(id)}"><div class="broadcast-poll-head">▸ ${escapeHtml(title)}</div><div class="broadcast-poll-hint">${escapeHtml(hint)}</div><div class="broadcast-poll-options" role="group">${buttons}</div>${custom}<div class="broadcast-poll-status" role="status" aria-live="polite"></div></div>`;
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
 * @param {{ counts: number[], total: number, myVote: number | null, myCustom?: boolean }} data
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
        const customText = tSafe('broadcast_poll.custom_sent', 'Твой ответ отправлен');
        if (data.myCustom === true) status.textContent = `${customText} · ${totalText}`;
        else status.textContent = data.myVote !== null ? `${votedText} · ${totalText}` : totalText;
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
 * «Свой вариант»: кнопка раскрывает поле, ответ уходит на бэкенд и читает его только админ в боте.
 * @param {HTMLElement} root
 * @param {{ pollId: string, viewerId: string, isBusy: () => boolean, setBusy: (v: boolean) => void }} ctx
 */
function mountCustomAnswer(root, ctx) {
    const toggle = /** @type {HTMLButtonElement | null} */ (root.querySelector('.broadcast-poll-custom-toggle'));
    const form = /** @type {HTMLFormElement | null} */ (root.querySelector('.broadcast-poll-custom-form'));
    const input = /** @type {HTMLTextAreaElement | null} */ (root.querySelector('.broadcast-poll-custom-input'));
    const send = /** @type {HTMLButtonElement | null} */ (root.querySelector('.broadcast-poll-custom-send'));
    const counter = /** @type {HTMLElement | null} */ (root.querySelector('.broadcast-poll-custom-count'));
    if (!toggle || !form || !input || !send) return;

    const cleanText = () => input.value.replace(/\s+/g, ' ').trim();
    const sync = () => {
        const len = Array.from(input.value).length;
        if (counter) counter.textContent = `${len}/${CUSTOM_MAX}`;
        send.disabled = Array.from(cleanText()).length < CUSTOM_MIN || ctx.isBusy();
    };

    toggle.addEventListener('click', () => {
        if (ctx.isBusy() || root.classList.contains('is-voted')) return;
        const open = Boolean(form.hidden);
        form.hidden = !open;
        root.classList.toggle('is-custom-open', Boolean(open));
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (open) {
            sync();
            try {
                input.focus({ preventScroll: false });
            } catch {}
        }
    });
    input.addEventListener('input', sync);

    form.addEventListener('submit', e => {
        e.preventDefault();
        const text = cleanText();
        if (ctx.isBusy() || root.classList.contains('is-voted') || Array.from(text).length < CUSTOM_MIN) return;
        const client = getRuntimeApiClient();
        const fail = () => {
            root.classList.remove('is-busy');
            showError(
                root,
                tSafe('broadcast_poll.custom_error', 'Не получилось отправить. Нужно от 2 до 120 символов, без ссылок.')
            );
            sync();
        };
        if (!client) {
            fail();
            return;
        }
        ctx.setBusy(true);
        root.classList.add('is-busy');
        send.disabled = true;
        const status = /** @type {HTMLElement | null} */ (root.querySelector('.broadcast-poll-status'));
        if (status) {
            status.classList.remove('is-error');
            status.textContent = '';
        }
        Promise.resolve(
            client.post(
                '/api/broadcast-poll/custom',
                { broadcastId: ctx.pollId, text, viewerId: ctx.viewerId },
                { timeout: 10000, retries: 0 }
            )
        )
            .then(res => {
                if (res && res.success && Array.isArray(res.counts)) {
                    // Если зритель уже отвечал раньше, сервер вернёт его прежний выбор: показываем его без тоста
                    const fresh = res.myCustom === true && !Number.isInteger(res.myVote);
                    renderResults(root, { ...res, myCustom: res.myCustom === true });
                    if (fresh) {
                        celebrateVote();
                        closePollModalSmoothly(root, { celebrate: true });
                    } else {
                        closePollModalSmoothly(root, { celebrate: false });
                    }
                } else {
                    throw new Error('bad poll response');
                }
            })
            .catch(fail)
            .finally(() => {
                ctx.setBusy(false);
                // После ошибки кнопка должна снова стать доступной (fail выполняется, пока busy ещё true)
                sync();
            });
    });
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
                    if (!res || !res.success) return;
                    // Сервер главный: если «свой вариант» там выключен, убираем его из окна
                    if (res.allowCustom !== true) root.querySelector('.broadcast-poll-custom')?.remove();
                    if ((Number.isInteger(res.myVote) || res.myCustom === true) && Array.isArray(res.counts)) {
                        renderResults(root, res);
                        closePollModalSmoothly(root, { celebrate: false });
                    }
                })
                .catch(() => {});
        }

        mountCustomAnswer(root, {
            pollId,
            viewerId,
            isBusy: () => busy,
            setBusy: v => {
                busy = v;
            },
        });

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
