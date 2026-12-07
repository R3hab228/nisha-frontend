// Фиксированный каталог для скриншот-тестов: те же поля, что отдаёт таблица `items` в Supabase.
// Картинки лежат рядом (fixtures/*.png) и подставляются вместо запросов к CDN.

const STORAGE = 'https://nmpuefxqtkhvtltdvllz.supabase.co/storage/v1/object/public/items-images';

/** Время, на котором «заморожены» часы в браузере во время скриншотов. */
export const FROZEN_NOW = '2026-06-15T12:00:00.000Z';

/**
 * @param {string} picture имя файла из fixtures без расширения
 * @param {number} n порядковый номер, чтобы URL были уникальными
 */
const photo = (picture, n) => `${STORAGE}/item_visual_${picture}_${n}.png`;

/**
 * @param {number} daysAgo
 */
const createdAt = daysAgo => new Date(Date.parse(FROZEN_NOW) - daysAgo * 86400000).toISOString();

const base = {
    old_price: null,
    is_sale: false,
    is_top: false,
    top_until: null,
    status: 'available',
    views_count: 3,
    thumbhash: null,
    is_drop: false,
    tags: [],
    is_returnable: true,
    is_bargain: false,
    min_bargain_price: null,
};

export const VISUAL_ITEMS = [
    {
        ...base,
        id: 'visual-0001',
        name: 'Archive Zip Hoodie',
        brand: 'Stone Island',
        price: 3200,
        category: 'Кофты и Свитера',
        size: 'L',
        condition: '9/10',
        description: 'Плотный худи на молнии. Без дефектов.',
        created_at: createdAt(1),
        images: [photo('hoodie', 1), photo('pants', 1)],
        thumbnails: [photo('hoodie', 1), photo('pants', 1)],
        is_top: true,
        top_until: '2030-01-01T00:00:00.000Z',
    },
    {
        ...base,
        id: 'visual-0002',
        name: 'Vintage Carpenter Pants',
        brand: 'Carhartt',
        price: 1800,
        old_price: 2400,
        is_sale: true,
        category: 'Штаны и Джинсы',
        size: 'M',
        condition: '8/10',
        description: 'Рабочие штаны, потёртости по низу.',
        created_at: createdAt(2),
        images: [photo('pants', 2)],
        thumbnails: [photo('pants', 2)],
    },
    {
        ...base,
        id: 'visual-0003',
        name: 'Air Max 95 OG',
        brand: 'Nike',
        price: 4500,
        category: 'Обувь',
        size: '42',
        condition: '7/10',
        description: 'Кроссовки, родная коробка отсутствует.',
        created_at: createdAt(3),
        images: [photo('shoes', 3)],
        thumbnails: [photo('shoes', 3)],
        views_count: 40,
    },
    {
        ...base,
        id: 'visual-0004',
        name: 'Logo Cap',
        brand: 'Stussy',
        price: 900,
        category: 'Аксессуары',
        size: 'ONE SIZE',
        condition: '10/10',
        description: 'Кепка, новая.',
        created_at: createdAt(4),
        images: [photo('cap', 4)],
        thumbnails: [photo('cap', 4)],
        is_bargain: true,
        min_bargain_price: 700,
    },
    {
        ...base,
        id: 'visual-0005',
        name: 'Fleece Pullover',
        brand: 'Patagonia',
        price: 2100,
        category: 'Кофты и Свитера',
        size: 'XL',
        condition: '9/10',
        description: 'Флиска, тёплая.',
        created_at: createdAt(5),
        images: [photo('hoodie', 5)],
        thumbnails: [photo('hoodie', 5)],
        status: 'reserved',
    },
    {
        ...base,
        id: 'visual-0006',
        name: 'Baggy Denim',
        brand: 'Levis',
        price: 1500,
        category: 'Штаны и Джинсы',
        size: 'L',
        condition: '8/10',
        description: 'Широкие джинсы.',
        created_at: createdAt(6),
        images: [photo('pants', 6)],
        thumbnails: [photo('pants', 6)],
        status: 'sold',
    },
    {
        ...base,
        id: 'visual-0007',
        name: 'Gel-Kayano 14',
        brand: 'Asics',
        price: 3900,
        category: 'Обувь',
        size: '44',
        condition: '9/10',
        description: 'Кроссовки.',
        created_at: createdAt(7),
        images: [photo('shoes', 7)],
        thumbnails: [photo('shoes', 7)],
    },
    {
        ...base,
        id: 'visual-0008',
        name: 'Nylon Bucket Hat',
        brand: 'Prada',
        price: 5200,
        category: 'Аксессуары',
        size: 'M',
        condition: '9/10',
        description: 'Панама.',
        created_at: createdAt(8),
        images: [photo('cap', 8)],
        thumbnails: [photo('cap', 8)],
    },
];
