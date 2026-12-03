// @ts-check
// Подсказка «ЗАМЕРЫ» в каталоге: реальные описания, на которых раньше ломался перевод.
import { describe, it, expect } from 'vitest';
import { extractItemMeasurements } from '../js/catalog/measurements.js';
import { parseItemMeasurements } from '../js/product/product-measurements.js';

/** @param {string} description @param {'ru'|'ua'|'en'} lang */
const run = (description, lang) => extractItemMeasurements({ description }, lang);

describe('Замеры в подсказке каталога', () => {
    it('ляха, колено, полупояс и «19,5» переводятся на все языки', () => {
        const d = 'Замеры:\r\nДлина 110 см\r\nПолупояс 43 см\r\nЛяха 28 см\r\nКолено 19,5 см\r\nВыход 26 см\r\nСостояние:идеал';
        expect(run(d, 'en')).toEqual(['Length 110 cm', 'Half waist 43 cm', 'Thigh 28 cm', 'Knee 19.5 cm', 'Leg opening 26 cm']);
        expect(run(d, 'ua')).toEqual(['Довжина 110 см', 'Півпояс 43 см', 'Стегно 28 см', 'Коліно 19,5 см', 'Вихід штанини 26 см']);
        expect(run(d, 'ru')).toEqual(['Длина 110 см', 'Полупояс 43 см', 'Ляжка 28 см', 'Колено 19,5 см', 'Выход штанины 26 см']);
    });

    it('слитные замеры в одну строку не теряются', () => {
        expect(run('Длина 114 см Полупояс 42 см Ляха 29 см Колено 21 см Выход 26 см', 'en'))
            .toEqual(['Length 114 cm', 'Half waist 42 cm', 'Thigh 29 cm', 'Knee 21 cm', 'Leg opening 26 cm']);
    });

    it('невидимые символы и число вплотную к названию («Талия38»)', () => {
        const wj = String.fromCharCode(0x2060); // word joiner из Telegram
        const d = `Хороший сост\n\n${wj}Талия38\n${wj}Бедра48\n${wj}Длина 98\n${wj}Выход 23`;
        expect(d).toContain(wj);
        expect(run(d, 'en')).toEqual(['Waist 38 cm', 'Hips 48 cm', 'Length 98 cm', 'Leg opening 23 cm']);
    });

    it('фраза перед скобкой с замерами не попадает в список', () => {
        const d = 'Зелена тканина трохи вицвівша, але в житті це майже непомітно (довжина-70 см, довжина рукава 60см, обхват грудей 90см)';
        expect(run(d, 'en')).toEqual(['Length 70 cm', 'Sleeve from shoulder 60 cm', 'Chest circumference 90 cm']);
    });

    it('конец предложения, диапазоны, запястье; размер обуви — не замер', () => {
        expect(run('полуобхват 44см, длинна 107см, выход 24см.Присутсвуют следы носки.', 'en'))
            .toEqual(['Half circumference 44 cm', 'Length 107 cm', 'Leg opening 24 cm']);
        expect(run('длинна 55-56 рукав 64-65', 'en')).toEqual(['Length 55–56 cm', 'Sleeve 64–65 cm']);
        expect(run('Длина — 24.5 см, ширина — 6 см, обхват запястья — 18 см.', 'en'))
            .toEqual(['Length 24.5 cm', 'Width 6 cm', 'Wrist 18 cm']);
        expect(run('стан: 9/10\r\nсайз: 39 стелька 25см', 'en')).toEqual(['Insole 25 cm']);
        expect(run('Сост 9/10\r\nРозмер 38', 'en')).toEqual([]);
    });
});

describe('Замеры в окне товара', () => {
    /** @param {string} d */
    const parse = (d) => parseItemMeasurements(d);

    it('диапазоны целиком, без остатков в тексте описания', () => {
        const { measurements, cleanText } = parse('длинна 55-56 рукав 64-65,ширина полуобхват 41-42,плечи полуобхват 37-38');
        expect(measurements.map((m) => `${m.key} ${m.value}`)).toEqual(['length 55–56', 'sleeve 64–65', 'width 41–42', 'shoulders 37–38']);
        expect(cleanText).toBe('');
    });

    it('«длинна по спине», «подмышки», опечатка «рыкав», пояснение в скобках', () => {
        expect(parse('Женская милитари куртка\n\nДлина 71\nПлечи 36\nПодмышки 44\nРыкав от плеча 64').measurements.map((m) => `${m.key} ${m.value}`))
            .toEqual(['length 71', 'shoulders 36', 'chest 44', 'sleeve 64']);
        expect(parse('ширина 51\nплечи 45\nдлинна по спине: 58\nрукав 60').measurements.map((m) => m.key))
            .toEqual(['width', 'shoulders', 'length', 'sleeve']);
        expect(parse('длина 117\nполуобхват талии (по поясу): 48\nвыход 31').measurements.map((m) => `${m.key} ${m.value}`))
            .toEqual(['length 117', 'waist 48', 'leg_opening 31']);
    });
});
