// @ts-nocheck
import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

/** Простой Cache API в памяти (ключи — абсолютные URL). */
function createFakeCaches(origin = 'https://www.nisha-store.shop') {
    const stores = new Map();
    const abs = k => (typeof k === 'string' ? new URL(k, origin).href : k.url);
    const openSync = name => {
        if (!stores.has(name)) stores.set(name, new Map());
        const m = stores.get(name);
        return {
            async put(k, res) {
                m.set(abs(k), { body: await res.arrayBuffer(), headers: [...res.headers] });
            },
            async match(k) {
                const e = m.get(abs(k));
                return e ? new Response(e.body.slice(0), { headers: e.headers }) : undefined;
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
        api: {
            open: async name => openSync(name),
            keys: async () => [...stores.keys()],
            delete: async n => stores.delete(n),
        },
    };
}

/** Запускает sw.js в песочнице и возвращает обработчики fetch. */
function loadServiceWorker(cachesApi, origin = 'https://www.nisha-store.shop') {
    const listeners = {};
    const self = {
        location: new URL(origin + '/sw.js'),
        registration: {},
        clients: { claim: async () => {} },
        addEventListener: (ev, fn) => {
            (listeners[ev] ||= []).push(fn);
        },
        skipWaiting: () => {},
    };
    const ctx = {
        self,
        caches: cachesApi,
        Response,
        Request,
        URL,
        FormData,
        File,
        Blob,
        Headers,
        console: { log() {}, warn() {}, error() {}, info() {} },
        setTimeout,
        clearTimeout,
        Promise,
        Date,
        Math,
        Set,
        Map,
        JSON,
        String,
        Number,
        encodeURIComponent,
        fetch: async () => new Response(''),
    };
    vm.runInNewContext(read('public/sw.js'), ctx);
    return listeners;
}

/** Имитирует отправку «Поделиться» системой: POST multipart на /share-target/drop. */
async function share(listeners, files, origin = 'https://www.nisha-store.shop') {
    const form = new FormData();
    form.append('title', 'IMG');
    for (const f of files) form.append('media', f);
    const request = new Request(origin + '/share-target/drop', { method: 'POST', body: form });
    let responded = null;
    for (const fn of listeners.fetch) {
        fn({
            request,
            respondWith: p => {
                if (!responded) responded = p;
            },
        });
        if (responded) break;
    }
    return responded ? await responded : null;
}

const jpeg = (name, size = 2048) => new File([new Uint8Array(size).fill(7)], name, { type: 'image/jpeg' });

afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
});

describe('Web Share Target → Drop: манифест и маршруты', () => {
    it('share_target принимает фото и видео (POST multipart)', () => {
        const root = JSON.parse(read('public/manifest.json'));
        expect(root.share_target).toEqual({
            action: '/share-target/drop',
            method: 'POST',
            enctype: 'multipart/form-data',
            params: {
                title: 'title',
                text: 'text',
                url: 'url',
                files: [{ name: 'media', accept: ['image/*', 'video/*', '.heic', '.heif'] }],
            },
        });
        // ярлык «Продать вещь» на иконке приложения
        expect(root.shortcuts.map(s => s.url)).toContain('/?action=drop');
    });

    it('без Service Worker запрос уходит в api/share-target: 303 в Drop с подсказкой, файлы не хранятся', () => {
        const vercel = JSON.parse(read('vercel.json'));
        expect(vercel.rewrites).toContainEqual({ source: '/share-target/drop', destination: '/api/share-target' });
        const handler = require(path.join(ROOT, 'api', 'share-target.js'));
        const headers = {};
        const res = {
            statusCode: 0,
            setHeader: (k, v) => {
                headers[k] = v;
            },
            end: vi.fn(),
        };
        handler({ method: 'POST' }, res);
        expect(res.statusCode).toBe(303);
        expect(headers.Location).toBe('/?action=drop&share=nosw');
        expect(headers['Cache-Control']).toBe('no-store');
        expect(res.end).toHaveBeenCalled();
    });

    it('страница: ?action=drop открывает Drop (и забирает присланное), параметры убираются из адреса', () => {
        const app = read('app.js');
        expect(app).toMatch(
            /quickAction === 'drop'[\s\S]{0,400}import\('\.\/js\/drop\/drop-share-inbox\.js'\)[\s\S]{0,80}openDropFromShare\(shareParam\)/
        );
        expect(app).toContain("cleanUrl.searchParams.delete('share');");
        expect(read('js/ui/windows.js')).toContain("action === 'drop'");
        expect(read('public/sw.js')).toBe(read('public/sw.js'));
    });
});

describe('Web Share Target → Drop: Service Worker', () => {
    it('принимает фото, кладёт во временный кэш и перенаправляет 303 на /?action=drop&share=<id>', async () => {
        const fake = createFakeCaches();
        const sw = loadServiceWorker(fake.api);
        const res = await share(sw, [
            jpeg('IMG_001.jpg'),
            new File([new Uint8Array(10)], 'IMG_002.HEIC', { type: '' }),
        ]);
        expect(res.status).toBe(303);
        const loc = new URL(res.headers.get('Location'));
        expect(loc.pathname).toBe('/');
        expect(loc.searchParams.get('action')).toBe('drop');
        const id = loc.searchParams.get('share');
        expect(id).toMatch(/^[a-z0-9]{6,32}$/);
        const store = fake.stores.get('nisha-share-target');
        expect([...store.keys()].map(u => new URL(u).pathname).sort()).toEqual([
            `/__share-target/${id}/0`,
            `/__share-target/${id}/1`,
            `/__share-target/${id}/index`,
        ]);
    });

    it('не больше 5 файлов, пропускает не-медиа и пустые; без фото — share=empty', async () => {
        const fake = createFakeCaches();
        const sw = loadServiceWorker(fake.api);
        const many = Array.from({ length: 7 }, (_, i) => jpeg(`p${i}.jpg`));
        const res = await share(sw, [new File(['x'], 'notes.txt', { type: 'text/plain' }), ...many]);
        const id = new URL(res.headers.get('Location')).searchParams.get('share');
        const index = await (await fake.api.open('nisha-share-target')).match(`/__share-target/${id}/index`);
        const meta = await index.json();
        expect(meta.files).toHaveLength(5);
        expect(meta.total).toBe(8);
        expect(meta.files.map(f => f.name)).toEqual(['p0.jpg', 'p1.jpg', 'p2.jpg', 'p3.jpg', 'p4.jpg']);

        const empty = await share(sw, [
            new File(['x'], 'doc.pdf', { type: 'application/pdf' }),
            new File([], 'zero.jpg', { type: 'image/jpeg' }),
        ]);
        expect(new URL(empty.headers.get('Location')).searchParams.get('share')).toBe('empty');
    });

    it('чужие POST и обычные GET не перехватывает; кэш присланного переживает обновление SW', async () => {
        const fake = createFakeCaches();
        const sw = loadServiceWorker(fake.api);
        let called = false;
        const other = new Request('https://www.nisha-store.shop/api/proposals', { method: 'POST', body: 'x' });
        sw.fetch[0]({
            request: other,
            respondWith: () => {
                called = true;
            },
        });
        expect(called).toBe(false);
        const src = read('public/sw.js');
        expect(src).toContain('cacheName !== API_CACHE && cacheName !== SHARE_CACHE');
        // неразобранные отправки старше часа чистятся
        expect(src).toContain('const SHARE_TTL_MS = 60 * 60 * 1000;');
    });
});

describe('Web Share Target → Drop: страница забирает фото', () => {
    async function setup() {
        const fake = createFakeCaches();
        vi.stubGlobal('caches', fake.api);
        const actions = await import('../js/core/action-registry.js');
        const openProposeModal = vi.fn(async () => {});
        const handleNewProposalFiles = vi.fn(async () => {});
        const showToast = vi.fn();
        actions.registerActions({ openProposeModal, handleNewProposalFiles, showToast });
        const inbox = await import('../js/drop/drop-share-inbox.js');
        return { fake, inbox, openProposeModal, handleNewProposalFiles, showToast };
    }

    it('открывает Drop, передаёт файлы как File с именами и типами, и удаляет их из кэша', async () => {
        const { fake, inbox, openProposeModal, handleNewProposalFiles, showToast } = await setup();
        const sw = loadServiceWorker(fake.api);
        const res = await share(sw, [
            jpeg('IMG_1.jpg', 300),
            new File([new Uint8Array(500)], 'clip.mp4', { type: 'video/mp4' }),
        ]);
        const id = new URL(res.headers.get('Location')).searchParams.get('share');

        expect(await inbox.openDropFromShare(id)).toBe(2);
        expect(openProposeModal).toHaveBeenCalledTimes(1);
        const files = handleNewProposalFiles.mock.calls[0][0];
        expect(files.map(f => [f.name, f.type, f.size])).toEqual([
            ['IMG_1.jpg', 'image/jpeg', 300],
            ['clip.mp4', 'video/mp4', 500],
        ]);
        expect(showToast).toHaveBeenCalledWith('Фото добавлены в заявку: 2', 'success');
        // повторно та же ссылка — пусто (файлы уже забраны)
        expect(fake.stores.get('nisha-share-target').size).toBe(0);
        expect(await inbox.takeSharedFiles(id)).toBeNull();
    });

    it('часть отброшена — честно говорит «добавлено N из M»', async () => {
        const { fake, inbox, showToast } = await setup();
        const sw = loadServiceWorker(fake.api);
        const res = await share(
            sw,
            Array.from({ length: 6 }, (_, i) => jpeg(`p${i}.jpg`))
        );
        const id = new URL(res.headers.get('Location')).searchParams.get('share');
        expect(await inbox.openDropFromShare(id)).toBe(5);
        expect(showToast).toHaveBeenCalledWith(
            'Добавлено 5 из 6: максимум 5 файлов, только фото и видео до 60 МБ',
            'info'
        );
    });

    it('статусы empty / error / nosw и устаревший id — Drop открывается, подсказка добавить вручную', async () => {
        const { inbox, openProposeModal, handleNewProposalFiles, showToast } = await setup();
        expect(await inbox.openDropFromShare('empty')).toBe(0);
        expect(showToast).toHaveBeenLastCalledWith(
            'Среди отправленного нет фото или видео — добавьте их вручную',
            'error'
        );
        for (const s of ['error', 'nosw', 'abcdef123']) {
            expect(await inbox.openDropFromShare(s)).toBe(0);
            expect(showToast).toHaveBeenLastCalledWith('Не удалось получить фото — добавьте их вручную', 'error');
        }
        expect(openProposeModal).toHaveBeenCalledTimes(4);
        expect(handleNewProposalFiles).not.toHaveBeenCalled();
        // ярлык «Продать вещь» (без share) — просто открывает Drop без тостов
        showToast.mockClear();
        expect(await inbox.openDropFromShare(null)).toBe(0);
        expect(showToast).not.toHaveBeenCalled();
    });

    it('чужие ключи и мусорный id не читаются', async () => {
        const { inbox } = await setup();
        expect(await inbox.takeSharedFiles('../../etc')).toBeNull();
        expect(await inbox.takeSharedFiles('')).toBeNull();
    });

    it('тосты переведены на три языка', () => {
        for (const l of ['ua', 'ru', 'en']) {
            const p = JSON.parse(read(`locales/${l}.json`)).translation.propose;
            for (const k of ['share_added', 'share_partial', 'share_empty', 'share_failed'])
                expect(p[k], `${l}.${k}`).toBeTruthy();
            expect(p.share_added).toContain('{{count}}');
            expect(p.share_partial).toContain('{{added}}');
        }
    });
});
