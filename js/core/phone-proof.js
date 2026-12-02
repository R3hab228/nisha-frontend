// @ts-check
// ==========================================
// NISHA PHONE PROOF & OTP STATUS (server-side verification ownership)
// ==========================================
// Гость получает от сервера одноразовый proof-токен при запросе ссылки на бота. После подтверждения номера
// в боте этот токен (а не сам номер) доказывает серверу, что номер подтвердил именно этот браузер.

import { getRuntimeApiClient, getRuntimeStorage } from './runtime-env.js';

export const PHONE_PROOF_STORAGE_KEY = 'nisha_phone_proof_v1';
const PHONE_PROOF_TTL_MS = 24 * 60 * 60 * 1000;
const PROOF_TOKEN_RE = /^otpt_[A-Za-z0-9_-]{16,48}$/;

/** @param {string} rawPhone */
function last9Of(rawPhone) {
    const digits = String(rawPhone || '').replace(/[^\d]/g, '');
    return digits.length >= 9 ? digits.slice(-9) : '';
}

/**
 * Сохраняет proof-токен гостя для номера (на 24 часа).
 * @param {string} token
 * @param {string} rawPhone
 */
export function savePhoneProof(token, rawPhone) {
    const last9 = last9Of(rawPhone);
    if (!PROOF_TOKEN_RE.test(String(token || '')) || !last9) return;
    try {
        const store = getRuntimeStorage();
        if (store) store.setJSON(PHONE_PROOF_STORAGE_KEY, { token, last9, ts: Date.now() });
    } catch {}
}

/**
 * Возвращает действующий proof-токен для номера или пустую строку.
 * @param {string} rawPhone
 * @returns {string}
 */
export function readPhoneProofToken(rawPhone) {
    const last9 = last9Of(rawPhone);
    if (!last9) return '';
    try {
        const store = getRuntimeStorage();
        const proof = store ? store.getJSON(PHONE_PROOF_STORAGE_KEY, null) : null;
        if (proof && typeof proof.token === 'string' && PROOF_TOKEN_RE.test(proof.token) &&
            proof.last9 === last9 && (Date.now() - Number(proof.ts || 0)) < PHONE_PROOF_TTL_MS) {
            return proof.token;
        }
    } catch {}
    return '';
}

/** @returns {any} */
function resolveApiClient() {
    const fromWindow = typeof window !== 'undefined' ? /** @type {any} */ (window).apiClient : null;
    if (fromWindow && typeof fromWindow.post === 'function') return fromWindow;
    const fromRuntime = getRuntimeApiClient();
    return fromRuntime && typeof fromRuntime.post === 'function' ? fromRuntime : null;
}

/**
 * Спрашивает у сервера, подтвердил ли ЭТОТ пользователь/браузер номер телефона или Telegram-ник.
 * Ошибки сети и сервера трактуются как «ещё не подтверждено» (опрос просто продолжится).
 * @param {{ phone?: string, tg?: string }} target
 * @returns {Promise<boolean>}
 */
export async function fetchOtpVerifiedStatus(target) {
    const api = resolveApiClient();
    if (!api) return false;
    /** @type {Record<string, string>} */
    const body = {};
    if (target && target.tg) {
        body.tg = String(target.tg).replace(/^@+/, '').trim().toLowerCase();
    } else if (target && target.phone) {
        body.phone = String(target.phone);
        const proofToken = readPhoneProofToken(target.phone);
        if (proofToken) body.proofToken = proofToken;
    } else {
        return false;
    }
    try {
        const res = await api.post('/api/auth/otp-status', body, { timeout: 8000, retries: 0 });
        return Boolean(res && res.success && res.verified === true);
    } catch {
        return false;
    }
}
