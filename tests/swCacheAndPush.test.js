// @ts-nocheck
// Поведение public/sw.js: чистка кэшей, отдельный кэш иконок, срок хранения картинок,
// таймаут сети для каталога, одна копия HTML на страницу и пуши без данных.
import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(__dirname, '..');
const ORIGIN = 'https://www.nisha-store.shop';
const SW_SRC = fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8');
const DAY = 24 * 60 * 60 * 1000;

/** Cache API в памяти: порядок ключей = порядок вставки, как в браузере. */
function createFakeCaches() {
    const stores = new Map();
    const abs = k => (typeof k === 'string' ? new URL(k, ORIGIN).href : k.url);
    const toResponse = e => new Response(e.body.slice(0), { status: e.status, headers: e.headers });
    const open = name => {
        if (!stores.has(name)) stores.set(name, new Map());
        const m = stores.get(name);
        return {
            async put(k, res) {
                const key = abs(k);
                const entry = { body: await res.arrayBuffer(), status: res.status, headers: [...res.headers] };
                m.delete(key);
                m.set(key, entry);
            },
            async add(k) {
                m.set(abs(k), { body: new ArrayBuffer(1), status: 200, headers: [['content-type', 'image/png']] });
            },
            async match(k) {
                const e = m.get(abs(k));
                return e ? toResponse(e) : undefined;
            },
            async keys() {
                return [...m.keys()].map(u => new Request(u));
            },
            async delete(k) {
                return m.delete(abs(k));
            },
        };
    };
    return {
        stores,
        keysOf: name => [...(stores.get(name) || new Map()).keys()],
        api: {
            open: async name => open(name),
            keys: async () => [...stores.keys()],
            delete: async n => stores.delete(n),
            async match(k) {
                for (const name of stores.keys()) {
                    const hit = await open(name).match(k);
                    if (hit) return hit;
                }
                return undefined;
            },
        },
    };
}

function loadSw({ caches, fetch, origin = ORIGIN, showNotification = vi.fn(async () => {}) }) {
    const listeners = {};
    const self = {
        location: new URL(origin + '/sw.js'),
        registration: {
            showNotification,
            pushManager: { getSubscription: async () => null },
            unregister: async () => true,
        },
        clients: { claim: async () => {} },
        addEventListener: (ev, fn) => {
            (listeners[ev] ||= []).push(fn);
        },
        skipWaiting: () => {},
    };
    vm.runInNewContext(SW_SRC, {
        self,
        caches,
        fetch,
        Response,
        Request,
        Headers,
        URL,
        FormData,
        File,
        Blob,
        console: { log() {}, warn() {}, error() {}, info() {} },
        // через globalThis, чтобы работали фейковые таймеры Vitest
        setTimeout: (...a) => globalThis.setTimeout(...a),
        clearTimeout: (...a) => globalThis.clearTimeout(...a),
        Promise,
        Date,
        Math,
        Set,
        Map,
        JSON,
        String,
        Number,
        Array,
        Object,
        encodeURIComponent,
    });
    return { listeners, showNotification };
}

/** Прогоняет событие через обработчики и возвращает ответ + промисы waitUntil. */
function dispatchFetch(listeners, request) {
    const waits = [];
    let responded = null;
    const event = {
        request,
        respondWith: p => {
            if (!responded) responded = Promise.resolve(p);
        },
        waitUntil: p => waits.push(Promise.resolve(p)),
    };
    for (const fn of listeners.fetch) {
        fn(event);
        if (responded) break;
    }
    return {
        response: responded,
        async settle() {
            const res = responded ? await responded : null;
            // waitUntil может добавляться по ходу — ждём до тишины
            for (let i = 0; i < waits.length; i++) await waits[i];
            return res;
        },
    };
}

async function dispatchLifecycle(listeners, type, extra = {}) {
    const waits = [];
    for (const fn of listeners[type] || []) fn({ ...extra, waitUntil: p => waits.push(Promise.resolve(p)) });
    for (let i = 0; i < waits.length; i++) await waits[i];
}

const imageUrl = n => `https://cdn.nisha-store.shop/storage/v1/object/public/items-images/${n}.webp`;
const imageResponse = () => new Response(new Uint8Array(4), { status: 200, headers: { 'content-type': 'image/webp' } });

/** Запрос навигации: у настоящего Request нельзя задать mode 'navigate'. */
const navigate = url => ({ url, method: 'GET', mode: 'navigate', cache: 'default', headers: new Headers() });

afterEach(() => {
    vi.useRealTimers();
});

describe('sw.js: чистка кэша картинок', () => {
    it('чистит сразу внутри waitUntil, а не по таймеру, и удаляет самые старые записи', async () => {
        const fake = createFakeCaches();
        const images = await fake.api.open('nisha-images-v5');
        for (let i = 0; i < 150; i++) await images.put(imageUrl('old-' + i), imageResponse());
        const { listeners } = loadSw({ caches: fake.api, fetch: async () => imageResponse() });

        const run = dispatchFetch(listeners, new Request(imageUrl('new')));
        await run.settle();

        const keys = fake.keysOf('nisha-images-v5');
        expect(keys).toHaveLength(150);
        expect(keys).not.toContain(imageUrl('old-0'));
        expect(keys).toContain(imageUrl('new'));
        expect(SW_SRC).not.toContain('scheduleTrimCache');
    });

    it('иконки пушей лежат в отдельном кэше и не вытесняются картинками товаров', async () => {
        const fake = createFakeCaches();
        const { listeners } = loadSw({ caches: fake.api, fetch: async () => imageResponse() });
        await dispatchLifecycle(listeners, 'install');
        expect(fake.keysOf('nisha-icons-v1')).toContain(ORIGIN + '/badge.png?v=12');
        expect(fake.keysOf('nisha-images-v5')).toHaveLength(0);

        for (let i = 0; i < 160; i++) await dispatchFetch(listeners, new Request(imageUrl('p' + i))).settle();
        expect(fake.keysOf('nisha-images-v5')).toHaveLength(150);
        expect(fake.keysOf('nisha-icons-v1')).toContain(ORIGIN + '/icon-192.png?v=12');
    });

    it('activate удаляет старые кэши (nisha-images-v4, прошлые сборки) и оставляет нужные', async () => {
        const fake = createFakeCaches();
        for (const name of [
            'nisha-images-v4',
            'nisha-cache-oldbuild',
            'nisha-images-v5',
            'nisha-icons-v1',
            'nisha-api-v2',
            'nisha-share-target',
        ]) {
            await fake.api.open(name);
        }
        const { listeners } = loadSw({ caches: fake.api, fetch: async () => imageResponse() });
        await dispatchLifecycle(listeners, 'activate');
        expect([...fake.stores.keys()].sort()).toEqual([
            'nisha-api-v2',
            'nisha-icons-v1',
            'nisha-images-v5',
            'nisha-share-target',
        ]);
    });
});

describe('sw.js: срок хранения картинок', () => {
    async function cachedImage(fake, ageMs) {
        const images = await fake.api.open('nisha-images-v5');
        await images.put(
            imageUrl('a'),
            new Response('cached', {
                headers: { 'content-type': 'image/webp', 'x-sw-cached-at': String(Date.now() - ageMs) },
            })
        );
    }

    it('свежая копия отдаётся без сети', async () => {
        const fake = createFakeCaches();
        await cachedImage(fake, 2 * DAY);
        const fetch = vi.fn(async () => imageResponse());
        const { listeners } = loadSw({ caches: fake.api, fetch });
        const res = await dispatchFetch(listeners, new Request(imageUrl('a'))).settle();
        expect(await res.text()).toBe('cached');
        expect(fetch).not.toHaveBeenCalled();
    });

    it('копия старше 30 дней обновляется из сети, а без сети всё равно показывается', async () => {
        const fake = createFakeCaches();
        await cachedImage(fake, 31 * DAY);
        const fetch = vi.fn(async () => new Response('fresh', { headers: { 'content-type': 'image/webp' } }));
        const { listeners } = loadSw({ caches: fake.api, fetch });
        const res = await dispatchFetch(listeners, new Request(imageUrl('a'))).settle();
        expect(await res.text()).toBe('fresh');
        const stored = await (await fake.api.open('nisha-images-v5')).match(imageUrl('a'));
        expect(Number(stored.headers.get('x-sw-cached-at'))).toBeGreaterThan(Date.now() - 60_000);

        const fake2 = createFakeCaches();
        await cachedImage(fake2, 31 * DAY);
        const offline = loadSw({
            caches: fake2.api,
            fetch: async () => {
                throw new TypeError('offline');
            },
        });
        const stale = await dispatchFetch(offline.listeners, new Request(imageUrl('a'))).settle();
        expect(await stale.text()).toBe('cached');
    });
});

describe('sw.js: каталог на плохой сети', () => {
    const itemsUrl = 'https://cdn.nisha-store.shop/rest/v1/items?select=id,images&limit=20';

    it('если сеть молчит 4 секунды, отдаёт сохранённую копию, а ответ сети потом дописывает в кэш', async () => {
        vi.useFakeTimers();
        const fake = createFakeCaches();
        await (await fake.api.open('nisha-api-v2')).put(itemsUrl, new Response('[{"id":"old"}]'));
        let resolveNetwork;
        const fetch = vi.fn(() => new Promise(r => (resolveNetwork = r)));
        const { listeners } = loadSw({ caches: fake.api, fetch });

        const run = dispatchFetch(listeners, new Request(itemsUrl));
        let done = null;
        run.response.then(r => (done = r));
        await vi.advanceTimersByTimeAsync(3900);
        expect(done).toBeNull();
        await vi.advanceTimersByTimeAsync(200);
        expect(await done.text()).toBe('[{"id":"old"}]');

        resolveNetwork(new Response('[{"id":"new"}]', { status: 200 }));
        await run.settle();
        const stored = await (await fake.api.open('nisha-api-v2')).match(itemsUrl);
        expect(await stored.text()).toBe('[{"id":"new"}]');
    });

    it('без сохранённой копии ждёт сеть дольше таймаута, а офлайн отдаёт пустой список 503', async () => {
        vi.useFakeTimers();
        const fake = createFakeCaches();
        let resolveNetwork;
        const { listeners } = loadSw({ caches: fake.api, fetch: () => new Promise(r => (resolveNetwork = r)) });
        const run = dispatchFetch(listeners, new Request(itemsUrl));
        let done = null;
        run.response.then(r => (done = r));
        await vi.advanceTimersByTimeAsync(10_000);
        expect(done).toBeNull();
        resolveNetwork(new Response('[{"id":"slow"}]', { status: 200 }));
        expect(await (await run.settle()).text()).toBe('[{"id":"slow"}]');

        vi.useRealTimers();
        const offline = loadSw({
            caches: createFakeCaches().api,
            fetch: async () => {
                throw new TypeError('offline');
            },
        });
        const res = await dispatchFetch(offline.listeners, new Request(itemsUrl)).settle();
        expect(res.status).toBe(503);
        expect(await res.text()).toBe('[]');
    });
});

describe('sw.js: одна копия HTML на страницу', () => {
    it('ссылки с разными параметрами не плодят копии, а офлайн открываются из сохранённой страницы', async () => {
        const fake = createFakeCaches();
        const html = () => new Response('<html>shop</html>', { status: 200, headers: { 'content-type': 'text/html' } });
        // у настоящего fetch ответ basic; Response из конструктора — default, поэтому подменяем type
        const basic = () => Object.defineProperty(html(), 'type', { value: 'basic' });
        const online = loadSw({ caches: fake.api, fetch: async () => basic() });
        await dispatchFetch(online.listeners, navigate(ORIGIN + '/?item=1')).settle();
        await dispatchFetch(online.listeners, navigate(ORIGIN + '/?item=2&utm_source=tg')).settle();

        const buildCache = [...fake.stores.keys()].find(n => n.startsWith('nisha-cache-'));
        expect(fake.keysOf(buildCache)).toEqual([ORIGIN + '/']);

        const offline = loadSw({
            caches: fake.api,
            fetch: async () => {
                throw new TypeError('offline');
            },
        });
        const res = await dispatchFetch(offline.listeners, navigate(ORIGIN + '/?item=9')).settle();
        expect(await res.text()).toBe('<html>shop</html>');
    });
});

describe('sw.js: пуши', () => {
    async function push(data, origin) {
        const { listeners, showNotification } = loadSw({
            caches: createFakeCaches().api,
            fetch: async () => imageResponse(),
            origin,
        });
        await dispatchLifecycle(listeners, 'push', { data });
        return showNotification;
    }

    it('пуш без данных показывает уведомление NISHA STORE, а не общее уведомление браузера', async () => {
        const show = await push(null);
        expect(show).toHaveBeenCalledTimes(1);
        const [title, options] = show.mock.calls[0];
        expect(title).toBe('NISHA STORE');
        expect(options.body).toBe('');
        expect(options.data.url).toBe(ORIGIN + '/');
    });

    it('обычный пуш с JSON и пуш с текстом работают как раньше', async () => {
        const show = await push({ json: () => ({ title: 'Новый дроп', body: 'Залетай', url: '/?item=5' }) });
        expect(show.mock.calls[0][0]).toBe('Новый дроп');
        expect(show.mock.calls[0][1]).toMatchObject({ body: 'Залетай', data: { url: '/?item=5' } });

        const text = await push({
            json: () => {
                throw new SyntaxError('not json');
            },
            text: () => 'Просто текст',
        });
        expect(text.mock.calls[0]).toEqual(['NISHA STORE', expect.objectContaining({ body: 'Просто текст' })]);
    });

    it('на превью vercel.app пуши по-прежнему не показываются', async () => {
        const show = await push({ json: () => ({ title: 'x' }) }, 'https://nisha-git-x.vercel.app');
        expect(show).not.toHaveBeenCalled();
    });
});
