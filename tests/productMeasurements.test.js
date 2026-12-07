// @ts-check
import { describe, it, expect, afterEach } from 'vitest';
import { parseItemMeasurements, renderMeasurementsTableHtml } from '../js/product/product-measurements.js';
import { extractItemMeasurements } from '../js/catalog/measurements.js';

describe('Product & Catalog Measurements — Chest/Waist/Hips Circumference & Cleanup', () => {
    /** @type {any} */
    const g = globalThis;
    const origI18next = g.i18next;

    afterEach(() => {
        g.i18next = origI18next;
    });

    it('extracts обхват грудей 90см alongside length & sleeve and cleans empty parentheses cleanly', () => {
        const desc = 'Майже непомітно (довжина 70см, рукав 60см, обхват грудей 90см)';
        const { measurements, cleanText } = parseItemMeasurements(desc);

        expect(measurements).toEqual([
            { key: 'length', qualifier: null, value: '70' },
            { key: 'sleeve', qualifier: null, value: '60' },
            { key: 'chest_circumference', qualifier: null, value: '90' }
        ]);
        expect(cleanText).toBe('Майже непомітно');
    });

    it('parses UA, RU, and EN full circumference variants for chest, waist, and hips', () => {
        const { measurements } = parseItemMeasurements(
            "Об'єм грудей: 96 см, обхват талии 74 см, обхват бёдер 102 см"
        );
        expect(measurements).toEqual([
            { key: 'chest_circumference', qualifier: null, value: '96' },
            { key: 'waist_circumference', qualifier: null, value: '74' },
            { key: 'hips_circumference', qualifier: null, value: '102' }
        ]);

        const enRes = parseItemMeasurements('Length 70 cm, chest circumference 92 cm');
        expect(enRes.measurements).toEqual([
            { key: 'length', qualifier: null, value: '70' },
            { key: 'chest_circumference', qualifier: null, value: '92' }
        ]);
    });

    it('keeps half-chest (полуобхват/напівобхват грудей) mapped to chest, distinct from full circumference', () => {
        const { measurements } = parseItemMeasurements('Довжина 70, напівобхват грудей 52, обхват грудей 104');
        expect(measurements).toEqual([
            { key: 'length', qualifier: null, value: '70' },
            { key: 'chest', qualifier: null, value: '52' },
            { key: 'chest_circumference', qualifier: null, value: '104' }
        ]);
    });

    it('renders data-i18n="product.meas_chest_circumference" in measurements table across UA/RU/EN', () => {
        const html = renderMeasurementsTableHtml(
            [{ key: 'chest_circumference', qualifier: null, value: '90' }],
            (s) => s
        );
        expect(html).toContain('data-i18n="product.meas_chest_circumference"');
        expect(html).toContain('Обхват груди');
        expect(html).toContain('90');
    });

    it('extracts and translates обхват грудей in desktop hover tooltip across UA, RU, and EN', () => {
        const item = { description: 'Заміри: довжина 70см, рукав 60см, обхват грудей 90см' };

        expect(extractItemMeasurements({ ...item }, 'ua')).toEqual([
            'Довжина 70 см',
            'Рукав 60 см',
            'Обхват грудей 90 см'
        ]);
        expect(extractItemMeasurements({ ...item }, 'ru')).toEqual([
            'Длина 70 см',
            'Рукав 60 см',
            'Обхват груди 90 см'
        ]);
        expect(extractItemMeasurements({ ...item }, 'en')).toEqual([
            'Length 70 cm',
            'Sleeve 60 cm',
            'Chest circumference 90 cm'
        ]);
    });

    it('parses zip length, sleeve from collar, «дожвина» typo and «груди повністю» as full chest circumference', () => {
        const desc = [
            'helly hansen zip hoodie ',
            'стан 8/10 є пару плям і маленька дирка на рукаві ',
            'розмір: М',
            'заміри:',
            'дожвина 59.5',
            'довжина замка 51',
            'довжина рукава від воротника 78',
            'полуобхват грудей 47 ',
            'груди повністю 94',
            'талія 42'
        ].join('\r\n');
        const { measurements, cleanText } = parseItemMeasurements(desc);

        expect(measurements).toEqual([
            { key: 'length', qualifier: null, value: '59.5' },
            { key: 'zip_length', qualifier: null, value: '51' },
            { key: 'sleeve', qualifier: 'from_neck', value: '78' },
            { key: 'chest', qualifier: null, value: '47' },
            { key: 'chest_circumference', qualifier: null, value: '94' },
            { key: 'waist', qualifier: null, value: '42' }
        ]);
        expect(cleanText).not.toMatch(/замка|воротника|повністю|59\.5/);

        const html = renderMeasurementsTableHtml(measurements, (s) => s);
        expect(html).toContain('data-i18n="product.meas_zip_length"');
        expect(html).toContain('Длина замка');
    });
});
