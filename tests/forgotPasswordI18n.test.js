// @ts-nocheck
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const src = fs.readFileSync(path.join(ROOT, 'js/profile/profile-auth.js'), 'utf8');
const loc = (l) => JSON.parse(fs.readFileSync(path.join(ROOT, `locales/${l}.json`), 'utf8')).translation;

describe('«Забули пароль?»: тосты переведены на все языки', () => {
    const keys = [...new Set([...src.slice(src.indexOf('export function describeAuthError')).matchAll(/tProfile\('([\w.]+)'/g)].map((m) => m[1]))];
    it('каждый ключ обработчика есть в ua/ru/en и тексты разные', () => {
        expect(keys).toContain('messages.forgot_sent');
        for (const key of keys) {
            const vals = ['ua', 'ru', 'en'].map((l) => key.split('.').reduce((o, k) => o?.[k], loc(l)));
            vals.forEach((v, i) => expect(typeof v, `${key} [${i}]`).toBe('string'));
            expect(new Set(vals).size, key).toBe(3);
        }
    });
    it('шаблон письма содержит {{email}} на всех языках', () => {
        for (const l of ['ua', 'ru', 'en']) expect(loc(l).messages.forgot_sent).toContain('{{email}}');
    });
    it('ошибки Supabase переводятся, неизвестные — с переведённым префиксом', () => {
        const fn = src.slice(src.indexOf('export function describeAuthError'), src.indexOf('export async function handleForgotPassword'));
        expect(fn).toMatch(/same_password[\s\S]*messages\.password_same_as_old/);
        expect(fn).toMatch(/weak_password[\s\S]*messages\.password_too_weak/);
        expect(fn).toMatch(/rate_limit[\s\S]*messages\.auth_rate_limited/);
        expect(src).toContain("describeAuthError(error, 'messages.forgot_error'");
        expect(src).toContain("describeAuthError(error, 'messages.password_update_error'");
    });
    it('в окне нового пароля нет красной строки ошибки — только тост, и тост поверх окна', () => {
        expect(src).not.toMatch(/recoveryPassError|showInlineError/);
        const css = fs.readFileSync(path.join(ROOT, 'css/04-toasts.css'), 'utf8');
        const z = Number(css.match(/\.toast-container \{[^}]*z-index: (\d+)/)[1]);
        expect(z).toBeGreaterThan(100000);
    });
});
