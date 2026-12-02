// @ts-nocheck
import { describe, it, expect } from 'vitest';
import { toCDN } from '../js/core/helpers-security-media.js';

describe('Старый адрес CDN (workers.dev) в отзывах переводится на cdn.nisha-store.shop', () => {
    const legacy = 'https://nisha-cdn.mtyagniryadno.workers.dev/storage/v1/object/public/items-images/thumb_item_1787320702885_969.webp';
    it('без параметров', () => {
        expect(toCDN(legacy)).toBe('https://cdn.nisha-store.shop/storage/v1/object/public/items-images/thumb_item_1787320702885_969.webp');
    });
    it('с параметрами оптимизации — тоже через основной CDN', () => {
        expect(toCDN(legacy, { width: 300 })).toMatch(/^https:\/\/cdn\.nisha-store\.shop\/storage\/v1\/object\/public\/items-images\//);
    });
    it('другие пути и чужие хосты не трогаем', () => {
        expect(toCDN('https://nisha-cdn.mtyagniryadno.workers.dev/other/x.webp')).toBe('https://nisha-cdn.mtyagniryadno.workers.dev/other/x.webp');
        expect(toCDN('https://evil.workers.dev/storage/v1/object/public/a.webp')).toBe('https://evil.workers.dev/storage/v1/object/public/a.webp');
    });
});
