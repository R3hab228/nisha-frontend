// @ts-nocheck
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const src = fs.readFileSync(path.join(ROOT, 'js/profile/profile-auth.js'), 'utf8');
const loc = (l) => JSON.parse(fs.readFileSync(path.join(ROOT, `locales/${l}.json`), 'utf8')).translation;

describe('«Забули пароль?»: тосты переведены на все языки', () => {
    const keys = [...new Set([...src.slice(src.indexOf('export async function handleForgotPassword')).matchAll(/tProfile\('([\w.]+)'/g)].map((m) => m[1]))];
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
});
