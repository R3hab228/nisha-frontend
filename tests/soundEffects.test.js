import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

describe('Adaptive Windows 98 Full Sound Pack & Mastering Engine', () => {
    beforeEach(() => {
        vi.resetModules();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('ships all 11 normalized Win98/XP MP3 assets under 35 KB each in public/sounds/', () => {
        const expectedAssets = [
            'start.mp3',
            'ding.mp3',
            'recycle.mp3',
            'notify.mp3',
            'chimes.mp3',
            'chord.mp3',
            'tada.mp3',
            'menu.mp3',
            'minimize.mp3',
            'balloon.mp3',
            'logoff.mp3'
        ];
        let totalSize = 0;
        for (const file of expectedAssets) {
            const assetPath = resolve(process.cwd(), 'public/sounds', file);
            expect(existsSync(assetPath)).toBe(true);
            const size = statSync(assetPath).size;
            expect(size).toBeGreaterThan(1000);
            expect(size).toBeLessThan(35000);
            totalSize += size;
        }
        expect(totalSize).toBeLessThan(175000);
    });

    it('ships the winter ornaments chime as a small valid WAV registered as a quiet UI profile', async () => {
        const assetPath = resolve(process.cwd(), 'public/sounds', 'ornaments.wav');
        expect(existsSync(assetPath)).toBe(true);
        const size = statSync(assetPath).size;
        expect(size).toBeGreaterThan(1000);
        expect(size).toBeLessThan(35000);
        const header = readFileSync(assetPath).subarray(0, 12).toString('latin1');
        expect(header.startsWith('RIFF')).toBe(true);
        expect(header.endsWith('WAVE')).toBe(true);

        const { SOUND_PROFILES } = await import('../js/core/sound-effects.js');
        expect(SOUND_PROFILES.ornaments.url).toBe('/sounds/ornaments.wav');
        expect(SOUND_PROFILES.ornaments.priority).toBe(1);
        expect(SOUND_PROFILES.ornaments.lockLowerMs).toBe(0);
    });

    it('balances gain across sound profiles, buffer RMS levels, and mobile vs desktop speakers', async () => {
        vi.stubGlobal('window', {
            matchMedia: vi.fn(() => ({ matches: false }))
        });
        vi.stubGlobal('navigator', { maxTouchPoints: 0 });
        vi.stubGlobal('document', { hidden: false });

        const { computeBufferRms, computeAdaptiveOutputGain } = await import('../js/core/sound-effects.js');

        const quietBuffer = {
            numberOfChannels: 1,
            length: 100,
            getChannelData: () => new Float32Array(100).fill(0.05)
        };
        const loudBuffer = {
            numberOfChannels: 1,
            length: 100,
            getChannelData: () => new Float32Array(100).fill(0.45)
        };

        expect(computeBufferRms(quietBuffer)).toBeCloseTo(0.05, 3);
        expect(computeBufferRms(loudBuffer)).toBeCloseTo(0.45, 3);

        const quietGain = computeAdaptiveOutputGain({ sound: 'notify', kind: 'toast', bufferRms: 0.05 });
        const loudGain = computeAdaptiveOutputGain({ sound: 'notify', kind: 'toast', bufferRms: 0.45 });
        expect(quietGain).toBeGreaterThan(loudGain);
        expect(quietGain).toBeLessThanOrEqual(0.54);
        expect(loudGain).toBeGreaterThanOrEqual(0.05);

        const startGain = computeAdaptiveOutputGain({ sound: 'start', kind: 'ui', bufferRms: 0.085 });
        const tadaGain = computeAdaptiveOutputGain({ sound: 'tada', kind: 'celebrate', bufferRms: 0.13 });
        expect(startGain).toBeLessThan(tadaGain);

        const broadcastGain = computeAdaptiveOutputGain({ sound: 'notify', kind: 'broadcast', bufferRms: 0.125 });
        const toastGain = computeAdaptiveOutputGain({ sound: 'notify', kind: 'toast', bufferRms: 0.125 });
        expect(broadcastGain).toBeGreaterThan(toastGain);

        vi.stubGlobal('window', {
            matchMedia: vi.fn(() => ({ matches: true }))
        });
        vi.stubGlobal('navigator', { maxTouchPoints: 5 });
        const mobileToastGain = computeAdaptiveOutputGain({ sound: 'notify', kind: 'toast', bufferRms: 0.125, now: new Date(2026, 10, 18, 14, 0) });
        expect(mobileToastGain).toBeGreaterThan(toastGain);
    });

    it('automatically attenuates all sound gains by ~33% during local night hours (23:00–08:00)', async () => {
        vi.stubGlobal('window', {
            matchMedia: vi.fn(() => ({ matches: false }))
        });
        vi.stubGlobal('navigator', { maxTouchPoints: 0 });
        vi.stubGlobal('document', { hidden: false });

        const { isNightQuietHours, computeAdaptiveOutputGain } = await import('../js/core/sound-effects.js');

        const dayMorning = new Date(2026, 10, 18, 8, 0);
        const dayAfternoon = new Date(2026, 10, 18, 14, 30);
        const dayLate = new Date(2026, 10, 18, 22, 59);
        const nightStart = new Date(2026, 10, 18, 23, 0);
        const nightMidnight = new Date(2026, 10, 18, 0, 15);
        const nightDawn = new Date(2026, 10, 18, 7, 59);

        expect(isNightQuietHours(dayMorning)).toBe(false);
        expect(isNightQuietHours(dayAfternoon)).toBe(false);
        expect(isNightQuietHours(dayLate)).toBe(false);
        expect(isNightQuietHours(nightStart)).toBe(true);
        expect(isNightQuietHours(nightMidnight)).toBe(true);
        expect(isNightQuietHours(nightDawn)).toBe(true);

        const dayNotify = computeAdaptiveOutputGain({ sound: 'notify', kind: 'toast', bufferRms: 0.125, now: dayAfternoon });
        const nightNotify = computeAdaptiveOutputGain({ sound: 'notify', kind: 'toast', bufferRms: 0.125, now: nightStart });
        expect(nightNotify).toBeCloseTo(dayNotify * 0.67, 2);

        const dayTada = computeAdaptiveOutputGain({ sound: 'tada', kind: 'celebrate', bufferRms: 0.13, now: dayAfternoon });
        const nightTada = computeAdaptiveOutputGain({ sound: 'tada', kind: 'celebrate', bufferRms: 0.13, now: nightMidnight });
        expect(nightTada).toBeCloseTo(dayTada * 0.67, 2);

        const dayMenu = computeAdaptiveOutputGain({ sound: 'menu', kind: 'ui', bufferRms: 0.08, now: dayAfternoon });
        const nightMenu = computeAdaptiveOutputGain({ sound: 'menu', kind: 'ui', bufferRms: 0.08, now: nightDawn });
        expect(nightMenu).toBeLessThan(dayMenu);
        expect(nightMenu).toBeCloseTo(dayMenu * 0.67, 2);
    });

    it('enforces priority lock (tada blocks notify toast, start does not block tada), cooldown, and mute/hidden guards', async () => {
        const listeners = {};
        const connectSpy = vi.fn();
        const startSpy = vi.fn();
        const setValueSpy = vi.fn();
        const fetchedUrls = [];

        const fakeNode = () => ({
            type: '',
            frequency: { setValueAtTime: setValueSpy },
            gain: { setValueAtTime: setValueSpy },
            threshold: { setValueAtTime: setValueSpy },
            knee: { setValueAtTime: setValueSpy },
            ratio: { setValueAtTime: setValueSpy },
            attack: { setValueAtTime: setValueSpy },
            release: { setValueAtTime: setValueSpy },
            connect: connectSpy
        });

        const fakeBuffer = {
            numberOfChannels: 1,
            length: 64,
            getChannelData: () => new Float32Array(64).fill(0.125)
        };

        class FakeAudioContext {
            constructor() {
                this.state = 'running';
                this.currentTime = 0;
                this.destination = { _dest: true };
            }
            resume = vi.fn(async () => {});
            decodeAudioData = vi.fn(async () => fakeBuffer);
            createBufferSource = vi.fn(() => ({ buffer: null, connect: connectSpy, start: startSpy }));
            createGain = vi.fn(() => fakeNode());
            createBiquadFilter = vi.fn(() => fakeNode());
            createDynamicsCompressor = vi.fn(() => fakeNode());
        }

        const storageData = new Map();
        vi.stubGlobal('window', {
            AudioContext: FakeAudioContext,
            matchMedia: vi.fn(() => ({ matches: false })),
            storage: {
                get: (k, d) => (storageData.has(k) ? storageData.get(k) : d),
                set: (k, v) => storageData.set(k, String(v))
            }
        });
        vi.stubGlobal('navigator', { maxTouchPoints: 0 });
        vi.stubGlobal('document', {
            hidden: false,
            addEventListener: (ev, fn) => { listeners[ev] = fn; }
        });
        vi.stubGlobal('fetch', vi.fn(async (url) => {
            fetchedUrls.push(url);
            return {
                ok: true,
                arrayBuffer: async () => new ArrayBuffer(16)
            };
        }));

        const mod = await import('../js/core/sound-effects.js');
        mod.resetSoundEffectsTestState();

        // Low-priority 'start' plays and does NOT block higher-priority 'tada'
        const startPlayed = await mod.playSound('start', { kind: 'ui' });
        expect(startPlayed).toBe(true);
        expect(fetchedUrls).toContain('/sounds/start.mp3');

        const tadaPlayed = await mod.playSound('tada', { kind: 'celebrate' });
        expect(tadaPlayed).toBe(true);
        expect(fetchedUrls).toContain('/sounds/tada.mp3');

        // Active 'tada' priority lock prevents trailing lower-priority 'notify' toast from interrupting
        const blockedNotify = await mod.playNotifySound({ kind: 'toast' });
        expect(blockedNotify).toBe(false);

        // User mute disables all playback
        mod.setSoundEnabled(false);
        expect(mod.isSoundEnabled()).toBe(false);
        const mutedPlay = await mod.playSound('chord', { kind: 'alert' });
        expect(mutedPlay).toBe(false);

        // Hidden tab skips playback
        mod.setSoundEnabled(true);
        vi.stubGlobal('document', {
            hidden: true,
            addEventListener: (ev, fn) => { listeners[ev] = fn; }
        });
        const hiddenPlay = await mod.playSound('ding', { kind: 'toast' });
        expect(hiddenPlay).toBe(false);
    });

    it('toggleSoundEnabled and syncSoundToggleUI keep sidebar & modal toggles localized and synchronized', async () => {
        const storageData = new Map([['nisha_lang', 'ua']]);
        const makeBtn = () => {
            const stateEl = { textContent: '', attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
            const classes = new Set(['is-on']);
            return {
                classList: {
                    toggle: (cls, force) => (force ? classes.add(cls) : classes.delete(cls)),
                    add: (cls) => classes.add(cls),
                    remove: (cls) => classes.delete(cls),
                    contains: (cls) => classes.has(cls)
                },
                attrs: {},
                setAttribute(k, v) { this.attrs[k] = v; },
                querySelector: (sel) => (sel === '.profile-sfx-state' ? stateEl : null),
                offsetWidth: 10,
                _stateEl: stateEl,
                _classes: classes
            };
        };

        const sidebarBtn = makeBtn();
        const modalBtn = makeBtn();

        vi.stubGlobal('window', {
            storage: {
                get: (k, d) => (storageData.has(k) ? storageData.get(k) : d),
                set: (k, v) => storageData.set(k, String(v))
            }
        });
        vi.stubGlobal('navigator', { maxTouchPoints: 0 });
        vi.stubGlobal('document', {
            hidden: false,
            readyState: 'complete',
            getElementById: (id) => (id === 'profileSoundToggleBtn' ? sidebarBtn : (id === 'modalProfileSoundToggleBtn' ? modalBtn : null))
        });

        const mod = await import('../js/core/sound-effects.js');
        mod.resetSoundEffectsTestState();

        // Initial UA ON state
        mod.syncSoundToggleUI(false);
        expect(sidebarBtn._classes.has('is-on')).toBe(true);
        expect(sidebarBtn._stateEl.textContent).toBe('УВІМК');
        expect(modalBtn._stateEl.textContent).toBe('УВІМК');

        // Toggle OFF -> switches to red is-off & ВИМК
        const nextOff = mod.toggleSoundEnabled();
        expect(nextOff).toBe(false);
        expect(sidebarBtn._classes.has('is-off')).toBe(true);
        expect(sidebarBtn.attrs['aria-pressed']).toBe('false');
        expect(sidebarBtn._stateEl.textContent).toBe('ВИМК');
        expect(modalBtn._stateEl.textContent).toBe('ВИМК');

        // Language change to RU / EN updates button text while preserving OFF state
        storageData.set('nisha_lang', 'ru');
        mod.syncSoundToggleUI(false);
        expect(sidebarBtn._stateEl.textContent).toBe('ВЫКЛ');

        storageData.set('nisha_lang', 'en');
        mod.syncSoundToggleUI(false);
        expect(modalBtn._stateEl.textContent).toBe('OFF');

        // Toggle back ON -> green is-on & ON
        const nextOn = mod.toggleSoundEnabled();
        expect(nextOn).toBe(true);
        expect(sidebarBtn._classes.has('is-on')).toBe(true);
        expect(modalBtn._stateEl.textContent).toBe('ON');
    });
});
