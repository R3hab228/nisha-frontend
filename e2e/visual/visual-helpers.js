// Общая подготовка страницы для скриншот-тестов.
// Задача: каждый запуск рисует пиксель в пиксель одно и то же. Поэтому:
//  - никаких запросов в интернет: каталог, картинки, курсы валют отдаются из fixtures, остальное блокируется;
//  - часы и Math.random заморожены;
//  - анимации, бегущая строка, мигающий курсор и каретка отключены.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect } from '@playwright/test';
import { FROZEN_NOW, VISUAL_ITEMS } from './fixtures/items.js';

const FIXTURE_IMAGES = Object.fromEntries(
    ['hoodie', 'pants', 'shoes', 'cap'].map(name => [
        name,
        // Playwright собирает тесты в CommonJS, поэтому __dirname, а не import.meta.url.
        readFileSync(path.join(__dirname, 'fixtures', `${name}.png`)),
    ])
);

/**
 * Отвечает на запрос PostgREST к `items` фиксированным каталогом.
 * Поддерживает фильтры, которые использует сайт: id=eq.X и id=in.(a,b).
 * @param {URL} url
 */
function answerItemsQuery(url) {
    let rows = VISUAL_ITEMS;
    const idFilter = url.searchParams.get('id');
    if (idFilter?.startsWith('eq.')) {
        rows = rows.filter(item => item.id === idFilter.slice(3));
    } else if (idFilter?.startsWith('in.(')) {
        const ids = idFilter
            .slice(4, -1)
            .split(',')
            .map(id => id.replace(/"/g, ''));
        rows = rows.filter(item => ids.includes(item.id));
    }
    return rows;
}

/**
 * Перехватывает все внешние запросы и отдаёт детерминированные ответы.
 * @param {import('@playwright/test').Page} page
 */
async function routeNetwork(page) {
    // Supabase Realtime: держим сокет «открытым», но без сервера, чтобы не было переподключений.
    await page.routeWebSocket(/.*/, () => {});

    await page.context().route(
        url => !['127.0.0.1', 'localhost'].includes(url.hostname),
        async route => {
            const url = new URL(route.request().url());
            const { pathname } = url;

            const picture = pathname.match(/item_visual_([a-z]+)_\d+\.png$/)?.[1];
            if (picture && FIXTURE_IMAGES[picture]) {
                return route.fulfill({ status: 200, contentType: 'image/png', body: FIXTURE_IMAGES[picture] });
            }

            if (pathname.endsWith('/rest/v1/items')) {
                return route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    headers: { 'access-control-allow-origin': '*', 'content-range': '0-7/8' },
                    body: JSON.stringify(answerItemsQuery(url)),
                });
            }

            if (pathname.includes('/rest/v1/')) {
                return route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    headers: { 'access-control-allow-origin': '*' },
                    body: '[]',
                });
            }

            if (pathname.endsWith('/api/exchange-rates')) {
                return route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    headers: { 'access-control-allow-origin': '*' },
                    body: JSON.stringify({ rates: { USD: 41.5, EUR: 45 }, source: 'visual-fixture' }),
                });
            }

            // Аналитика, Sentry, шрифты/скрипты третьих сторон, Нова Пошта и т.д. в скриншотах не нужны.
            return route.abort('blockedbyclient');
        }
    );
}

/**
 * Готовит страницу к скриншоту: сеть, время, язык, правила и тур.
 * @param {import('@playwright/test').Page} page
 * @param {{ lang?: 'ua' | 'ru' | 'en' }} [options]
 */
export async function prepareVisualPage(page, { lang = 'ua' } = {}) {
    await routeNetwork(page);
    await page.clock.install({ time: new Date(FROZEN_NOW) });
    await page.addInitScript(
        ({ seedLang }) => {
            // Предсказуемый Math.random (mulberry32), чтобы «случайные» элементы не менялись между запусками.
            let seed = 0x9e3779b9;
            Math.random = () => {
                seed = (seed + 0x6d2b79f5) | 0;
                let t = seed;
                t = Math.imul(t ^ (t >>> 15), t | 1);
                t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
                return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
            };
            try {
                localStorage.setItem('nisha_rules_accepted', 'true');
                localStorage.setItem('nisha_tour_done', 'true');
                localStorage.setItem('nisha_tour_completed', 'true');
                localStorage.setItem('nisha_lang', seedLang);
                localStorage.setItem('i18nextLng', seedLang);
                // Все товары «уже просмотрены»: иначе карточки пульсируют как новые.
                localStorage.setItem(
                    'nisha_seen_items',
                    JSON.stringify([
                        'visual-0001',
                        'visual-0002',
                        'visual-0003',
                        'visual-0004',
                        'visual-0005',
                        'visual-0006',
                        'visual-0007',
                        'visual-0008',
                    ])
                );
            } catch {}
        },
        { seedLang: lang }
    );
}

/**
 * Открывает главную и ждёт, пока каталог, картинки и шрифты полностью отрисуются.
 * @param {import('@playwright/test').Page} page
 * @param {string} [path]
 * @param {number} [expectedCards] сколько карточек должно остаться после фильтров из URL
 */
export async function openCatalog(page, path = '/', expectedCards = VISUAL_ITEMS.length) {
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    const cards = page.locator('#itemsGrid .item-card:not(.skeleton-card)');
    await expect(cards).toHaveCount(expectedCards, { timeout: 15000 });
    await settle(page);
}

/**
 * Ждёт шрифты, загрузку всех видимых картинок и два кадра отрисовки.
 * @param {import('@playwright/test').Page} page
 */
export async function settle(page) {
    await page.evaluate(async () => {
        await document.fonts.ready;
        const images = Array.from(document.images).filter(
            img => img.loading !== 'lazy' || img.getBoundingClientRect().top < innerHeight
        );
        await Promise.all(
            images.map(img =>
                img.complete
                    ? null
                    : new Promise(done => {
                          img.addEventListener('load', done, { once: true });
                          img.addEventListener('error', done, { once: true });
                      })
            )
        );
        await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
    });
}
