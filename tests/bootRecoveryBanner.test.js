import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const src = readFileSync(resolve(root, 'public/early-init.js'), 'utf8').replace(/\r\n/g, '\n');
const banner = src.slice(src.indexOf('const showManualRecoveryBanner'), src.indexOf('const tryRecoverStaleChunk'));

describe('Окно «Сайт обновился» после деплоя', () => {
    it('тексты на трёх языках: что случилось и что кошик/избранное сохранятся', () => {
        expect(banner).toContain("title: '[ САЙТ ОНОВИВСЯ ]'");
        expect(banner).toContain("title: '[ САЙТ ОБНОВИЛСЯ ]'");
        expect(banner).toContain("title: '[ SITE UPDATED ]'");
        expect(banner).toMatch(/кошик і обране збережуться/);
        expect(banner).toMatch(/корзина и избранное сохранятся/);
        expect(banner).toMatch(/cart and favorites are saved/);
        expect(banner).toMatch(/busy: '\[ ЗАВАНТАЖЕННЯ\.\.\. \]'/);
    });

    it('вид окна сайта: полоса заголовка, Win95-кнопка без скруглений; своя палитра для зимы', () => {
        expect(banner).toMatch(/getAttribute\('data-theme'\) === 'winter'/);
        expect(banner).toContain("header: '#002244'");
        expect(banner).toContain("header: 'linear-gradient(90deg, #3a2347 0%, #2a1b33 60%, #1d1325 100%)'");
        expect(banner).toContain("btnBg: '#f5ecdc'");
        expect(banner).toContain("caption: 'WINTER_UPDATE.EXE'");
        expect(banner).toContain("caption: 'SYSTEM_UPDATE.EXE'");
        expect(banner).toMatch(/border-radius:0;/);
        expect(banner).toMatch(/min-height:46px/);
        expect(banner).not.toMatch(/\.focus\(/);
    });

    it('иконки существуют, без них окно тоже работает', () => {
        expect(existsSync(resolve(root, 'public/win95_hourglass.svg'))).toBe(true);
        expect(existsSync(resolve(root, 'public/themes/snowflake-loader-still.svg'))).toBe(true);
        expect(banner).toMatch(/icon\.onerror = function \(\) \{ icon\.style\.display = 'none'; \};/);
    });

    it('доступность и прежняя логика восстановления', () => {
        expect(banner).toContain("wrap.setAttribute('role', 'alertdialog')");
        expect(banner).toContain("wrap.setAttribute('aria-labelledby', 'nishaBootRecoveryTitle')");
        expect(banner).toContain("id = 'nishaBootRecoveryBanner'");
        expect(banner).toMatch(/Promise\.all\(\[clearHtmlCaches\(\), flushStaleServiceWorkers\(true\), refreshAssetHttpCache\(\)\]\)\.then\(navigateFreshUrl\)/);
        expect(banner).not.toMatch(/innerHTML/);
    });
});
