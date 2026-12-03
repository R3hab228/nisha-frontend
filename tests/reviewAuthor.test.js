import { describe, expect, it } from 'vitest';
import { formatReviewAuthor } from '../js/reviews/review-author.js';

describe('formatReviewAuthor', () => {
    it('ник показывается с «@»', () => {
        expect(formatReviewAuthor('lostinflow')).toBe('@lostinflow');
        expect(formatReviewAuthor('podmost_23')).toBe('@podmost_23');
        expect(formatReviewAuthor('@max')).toBe('@max');
        expect(formatReviewAuthor('@@max')).toBe('@max');
        expect(formatReviewAuthor('Max')).toBe('@Max');
    });

    it('имя и фамилия — без «@», фамилия сокращается до инициала', () => {
        expect(formatReviewAuthor('Данило Воропаєв')).toBe('Данило В.');
        expect(formatReviewAuthor('@Данило Воропаєв')).toBe('Данило В.');
        expect(formatReviewAuthor('  Иван   Петров  ')).toBe('Иван П.');
        expect(formatReviewAuthor('John Smith')).toBe('John S.');
        expect(formatReviewAuthor('Анна Марія Коваль')).toBe('Анна К.');
        expect(formatReviewAuthor("Олег о'Нил")).toBe('Олег О.');
        expect(formatReviewAuthor('Олена Сидоренко-Ковальчук')).toBe('Олена С.');
    });

    it('одно имя кириллицей — без «@»', () => {
        expect(formatReviewAuthor('Данило')).toBe('Данило');
    });

    it('пустое имя — пустая строка (подставится «Покупатель»)', () => {
        expect(formatReviewAuthor('')).toBe('');
        expect(formatReviewAuthor('   ')).toBe('');
        expect(formatReviewAuthor('@')).toBe('');
        expect(formatReviewAuthor('User')).toBe('');
        expect(formatReviewAuthor('@user')).toBe('');
        expect(formatReviewAuthor(null)).toBe('');
        expect(formatReviewAuthor(undefined)).toBe('');
    });

    it('ник с пробелами или цифрами не принимается за имя', () => {
        expect(formatReviewAuthor('max 23')).toBe('@max23');
    });

    it('невидимые символы убираются', () => {
        expect(formatReviewAuthor('lost' + String.fromCharCode(0x200b) + 'inflow')).toBe('@lostinflow');
    });
});
