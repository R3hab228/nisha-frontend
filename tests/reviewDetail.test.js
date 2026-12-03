import { describe, expect, it } from 'vitest';
import { buildReviewDetailHtml } from '../js/reviews/review-detail.js';

const view = {
    authorHtml: 'Chuv A.',
    dateText: '21.07.2026',
    textHtml: 'Отличная футболка, быстрая доставка',
    imgSrc: 'https://cdn.example.com/a.jpg',
    itemIdAttr: 'item-1',
    zoomTitle: 'Zoom',
    openItemLabel: 'Відкрити товар',
    closeLabel: 'Закрити'
};

describe('review detail window markup', () => {
    it('содержит крестик, имя, дату, полный текст, фото и кнопку товара', () => {
        const html = buildReviewDetailHtml(view);
        expect(html).toContain('class="close-btn review-detail-close"');
        expect(html).toContain('aria-label="Закрити"');
        expect(html).toContain('>X</button>');
        expect(html).toContain('role="dialog"');
        expect(html).toContain('Chuv A.');
        expect(html).toContain('21.07.2026');
        expect(html).toContain('Отличная футболка, быстрая доставка');
        expect(html).toContain('data-action="open-review-image"');
        expect(html).toContain('data-action="open-product" data-id="item-1"');
    });

    it('без фото и товара — без миниатюры и кнопки товара', () => {
        const html = buildReviewDetailHtml({ ...view, imgSrc: '', itemIdAttr: '' });
        expect(html).not.toContain('<img');
        expect(html).not.toContain('open-product');
    });
});
