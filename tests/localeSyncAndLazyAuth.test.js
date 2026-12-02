import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { syncLocales } from '../scripts/sync-locales.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

describe('Automated Locale Sync & Lazy Checkout Auth OTP Split', () => {
    it('syncLocales generates identical public/locales/*.json and bundle files from canonical locales/*.json', () => {
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nisha-locales-'));
        try {
            const localesDir = path.join(tmpDir, 'locales');
            fs.mkdirSync(localesDir, { recursive: true });
            fs.writeFileSync(path.join(localesDir, 'ua.json'), JSON.stringify({ translation: { hi: 'Привіт' } }, null, 2));
            fs.writeFileSync(path.join(localesDir, 'ru.json'), JSON.stringify({ translation: { hi: 'Привет' } }, null, 2));
            fs.writeFileSync(path.join(localesDir, 'en.json'), JSON.stringify({ translation: { hi: 'Hello' } }, null, 2));

            const firstRun = syncLocales(tmpDir);
            expect(firstRun.updatedFiles).toHaveLength(5);

            const secondRun = syncLocales(tmpDir);
            expect(secondRun.updatedFiles).toHaveLength(0);

            const rootBundle = JSON.parse(fs.readFileSync(path.join(tmpDir, 'locales.json'), 'utf8'));
            const publicBundle = JSON.parse(fs.readFileSync(path.join(tmpDir, 'public', 'locales.json'), 'utf8'));
            expect(publicBundle).toEqual(rootBundle);
            expect(rootBundle.ua.translation.hi).toBe('Привіт');
            expect(rootBundle.ru.translation.hi).toBe('Привет');
            expect(rootBundle.en.translation.hi).toBe('Hello');
        } finally {
            fs.rmSync(tmpDir, { recursive: true, force: true });
        }
    });

    it('syncLocales rejects locale sets with missing keys', () => {
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nisha-locales-bad-'));
        try {
            const localesDir = path.join(tmpDir, 'locales');
            fs.mkdirSync(localesDir, { recursive: true });
            fs.writeFileSync(path.join(localesDir, 'ua.json'), JSON.stringify({ translation: { a: '1', b: '2' } }));
            fs.writeFileSync(path.join(localesDir, 'ru.json'), JSON.stringify({ translation: { a: '1' } }));
            fs.writeFileSync(path.join(localesDir, 'en.json'), JSON.stringify({ translation: { a: '1', b: '2' } }));

            expect(() => syncLocales(tmpDir)).toThrow(/Key mismatch in locales\/ru\.json/);
        } finally {
            fs.rmSync(tmpDir, { recursive: true, force: true });
        }
    });

    it('lazy-loads checkout OTP flow out of eager js/auth/auth.js into app-checkout chunk', () => {
        const authSrc = fs.readFileSync(path.join(ROOT, 'js', 'auth', 'auth.js'), 'utf8');
        const otpFlowSrc = fs.readFileSync(path.join(ROOT, 'js', 'auth', 'auth-otp-flow.js'), 'utf8');
        const viteConfigSrc = fs.readFileSync(path.join(ROOT, 'vite.config.mjs'), 'utf8');

        expect(authSrc).toContain("import('./auth-otp-flow.js')");
        expect(authSrc).not.toContain('generate_secure_otp');
        // OTP-запись создаёт сервер; браузер больше не вызывает функции базы напрямую
        expect(otpFlowSrc).not.toContain("rpc('generate_secure_otp'");
        expect(otpFlowSrc).toContain('/api/auth/telegram-link-token');
        expect(otpFlowSrc).not.toContain('start=otp_');
        expect(otpFlowSrc).toContain('export async function runGenerateAndSendOTP');
        expect(viteConfigSrc).toContain('auth-otp-flow');
        expect(viteConfigSrc).toContain('syncLocalesPlugin');
    });
});
