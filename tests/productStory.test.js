import { describe, it, expect } from 'vitest';
import { wrapText } from '../js/product/product-story.js';

// Моноширинная «линейка»: каждый символ — 10px
const ctx = { measureText: s => ({ width: s.length * 10 }) };

describe('product-story: перенос названия на картинке сторис', () => {
    it('переносит по словам', () => {
        expect(wrapText(ctx, 'Alpha Industries bomber', 160, 2)).toEqual(['Alpha Industries', 'bomber']);
    });

    it('обрезает лишние строки многоточием', () => {
        const lines = wrapText(ctx, 'one two three four five six', 80, 2);
        expect(lines).toHaveLength(2);
        expect(lines[1].endsWith('…')).toBe(true);
        expect(lines.every(l => l.length * 10 <= 80)).toBe(true);
    });

    it('укорачивает слишком длинное слово и переживает пустую строку', () => {
        expect(wrapText(ctx, 'Abercrombieandfitch', 80, 2)).toEqual(['Abercro…']);
        expect(wrapText(ctx, '', 80, 2)).toEqual([]);
    });
});
