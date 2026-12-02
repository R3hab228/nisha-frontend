// @ts-nocheck
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { normalizeUaPhoneChunk, uaPhoneMaskOptions } from '../js/core/helpers-core-utils.js';

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

describe('Маска украинского телефона: начало номера в любом привычном виде', () => {
    it('пустое поле: 0XX…, XX…, 80XX…, 380XX…, +38 (0XX) — всё приводится к 380XXXXXXXXX', () => {
        expect(normalizeUaPhoneChunk('0991234567', '')).toBe('380991234567');
        expect(normalizeUaPhoneChunk('991234567', '')).toBe('380991234567');
        expect(normalizeUaPhoneChunk('80991234567', '')).toBe('380991234567');
        expect(normalizeUaPhoneChunk('380991234567', '')).toBe('380991234567');
        expect(normalizeUaPhoneChunk('+38 (099) 123-45-67', '')).toBe('380991234567');
        expect(normalizeUaPhoneChunk('9', '')).toBe('3809');
        expect(normalizeUaPhoneChunk('0', '')).toBe('380');
    });

    it('набор по одной цифре: «3» и «38» ждут продолжения префикса', () => {
        expect(normalizeUaPhoneChunk('3', '')).toBe('3');
        expect(normalizeUaPhoneChunk('38', '')).toBe('38');
        expect(normalizeUaPhoneChunk('8', '3')).toBe('8');
        expect(normalizeUaPhoneChunk('9', '3')).toBe('8039'); // код оператора 39
        expect(normalizeUaPhoneChunk('0', '38')).toBe('0');
        expect(normalizeUaPhoneChunk('9', '38')).toBe('09'); // +38 и номер без нуля
    });

    it('сразу после +380: лишний «0» отбрасывается, вставка полного номера не дублирует префикс', () => {
        expect(normalizeUaPhoneChunk('0', '380')).toBe('');
        expect(normalizeUaPhoneChunk('9', '380')).toBe('9');
        expect(normalizeUaPhoneChunk('0991234567', '380')).toBe('991234567');
        expect(normalizeUaPhoneChunk('380991234567', '380')).toBe('991234567');
    });

    it('обычное редактирование уже набранного номера не трогаем', () => {
        expect(normalizeUaPhoneChunk('5', '38099123')).toBe('5');
        expect(normalizeUaPhoneChunk('0', '3809912345')).toBe('0');
        expect(normalizeUaPhoneChunk('', '')).toBe('');
        expect(normalizeUaPhoneChunk('+', '')).toBe('+');
    });

    it('одна маска для чекаута, поиска заказов и профиля', () => {
        const opts = uaPhoneMaskOptions();
        expect(opts.mask).toBe('+{380} (00) 000-00-00');
        expect(opts.prepare('0991234567', { unmaskedValue: '' })).toBe('380991234567');
        const runtime = read('js/core/app-runtime.js');
        expect(runtime.match(/IMaskLib\((phoneInput|searchPhoneInput), uaPhoneMaskOptions\(\)\)/g).length).toBe(2);
        expect(read('js/profile/profile-contacts.js')).toMatch(/MaskLib\(input, uaPhoneMaskOptions\(\)\)/);
        expect(runtime).not.toMatch(/mask: '\+\{380\} \(00\) 000-00-00'/);
    });
});
