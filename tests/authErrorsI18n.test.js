// @ts-nocheck
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { describeAuthError } from '../js/profile/profile-auth.js';

const src = fs.readFileSync(path.join(__dirname, '../js/profile/profile-auth.js'), 'utf8');

describe('Ошибки входа/регистрации/Google — понятным текстом, а не сырым английским', () => {
    const d = (e) => describeAuthError(e, 'profile.err_prefix', 'Ошибка: ');
    it('частые ошибки Supabase переводятся', () => {
        expect(d({ code: 'same_password', message: 'New password should be different from the old password.' })).toMatch(/отличаться от старого/);
        expect(d({ code: 'weak_password', message: 'Password is known to be weak' })).toMatch(/слишком простой/);
        expect(d({ message: 'Password should be at least 6 characters.' })).toMatch(/минимум 6/);
        expect(d({ status: 429, code: 'over_request_rate_limit', message: 'Request rate limit reached' })).toMatch(/Слишком много попыток/);
        expect(d({ message: 'For security purposes, you can only request this after 42 seconds.' })).toMatch(/Слишком много попыток/);
        expect(d({ code: 'email_address_invalid', message: 'Email address "x@y" is invalid' })).toMatch(/Некорректный формат Email/);
        expect(d({ name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' })).toMatch(/Нет связи с сервером/);
        expect(d(new TypeError('Load failed'))).toMatch(/Нет связи с сервером/);
    });
    it('неизвестная ошибка — с префиксом и текстом сервера', () => {
        expect(d({ message: 'Something odd' })).toBe('Ошибка: Something odd');
    });
    it('вход, регистрация и Google используют общий перевод, «Network error» больше не показываем', () => {
        expect(src).toContain("let msg = describeAuthError(result.error, 'profile.err_prefix'");
        expect(src).toContain("const errLower = String(result.error.message || '').toLowerCase();");
        expect(src).not.toMatch(/\|\| 'Network error'/);
        for (const l of ['ua', 'ru', 'en']) {
            const m = JSON.parse(fs.readFileSync(path.join(__dirname, `../locales/${l}.json`), 'utf8')).translation.messages;
            expect(typeof m.auth_network_error, l).toBe('string');
        }
    });
});
