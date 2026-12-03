// @ts-nocheck
import { describe, it, expect } from 'vitest';
import { newYearState, splitCountdown, formatCountdown, NY_GREETING_DAYS } from '../js/ui/newyear-countdown.js';

describe('отсчёт до Нового года', () => {
    it('в декабре считает до 1 января следующего года', () => {
        const st = newYearState(new Date(2026, 11, 3, 12, 0, 0));
        expect(st.mode).toBe('countdown');
        expect(st.year).toBe(2027);
        expect(formatCountdown(st.ms)).toBe('28д 12:00:00');
    });

    it('в последний день — без дней, за секунду до полуночи — 00:00:01', () => {
        expect(formatCountdown(newYearState(new Date(2026, 11, 31, 18, 30, 0)).ms)).toBe('05:30:00');
        expect(formatCountdown(newYearState(new Date(2026, 11, 31, 23, 59, 59)).ms)).toBe('00:00:01');
    });

    it('первая неделя января — поздравление, потом блока нет', () => {
        expect(newYearState(new Date(2027, 0, 1, 0, 0, 1))).toEqual({ mode: 'greeting', year: 2027 });
        expect(newYearState(new Date(2027, 0, NY_GREETING_DAYS, 23, 0)).mode).toBe('greeting');
        expect(newYearState(new Date(2027, 0, NY_GREETING_DAYS + 1)).mode).toBe('off');
        expect(newYearState(new Date(2027, 5, 1)).mode).toBe('off');
        expect(newYearState(new Date(2026, 10, 30, 23, 59)).mode).toBe('off');
    });

    it('раскладывает время и понимает другие единицы дней', () => {
        expect(splitCountdown(90061000)).toEqual({ d: 1, h: 1, m: 1, s: 1 });
        expect(formatCountdown(90061000, 'd')).toBe('1d 01:01:01');
        expect(formatCountdown(-5)).toBe('00:00:00');
    });
});

import { fitFontPx, NY_FONT_MIN_PX, NY_FONT_MAX_PX } from '../js/ui/newyear-countdown.js';

describe('подгонка отсчёта под ширину «[ NISHA ]»', () => {
    it('уменьшает или увеличивает шрифт пропорционально, не шире названия', () => {
        expect(fitFontPx(235, 290, 13)).toBe(10.5);
        expect(fitFontPx(260, 200, 13)).toBe(16.75);
        expect((fitFontPx(235, 290, 13) / 13) * 290).toBeLessThanOrEqual(235);
    });
    it('держится в разумных пределах и не ломается на нулях', () => {
        expect(fitFontPx(10, 500, 13)).toBe(NY_FONT_MIN_PX);
        expect(fitFontPx(900, 100, 13)).toBe(NY_FONT_MAX_PX);
        expect(fitFontPx(0, 100, 13)).toBe(13);
    });
});

import { tokenizeCountdown } from '../js/ui/newyear-countdown.js';

describe('табло отсчёта', () => {
    it('делит строку на числа, единицу дней и двоеточия', () => {
        expect(tokenizeCountdown('28д 12:05:09').map((t) => `${t.kind}:${t.text}`)).toEqual([
            'num:28', 'unit:д', 'space: ', 'num:12', 'colon::', 'num:05', 'colon::', 'num:09'
        ]);
        expect(tokenizeCountdown('00:00:01').filter((t) => t.kind === 'num')).toHaveLength(3);
        expect(tokenizeCountdown('')).toEqual([]);
    });
});

describe('переводы отсчёта', () => {
    it('ключи newyear лежат внутри translation во всех языках (иначе i18next их не видит)', async () => {
        const fs = await import('node:fs');
        for (const lang of ['ua', 'ru', 'en']) {
            for (const file of [`locales/${lang}.json`, `public/locales/${lang}.json`]) {
                const data = JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));
                expect(data.newyear, file).toBeUndefined();
                expect(data.translation.newyear.until, file).toContain('{{year}}');
                expect(data.translation.newyear.happy, file).toContain('{{year}}');
                expect(data.translation.newyear.days_short, file).toBeTruthy();
            }
        }
    });
});
