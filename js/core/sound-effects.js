// @ts-check
// ==========================================
// NISHA SOUND EFFECTS ENGINE (WIN98 FULL PACK + ADAPTIVE MASTERING)
// ==========================================

import { hasAction, invokeAction, registerActions } from './action-registry.js';
import { getRuntimeStorage } from './runtime-env.js';

const SFX_STORAGE_KEY = 'nisha_sfx_enabled';
const TARGET_BUFFER_RMS = 0.125; // ~ -18 dBFS target loudness
const PENDING_TTL_MS = 4000;
const NIGHT_MODE_START_HOUR = 23;
const NIGHT_MODE_END_HOUR = 8;
const NIGHT_MODE_GAIN_MULTIPLIER = 0.67; // -33% volume during 23:00–07:59 local time

export const SOUND_PROFILES = Object.freeze({
    start: {
        url: '/sounds/start.mp3',
        baseDesktop: 0.14,
        baseMobile: 0.19,
        priority: 1,
        cooldownMs: 140,
        targetRms: 0.085,
        lockLowerMs: 0
    },
    ding: {
        url: '/sounds/ding.mp3',
        baseDesktop: 0.24,
        baseMobile: 0.30,
        priority: 2,
        cooldownMs: 320,
        targetRms: 0.125,
        lockLowerMs: 450
    },
    recycle: {
        url: '/sounds/recycle.mp3',
        baseDesktop: 0.25,
        baseMobile: 0.32,
        priority: 2,
        cooldownMs: 350,
        targetRms: 0.11,
        lockLowerMs: 450
    },
    notify: {
        url: '/sounds/notify.mp3',
        baseDesktop: 0.25,
        baseMobile: 0.31,
        priority: 1,
        cooldownMs: 450,
        targetRms: 0.125,
        lockLowerMs: 0
    },
    chimes: {
        url: '/sounds/chimes.mp3',
        baseDesktop: 0.28,
        baseMobile: 0.35,
        priority: 3,
        cooldownMs: 650,
        targetRms: 0.12,
        lockLowerMs: 950
    },
    chord: {
        url: '/sounds/chord.mp3',
        baseDesktop: 0.23,
        baseMobile: 0.29,
        priority: 3,
        cooldownMs: 500,
        targetRms: 0.12,
        lockLowerMs: 750
    },
    tada: {
        url: '/sounds/tada.mp3',
        baseDesktop: 0.32,
        baseMobile: 0.39,
        priority: 4,
        cooldownMs: 1200,
        targetRms: 0.13,
        lockLowerMs: 1450
    },
    menu: {
        url: '/sounds/menu.mp3',
        baseDesktop: 0.11,
        baseMobile: 0.16,
        priority: 1,
        cooldownMs: 110,
        targetRms: 0.08,
        lockLowerMs: 0
    },
    minimize: {
        url: '/sounds/minimize.mp3',
        baseDesktop: 0.17,
        baseMobile: 0.23,
        priority: 1,
        cooldownMs: 160,
        targetRms: 0.10,
        lockLowerMs: 0
    },
    balloon: {
        url: '/sounds/balloon.mp3',
        baseDesktop: 0.22,
        baseMobile: 0.28,
        priority: 2,
        cooldownMs: 420,
        targetRms: 0.12,
        lockLowerMs: 350
    },
    logoff: {
        url: '/sounds/logoff.mp3',
        baseDesktop: 0.26,
        baseMobile: 0.33,
        priority: 3,
        cooldownMs: 900,
        targetRms: 0.12,
        lockLowerMs: 900
    },
    // Звон стеклянных ёлочных игрушек (клик по елям в зимней теме). Тихий UI-уровень, без блокировки других звуков.
    ornaments: {
        url: '/sounds/ornaments.wav',
        baseDesktop: 0.16,
        baseMobile: 0.21,
        priority: 1,
        cooldownMs: 380,
        targetRms: 0.085,
        lockLowerMs: 0
    }
});

/** @type {AudioContext | null} */
let _audioCtx = null;
const _bufferCache = new Map();
const _bufferRmsCache = new WeakMap();
const _bufferPromises = new Map();
const _lastPlayedBySound = new Map();
let _unlockListenersBound = false;
let _warmupStarted = false;
let _higherPriorityLock = { priority: 0, until: 0 };
/** @type {{ sound: string, kind: 'toast'|'broadcast'|'alert'|'success'|'celebrate'|'ui', queuedAt: number } | null} */
let _pendingPlay = null;

/**
 * Resolves sound profile safely, falling back to `notify`.
 * @param {string} name
 * @returns {{ key: string, url: string, baseDesktop: number, baseMobile: number, priority: number, cooldownMs: number, targetRms: number, lockLowerMs: number }}
 */
function resolveSoundProfile(name) {
    const key = String(name || 'notify').toLowerCase();
    const profiles = /** @type {Record<string, typeof SOUND_PROFILES.notify>} */ (SOUND_PROFILES);
    const prof = Object.hasOwn(SOUND_PROFILES, key) ? profiles[key] : SOUND_PROFILES.notify;
    return { key: Object.hasOwn(SOUND_PROFILES, key) ? key : 'notify', ...prof };
}

/**
 * Checks whether sound effects are enabled by user preference.
 * Defaults to enabled unless explicitly disabled via storage key `nisha_sfx_enabled = "0"`.
 * @returns {boolean}
 */
export function isSoundEnabled() {
    const store = getRuntimeStorage();
    if (store && typeof store.get === 'function') {
        return store.get(SFX_STORAGE_KEY, '1') !== '0';
    }
    try {
        if (typeof localStorage !== 'undefined') {
            return localStorage.getItem(SFX_STORAGE_KEY) !== '0';
        }
    } catch {}
    return true;
}

/**
 * Persists user sound effect preference (`nisha_sfx_enabled`).
 * @param {boolean} enabled
 * @returns {boolean}
 */
export function setSoundEnabled(enabled) {
    const val = enabled ? '1' : '0';
    const store = getRuntimeStorage();
    if (store && typeof store.set === 'function') {
        store.set(SFX_STORAGE_KEY, val);
    } else {
        try {
            if (typeof localStorage !== 'undefined') localStorage.setItem(SFX_STORAGE_KEY, val);
        } catch {}
    }
    if (!enabled) _pendingPlay = null;
    return Boolean(enabled);
}

/**
 * Computes root-mean-square loudness across decoded AudioBuffer channels.
 * @param {AudioBuffer|null} buffer
 * @returns {number}
 */
export function computeBufferRms(buffer) {
    if (!buffer || typeof buffer.getChannelData !== 'function' || !buffer.numberOfChannels || !buffer.length) {
        return TARGET_BUFFER_RMS;
    }
    const channels = Math.min(2, buffer.numberOfChannels);
    const step = Math.max(1, Math.floor(buffer.length / 4096));
    let sumSq = 0;
    let count = 0;

    for (let ch = 0; ch < channels; ch++) {
        const data = buffer.getChannelData(ch);
        if (!data || !data.length) continue;
        for (let i = 0; i < data.length; i += step) {
            const sample = data[i];
            sumSq += sample * sample;
            count += 1;
        }
    }
    if (!count) return TARGET_BUFFER_RMS;
    const rms = Math.sqrt(sumSq / count);
    return Number.isFinite(rms) && rms > 0.001 ? rms : TARGET_BUFFER_RMS;
}

/**
 * Returns true during local night quiet hours (23:00–07:59 inclusive).
 * @param {Date} [date=new Date()]
 * @returns {boolean}
 */
export function isNightQuietHours(date = new Date()) {
    const d = (date instanceof Date && !Number.isNaN(date.getTime())) ? date : new Date();
    const hour = d.getHours();
    return hour >= NIGHT_MODE_START_HOUR || hour < NIGHT_MODE_END_HOUR;
}

/**
 * Computes comfortable, non-harsh gain calibrated by sound profile, device speaker profile,
 * buffer RMS loudness, local night quiet hours (23:00–08:00), and network/battery constraints.
 * Note: browsers cannot read OS hardware volume sliders, so we combine per-sound RMS normalization
 * with a Web Audio DynamicsCompressor limiter to keep small phone speakers audible and loud speakers safe.
 * @param {{ sound?: string, kind?: 'toast'|'broadcast'|'alert'|'success'|'celebrate'|'ui', bufferRms?: number, now?: Date }} [opts={}]
 * @returns {number}
 */
export function computeAdaptiveOutputGain({ sound = 'notify', kind = 'toast', bufferRms, now } = {}) {
    const prof = resolveSoundProfile(sound);
    let isMobileSpeaker = false;

    if (typeof window !== 'undefined') {
        const isCoarsePointer = Boolean(
            window.matchMedia &&
            typeof window.matchMedia === 'function' &&
            window.matchMedia('(pointer: coarse)').matches
        );
        isMobileSpeaker = isCoarsePointer || (typeof navigator !== 'undefined' && (navigator.maxTouchPoints || 0) > 0);
    }

    let baseGain = isMobileSpeaker ? prof.baseMobile : prof.baseDesktop;
    if (prof.key === 'notify' && kind === 'broadcast') {
        baseGain = isMobileSpeaker ? 0.40 : 0.34;
    }

    if (typeof navigator !== 'undefined' && navigator.connection && navigator.connection.saveData) {
        baseGain *= 0.9;
    }

    const nightMode = isNightQuietHours(now);
    if (nightMode) {
        baseGain *= NIGHT_MODE_GAIN_MULTIPLIER;
    }

    const targetRms = prof.targetRms || TARGET_BUFFER_RMS;
    const safeRms = Math.max(0.02, Math.min(0.5, Number(bufferRms) || targetRms));
    const rmsCompensation = Math.max(0.55, Math.min(1.65, targetRms / safeRms));
    const finalGain = baseGain * rmsCompensation;
    const minGain = nightMode ? 0.035 : 0.05;

    return Math.max(minGain, Math.min(0.54, Number(finalGain.toFixed(3))));
}

function getOrCreateAudioContext() {
    if (typeof window === 'undefined') return null;
    if (_audioCtx) return _audioCtx;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (typeof Ctx !== 'function') return null;
    try {
        _audioCtx = new Ctx();
    } catch {
        _audioCtx = null;
    }
    return _audioCtx;
}

/**
 * @param {AudioContext | null} ctx
 * @param {string} soundName
 */
async function loadSoundBuffer(ctx, soundName) {
    const prof = resolveSoundProfile(soundName);
    if (_bufferCache.has(prof.key)) return _bufferCache.get(prof.key);
    if (_bufferPromises.has(prof.key)) return _bufferPromises.get(prof.key);
    if (!ctx || typeof fetch !== 'function' || typeof ctx.decodeAudioData !== 'function') return null;

    const promise = fetch(prof.url, { cache: 'force-cache' })
        .then((res) => (res && res.ok ? res.arrayBuffer() : null))
        .then((arr) => (arr ? ctx.decodeAudioData(arr) : null))
        .then((decoded) => {
            if (decoded) _bufferCache.set(prof.key, decoded);
            return decoded || null;
        })
        .catch(() => null)
        .finally(() => {
            _bufferPromises.delete(prof.key);
        });

    _bufferPromises.set(prof.key, promise);
    return promise;
}

/** @param {AudioContext | null} ctx */
function warmUpCoreSounds(ctx) {
    if (_warmupStarted || !ctx || typeof setTimeout !== 'function') return;
    if (typeof navigator !== 'undefined' && navigator.connection && navigator.connection.saveData) return;
    _warmupStarted = true;

    // Прогреваем только 4 самых частых UI-звука в idle-окнах, остальные догружаются лениво по запросу
    const coreOrder = ['start', 'menu', 'notify', 'ding'];
    let idx = 0;
    const warmNext = () => {
        if (idx >= coreOrder.length || ctx.state !== 'running') return;
        const msSinceScroll = typeof window !== 'undefined'
            ? (Date.now() - (/** @type {any} */ (window).__nishaLastScrollAt || 0))
            : 9999;
        if (msSinceScroll < 300) {
            setTimeout(warmNext, 400);
            return;
        }
        const key = coreOrder[idx++];
        loadSoundBuffer(ctx, key).catch(() => {});
        if (idx < coreOrder.length) {
            if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
                window.requestIdleCallback(warmNext, { timeout: 1200 });
            } else {
                setTimeout(warmNext, 250);
            }
        }
    };
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
        window.requestIdleCallback(warmNext, { timeout: 1500 });
    } else {
        setTimeout(warmNext, 300);
    }
}

/**
 * @param {AudioContext | null} ctx
 * @param {AudioBuffer | null} buffer
 * @param {string} soundName
 * @param {'toast'|'broadcast'|'alert'|'success'|'celebrate'|'ui'} kind
 */
function playBufferWithMastering(ctx, buffer, soundName, kind) {
    if (!ctx || !buffer || typeof ctx.createBufferSource !== 'function') return false;
    try {
        const source = ctx.createBufferSource();
        source.buffer = buffer;

        const gainNode = ctx.createGain();
        let rms = _bufferRmsCache.get(buffer);
        if (rms === undefined) {
            rms = computeBufferRms(buffer);
            _bufferRmsCache.set(buffer, rms);
        }
        const targetGain = computeAdaptiveOutputGain({ sound: soundName, kind, bufferRms: rms });
        gainNode.gain.setValueAtTime(targetGain, ctx.currentTime);

        /** @type {AudioNode} */
        let chainTail = source;

        if (typeof ctx.createBiquadFilter === 'function') {
            const highpass = ctx.createBiquadFilter();
            highpass.type = 'highpass';
            highpass.frequency.setValueAtTime(110, ctx.currentTime);

            const presenceSoftener = ctx.createBiquadFilter();
            presenceSoftener.type = 'highshelf';
            presenceSoftener.frequency.setValueAtTime(6800, ctx.currentTime);
            presenceSoftener.gain.setValueAtTime((soundName === 'start' || soundName === 'menu') ? -3.5 : -2.5, ctx.currentTime);

            chainTail.connect(highpass);
            highpass.connect(presenceSoftener);
            chainTail = presenceSoftener;
        }

        if (typeof ctx.createDynamicsCompressor === 'function') {
            const compressor = ctx.createDynamicsCompressor();
            compressor.threshold.setValueAtTime(-24, ctx.currentTime);
            compressor.knee.setValueAtTime(18, ctx.currentTime);
            compressor.ratio.setValueAtTime(5, ctx.currentTime);
            compressor.attack.setValueAtTime(0.003, ctx.currentTime);
            compressor.release.setValueAtTime(0.2, ctx.currentTime);

            chainTail.connect(compressor);
            chainTail = compressor;
        }

        chainTail.connect(gainNode);
        gainNode.connect(ctx.destination);
        source.start(0);
        return true;
    } catch {
        return false;
    }
}

/**
 * @param {string} soundName
 * @param {'toast'|'broadcast'|'alert'|'success'|'celebrate'|'ui'} kind
 */
function playFallbackHtmlAudio(soundName, kind) {
    if (typeof Audio !== 'function') return false;
    const prof = resolveSoundProfile(soundName);
    try {
        const audio = new Audio(prof.url);
        audio.volume = computeAdaptiveOutputGain({ sound: prof.key, kind, bufferRms: prof.targetRms });
        const playRes = audio.play();
        if (playRes && typeof playRes.catch === 'function') {
            playRes.catch(() => {});
        }
        return true;
    } catch {
        return false;
    }
}

/**
 * @param {{ key: string, priority: number, lockLowerMs: number }} profile
 * @param {string} kind
 */
function resolveEffectivePriority(profile, kind) {
    if (profile.key === 'notify' && kind === 'broadcast') return 3;
    return profile.priority;
}

/**
 * @param {{ key: string, priority: number, lockLowerMs: number }} profile
 * @param {string} kind
 * @param {number} now
 */
function markPlaybackTimestamps(profile, kind, now) {
    _lastPlayedBySound.set(profile.key, now);
    const effectivePriority = resolveEffectivePriority(profile, kind);
    const lockMs = (profile.key === 'notify' && kind === 'broadcast') ? 950 : profile.lockLowerMs;
    if (lockMs > 0) {
        const lockUntil = now + lockMs;
        if (effectivePriority >= _higherPriorityLock.priority || now >= _higherPriorityLock.until) {
            _higherPriorityLock = { priority: effectivePriority, until: lockUntil };
        }
    }
}

function bindAudioUnlockListeners() {
    if (_unlockListenersBound || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
    _unlockListenersBound = true;

    const opts = { capture: true, passive: true };
    const detachUnlock = () => {
        try {
            document.removeEventListener('pointerdown', unlockHandler, true);
            document.removeEventListener('keydown', unlockHandler, true);
        } catch {}
    };

    const unlockHandler = async () => {
        const ctx = getOrCreateAudioContext();
        if (!ctx) return;

        if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
            try {
                await ctx.resume();
            } catch {}
        }

        if (ctx.state === 'running') {
            detachUnlock();
            warmUpCoreSounds(ctx);
        }

        if (_pendingPlay) {
            const pending = _pendingPlay;
            _pendingPlay = null;
            if (Date.now() - pending.queuedAt <= PENDING_TTL_MS && ctx.state === 'running') {
                const prof = resolveSoundProfile(pending.sound);
                const buf = await loadSoundBuffer(ctx, prof.key);
                if (buf) {
                    markPlaybackTimestamps(prof, pending.kind, Date.now());
                    playBufferWithMastering(ctx, buf, prof.key, pending.kind);
                }
            }
        }
    };

    document.addEventListener('pointerdown', unlockHandler, opts);
    document.addEventListener('keydown', unlockHandler, opts);
}

/**
 * Plays any registered Win98 sound effect (`start`, `ding`, `recycle`, `notify`, `chimes`, `chord`, `tada`)
 * with adaptive RMS leveling, DynamicsCompressor limiting, priority lock, and autoplay deferral.
 * @param {'start'|'ding'|'recycle'|'notify'|'chimes'|'chord'|'tada'} [soundName='notify']
 * @param {{ kind?: 'toast'|'broadcast'|'alert'|'success'|'celebrate'|'ui' }} [options={}]
 * @returns {Promise<boolean>}
 */
export async function playSound(soundName = 'notify', { kind = 'toast' } = {}) {
    if (typeof window === 'undefined' || typeof document === 'undefined') return false;
    if (document.hidden || !isSoundEnabled()) return false;

    const prof = resolveSoundProfile(soundName);
    const effectivePriority = resolveEffectivePriority(prof, kind);
    const now = Date.now();

    if (now < _higherPriorityLock.until && effectivePriority < _higherPriorityLock.priority) {
        return false;
    }

    const lastSame = _lastPlayedBySound.get(prof.key) || 0;
    if (now - lastSame < prof.cooldownMs) return false;

    bindAudioUnlockListeners();

    const ctx = getOrCreateAudioContext();
    if (!ctx) {
        markPlaybackTimestamps(prof, kind, now);
        return playFallbackHtmlAudio(prof.key, kind);
    }

    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        try {
            await ctx.resume();
        } catch {}
    }

    if (ctx.state !== 'running') {
        if (!_pendingPlay || effectivePriority >= resolveEffectivePriority(resolveSoundProfile(_pendingPlay.sound), _pendingPlay.kind)) {
            _pendingPlay = { sound: prof.key, kind, queuedAt: now };
        }
        loadSoundBuffer(ctx, prof.key).catch(() => {});
        return false;
    }

    warmUpCoreSounds(ctx);

    const buffer = await loadSoundBuffer(ctx, prof.key);
    if (!buffer) {
        markPlaybackTimestamps(prof, kind, Date.now());
        return playFallbackHtmlAudio(prof.key, kind);
    }

    markPlaybackTimestamps(prof, kind, Date.now());
    return playBufferWithMastering(ctx, buffer, prof.key, kind);
}

/**
 * Plays the Windows 98 NOTIFY sound effect (convenience alias for `playSound('notify', options)`).
 * @param {{ kind?: 'toast'|'broadcast' }} [options={}]
 * @returns {Promise<boolean>}
 */
export function playNotifySound(options = {}) {
    return playSound('notify', options);
}

/**
 * Resolves localized ON/OFF label for the profile sound toggle with storage fallback.
 * @param {boolean} enabled
 * @returns {string}
 */
function resolveSoundToggleText(enabled) {
    const key = enabled ? 'profile.sound_on' : 'profile.sound_off';
    const hasI18n = typeof i18next !== 'undefined' && typeof i18next.t === 'function';
    if (hasI18n) {
        const tr = i18next.t(key);
        if (tr && tr !== key) return tr;
    }
    const store = getRuntimeStorage();
    let lang = (store && typeof store.get === 'function') ? store.get('nisha_lang', '') : '';
    if (!lang && typeof localStorage !== 'undefined') {
        try { lang = localStorage.getItem('nisha_lang') || ''; } catch {}
    }
    const norm = String(lang || 'ua').toLowerCase().slice(0, 2);
    if (norm === 'ru') return enabled ? 'ВКЛ' : 'ВЫКЛ';
    if (norm === 'en') return enabled ? 'ON' : 'OFF';
    return enabled ? 'УВІМК' : 'ВИМК';
}

/**
 * Synchronizes all profile sound toggle buttons (sidebar & modal) with current state & language.
 * @param {boolean} [animate=false]
 */
export function syncSoundToggleUI(animate = false) {
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
    const enabled = isSoundEnabled();
    const labelText = resolveSoundToggleText(enabled);
    const i18nKey = enabled ? 'profile.sound_on' : 'profile.sound_off';

    ['profileSoundToggleBtn', 'modalProfileSoundToggleBtn'].forEach((btnId) => {
        const btn = document.getElementById(btnId);
        if (!btn) return;
        if (btn.classList) {
            btn.classList.toggle('is-on', enabled);
            btn.classList.toggle('is-off', !enabled);
            if (animate) {
                btn.classList.remove('is-switching');
                void btn.offsetWidth;
                btn.classList.add('is-switching');
                setTimeout(() => btn.classList && btn.classList.remove('is-switching'), 300);
            }
        }
        if (typeof btn.setAttribute === 'function') {
            btn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
        }
        const stateEl = typeof btn.querySelector === 'function' ? btn.querySelector('.profile-sfx-state') : null;
        if (stateEl) {
            stateEl.textContent = labelText;
            if (typeof stateEl.setAttribute === 'function') {
                stateEl.setAttribute('data-i18n', i18nKey);
            }
        }
    });
}

/**
 * Toggles sound effects ON/OFF, updates UI buttons with smooth LED animation, and plays confirmation ding on enable.
 * @returns {boolean} New enabled state
 */
export function toggleSoundEnabled() {
    const next = !isSoundEnabled();
    setSoundEnabled(next);
    syncSoundToggleUI(true);
    if (hasAction('showSoundToast')) {
        invokeAction('showSoundToast', next);
    } else if (next) {
        playSound('ding', { kind: 'toast' }).catch(() => {});
    }
    return next;
}

/**
 * Resets internal audio state (for deterministic unit testing).
 */
export function resetSoundEffectsTestState() {
    _audioCtx = null;
    _bufferCache.clear();
    _bufferPromises.clear();
    _lastPlayedBySound.clear();
    _unlockListenersBound = false;
    _warmupStarted = false;
    _higherPriorityLock = { priority: 0, until: 0 };
    _pendingPlay = null;
}

if (typeof document !== 'undefined') {
    bindAudioUnlockListeners();
    if (document.readyState === 'loading' && typeof document.addEventListener === 'function') {
        document.addEventListener('DOMContentLoaded', () => syncSoundToggleUI(false));
    } else {
        syncSoundToggleUI(false);
    }
}

if (typeof window !== 'undefined') {
    /** @type {any} */ (window).playSound = playSound;
    window.playNotifySound = playNotifySound;
    window.toggleSoundEnabled = toggleSoundEnabled;
    window.syncSoundToggleUI = syncSoundToggleUI;
}

registerActions({
    playSound,
    playNotifySound,
    isSoundEnabled,
    setSoundEnabled,
    toggleSoundEnabled,
    syncSoundToggleUI
});
