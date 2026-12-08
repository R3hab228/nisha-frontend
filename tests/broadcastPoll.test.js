// tests/broadcastPoll.test.js
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

/** Минимальный фейковый элемент DOM (в проекте тесты работают без jsdom) */
function createFakeEl() {
    const classes = new Set();
    /** @type {any} */
    const el = {
        dataset: {},
        style: { setProperty: vi.fn() },
        children: [],
        textContent: '',
        className: '',
        disabled: false,
        title: '',
        attrs: {},
        classList: {
            add: c => classes.add(c),
            remove: c => classes.delete(c),
            contains: c => classes.has(c),
            toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
        },
        setAttribute(k, v) {
            el.attrs[k] = v;
        },
        querySelector: () => null,
        prepend(child) {
            el.children.unshift(child);
        },
        append(child) {
            el.children.push(child);
        },
    };
    return el;
}

/** Опрос на три варианта: корень, кнопки, строка статуса и подписка на клик */
function createPollRoot(pollId = '3b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed') {
    const root = createFakeEl();
    root.dataset = { pollId };
    const status = createFakeEl();
    const buttons = [0, 1, 2].map(idx => {
        const btn = createFakeEl();
        btn.dataset = { pollIdx: String(idx) };
        btn.querySelector = sel => btn.children.find(c => `.${c.className}` === sel) || null;
        return btn;
    });
    /** @type {((e: any) => void) | null} */
    let clickHandler = null;
    root.contains = () => true;
    root.addEventListener = (type, fn) => {
        if (type === 'click') clickHandler = fn;
    };
    root.querySelector = sel => (sel === '.broadcast-poll-status' ? status : null);
    root.querySelectorAll = sel => (sel === '.broadcast-poll-opt' ? buttons : []);
    const container = { querySelectorAll: sel => (sel === '.broadcast-poll' ? [root] : []) };
    const click = idx => {
        const btn = buttons[idx];
        btn.closest = () => btn;
        clickHandler?.({ target: btn });
    };
    return { root, status, buttons, container, click };
}

/** Ждём завершения промисов голосования */
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

describe('Broadcast poll: варианты и каркас', () => {
    it('getPollOptions принимает 2-6 непустых вариантов и обрезает мусор', async () => {
        const { getPollOptions } = await import('../js/core/broadcast-poll.js');
        expect(getPollOptions({ poll_options: ['  Синий ', 'Чёрный'] })).toEqual(['Синий', 'Чёрный']);
        expect(getPollOptions({ poll_options: ['Один'] })).toEqual([]);
        expect(getPollOptions({ poll_options: ['', '  ', 'Только один'] })).toEqual([]);
        expect(getPollOptions({ poll_options: ['1', '2', '3', '4', '5', '6', '7'] })).toEqual([]);
        expect(getPollOptions({ poll_options: 'нет' })).toEqual([]);
        expect(getPollOptions(null)).toEqual([]);
        expect(getPollOptions({ poll_options: ['x'.repeat(100), 'b'] })[0]).toHaveLength(60);
    });

    it('buildPollHtml экранирует варианты и не рисует опрос без id или вариантов', async () => {
        const { buildPollHtml } = await import('../js/core/broadcast-poll.js');
        const html = buildPollHtml({ id: 'abc-id', poll_options: ['<img src=x onerror=alert(1)>', 'Да & нет'] });
        expect(html).toContain('class="broadcast-poll"');
        expect(html).toContain('data-poll-id="abc-id"');
        expect(html).toContain('data-poll-idx="0"');
        expect(html).toContain('data-poll-idx="1"');
        expect(html).not.toContain('<img');
        expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
        expect(html).toContain('Да &amp; нет');
        expect(buildPollHtml({ id: 'abc-id', poll_options: ['Один'] })).toBe('');
        expect(buildPollHtml({ poll_options: ['Да', 'Нет'] })).toBe('');
    });
});

describe('Broadcast poll: голосование на странице', () => {
    beforeEach(() => {
        vi.resetModules();
        vi.stubGlobal('document', { createElement: () => createFakeEl() });
        vi.stubGlobal('clientFingerprint', 'fp_device_0001');
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('клик отправляет голос на бэкенд и показывает результаты с отметкой выбора', async () => {
        const api = {
            get: vi.fn(async () => ({ success: true, myVote: null, counts: [0, 0, 0] })),
            post: vi.fn(async () => ({
                success: true,
                options: ['A', 'B', 'C'],
                counts: [1, 3, 0],
                total: 4,
                myVote: 1,
            })),
        };
        vi.stubGlobal('apiClient', api);
        const { mountBroadcastPolls } = await import('../js/core/broadcast-poll.js');
        const poll = createPollRoot();
        mountBroadcastPolls(poll.container);
        await flush();

        poll.click(1);
        await flush();

        expect(api.post).toHaveBeenCalledWith(
            '/api/broadcast-poll/vote',
            { broadcastId: '3b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed', optionIdx: 1, viewerId: 'fp_device_0001' },
            expect.any(Object)
        );
        expect(poll.root.classList.contains('is-voted')).toBe(true);
        expect(poll.buttons.every(b => b.disabled)).toBe(true);
        expect(poll.buttons[1].classList.contains('is-mine')).toBe(true);
        expect(poll.buttons[0].classList.contains('is-mine')).toBe(false);
        const pctOf = btn => btn.children.find(c => c.className === 'broadcast-poll-pct').textContent;
        expect(pctOf(poll.buttons[0])).toBe('25%');
        expect(pctOf(poll.buttons[1])).toBe('✓ 75%');
        expect(pctOf(poll.buttons[2])).toBe('0%');
        expect(poll.status.textContent).toContain('4');
    });

    it('второй клик после голосования ничего не отправляет', async () => {
        const api = {
            get: vi.fn(async () => ({ success: true, myVote: null, counts: [0, 0, 0] })),
            post: vi.fn(async () => ({ success: true, counts: [1, 0, 0], total: 1, myVote: 0 })),
        };
        vi.stubGlobal('apiClient', api);
        const { mountBroadcastPolls } = await import('../js/core/broadcast-poll.js');
        const poll = createPollRoot();
        mountBroadcastPolls(poll.container);
        poll.click(0);
        await flush();
        poll.click(2);
        await flush();
        expect(api.post).toHaveBeenCalledTimes(1);
    });

    it('если зритель уже голосовал, результаты показываются сразу при открытии', async () => {
        const api = {
            get: vi.fn(async () => ({
                success: true,
                options: ['A', 'B', 'C'],
                counts: [2, 0, 2],
                total: 4,
                myVote: 2,
            })),
            post: vi.fn(),
        };
        vi.stubGlobal('apiClient', api);
        const { mountBroadcastPolls } = await import('../js/core/broadcast-poll.js');
        const poll = createPollRoot();
        mountBroadcastPolls(poll.container);
        await flush();
        expect(api.get).toHaveBeenCalledWith(
            expect.stringContaining('/api/broadcast-poll/3b9d6bcd'),
            expect.any(Object)
        );
        expect(poll.root.classList.contains('is-voted')).toBe(true);
        expect(poll.buttons[2].classList.contains('is-mine')).toBe(true);
    });

    it('при ошибке сети показывает сообщение и позволяет попробовать снова', async () => {
        const api = {
            get: vi.fn(async () => ({ success: true, myVote: null, counts: [0, 0, 0] })),
            post: vi
                .fn()
                .mockRejectedValueOnce(new Error('network'))
                .mockResolvedValueOnce({ success: true, counts: [0, 1, 0], total: 1, myVote: 1 }),
        };
        vi.stubGlobal('apiClient', api);
        const { mountBroadcastPolls } = await import('../js/core/broadcast-poll.js');
        const poll = createPollRoot();
        mountBroadcastPolls(poll.container);
        poll.click(1);
        await flush();

        expect(poll.root.classList.contains('is-voted')).toBe(false);
        expect(poll.status.classList.contains('is-error')).toBe(true);
        expect(poll.status.textContent).not.toBe('');
        expect(poll.buttons.every(b => !b.disabled)).toBe(true);

        poll.click(1);
        await flush();
        expect(api.post).toHaveBeenCalledTimes(2);
        expect(poll.root.classList.contains('is-voted')).toBe(true);
    });
});

describe('Broadcast poll: звук, тост и плавное закрытие', () => {
    beforeEach(() => {
        vi.resetModules();
        vi.useFakeTimers();
        vi.stubGlobal('document', { createElement: () => createFakeEl() });
        vi.stubGlobal('clientFingerprint', 'fp_device_0001');
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    /** Фейковое окно рассылки вокруг опроса */
    function attachOverlay(poll) {
        const box = { style: {} };
        const overlay = {
            style: {},
            firstElementChild: box,
            isConnected: true,
            _nishaDismiss: vi.fn(() => {
                overlay.isConnected = false;
            }),
            remove: vi.fn(() => {
                overlay.isConnected = false;
            }),
        };
        poll.root.closest = sel => (sel === '.terminal-modal-overlay' ? overlay : null);
        return { overlay, box };
    }

    it('после голоса: звук сразу, потом плавное затухание, закрытие окна и тост «Спасибо за голос»', async () => {
        const api = {
            get: vi.fn(async () => ({ success: true, myVote: null, counts: [0, 0, 0] })),
            post: vi.fn(async () => ({ success: true, counts: [0, 1, 0], total: 1, myVote: 1 })),
        };
        vi.stubGlobal('apiClient', api);
        const { registerActions } = await import('../js/core/action-registry.js');
        const playSound = vi.fn();
        const showToast = vi.fn();
        registerActions({ playSound, showToast });
        const { mountBroadcastPolls } = await import('../js/core/broadcast-poll.js');
        const poll = createPollRoot();
        const { overlay, box } = attachOverlay(poll);
        mountBroadcastPolls(poll.container);
        await vi.advanceTimersByTimeAsync(0);

        poll.click(1);
        await vi.advanceTimersByTimeAsync(0);
        expect(playSound).toHaveBeenCalledWith('chimes', { kind: 'success' });
        // Результаты видны, окно ещё на месте, тоста пока нет
        expect(overlay._nishaDismiss).not.toHaveBeenCalled();
        expect(showToast).not.toHaveBeenCalled();
        expect(overlay.style.opacity).toBeUndefined();

        await vi.advanceTimersByTimeAsync(1450);
        expect(showToast).toHaveBeenCalledTimes(1);
        expect(showToast).toHaveBeenCalledWith(expect.stringContaining('Спасибо за голос'), 'success');
        expect(overlay.style.opacity).toBe('0');
        expect(overlay.style.transition).toContain('opacity');
        expect(box.style.transform).toContain('scale');
        expect(overlay._nishaDismiss).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(600);
        expect(overlay._nishaDismiss).toHaveBeenCalledTimes(1);
    });

    it('если зритель уже голосовал, окно закрывается без тоста и звука', async () => {
        const api = {
            get: vi.fn(async () => ({ success: true, counts: [2, 0, 2], total: 4, myVote: 2 })),
            post: vi.fn(),
        };
        vi.stubGlobal('apiClient', api);
        const { registerActions } = await import('../js/core/action-registry.js');
        const playSound = vi.fn();
        const showToast = vi.fn();
        registerActions({ playSound, showToast });
        const { mountBroadcastPolls } = await import('../js/core/broadcast-poll.js');
        const poll = createPollRoot();
        const { overlay } = attachOverlay(poll);
        mountBroadcastPolls(poll.container);
        // Сначала даём ответу сервера дойти до обработчика (он ставит таймер), потом перематываем время
        await vi.advanceTimersByTimeAsync(0);
        await vi.advanceTimersByTimeAsync(2000);
        expect(overlay._nishaDismiss).toHaveBeenCalledTimes(1);
        expect(showToast).not.toHaveBeenCalled();
        expect(playSound).not.toHaveBeenCalled();
    });

    it('если окно закрыли вручную до конца задержки, тост всё равно показывается, а закрытие не дублируется', async () => {
        const api = {
            get: vi.fn(async () => ({ success: true, myVote: null, counts: [0, 0, 0] })),
            post: vi.fn(async () => ({ success: true, counts: [1, 0, 0], total: 1, myVote: 0 })),
        };
        vi.stubGlobal('apiClient', api);
        const { registerActions } = await import('../js/core/action-registry.js');
        const showToast = vi.fn();
        registerActions({ playSound: vi.fn(), showToast });
        const { mountBroadcastPolls } = await import('../js/core/broadcast-poll.js');
        const poll = createPollRoot();
        const { overlay } = attachOverlay(poll);
        mountBroadcastPolls(poll.container);
        poll.click(0);
        await vi.advanceTimersByTimeAsync(0);
        overlay.isConnected = false;
        await vi.advanceTimersByTimeAsync(3000);
        expect(showToast).toHaveBeenCalledTimes(1);
        expect(overlay._nishaDismiss).not.toHaveBeenCalled();
    });
});

describe('Broadcast poll: подключение к рассылке и темам', () => {
    const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');

    it('рассылка запрашивает poll_options и откатывается на старый запрос, пока нет миграции', () => {
        const src = read('js/core/app-broadcast.js');
        expect(src).toContain("'id, message_text, image_url, image_urls, poll_options'");
        expect(src).toContain("'id, message_text, image_url, image_urls'");
        expect(src).toContain('poll_options');
    });

    it('окно рассылки подключает модуль опроса, а санитайзер пропускает нужные атрибуты', () => {
        const src = read('js/core/helpers-terminal-modals.js');
        expect(src).toContain("overlay.querySelector('.broadcast-poll')");
        expect(src).toContain("'data-poll-id'");
        expect(src).toContain("'data-poll-idx'");
    });

    it('опрос открывается без кнопки «Понятно»: hideButton доходит до окна', () => {
        const modal = read('js/core/helpers-terminal-modals.js');
        expect(modal).toContain('options.hideButton');
        expect(modal).toContain('const btn = hideButton ? null');
        expect(read('js/ui/system-features.js')).toContain('hideButton: Boolean(options && options.hideButton)');
        const broadcast = read('js/core/app-broadcast.js');
        expect(broadcast).toContain('{ persistent: false, hideButton: true }');
        expect(broadcast).toContain('window.pendingBroadcastOptions');
        expect(read('js/catalog/catalog-ui-info.js')).toContain('pendingBroadcastOptions');
    });

    it('обе темы оформляют опрос, а тексты есть на трёх языках', () => {
        expect(read('css/lazy-broadcast-poll.css')).toContain('.broadcast-poll-opt');
        const winter = read('public/themes/winter.css');
        expect(winter).toContain('html[data-theme="winter"] .broadcast-poll-opt');
        expect(winter).toContain('html[data-theme="winter"] .broadcast-poll-opt.is-mine');
        for (const lang of ['ru', 'ua', 'en']) {
            const tr = JSON.parse(read(`locales/${lang}.json`)).translation.broadcast_poll;
            expect(Object.keys(tr).toSorted()).toEqual(['error', 'thanks', 'title', 'total', 'voted']);
            expect(JSON.parse(read(`public/locales/${lang}.json`)).translation.broadcast_poll).toEqual(tr);
            expect(tr.thanks).toContain(':)');
        }
    });
});
