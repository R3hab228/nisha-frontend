// @ts-nocheck
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const html = read('index.html');
const footer = html.slice(html.indexOf('<footer>'), html.indexOf('</footer>'));
const locales = Object.fromEntries(['ua', 'ru', 'en'].map((l) => [l, JSON.parse(read(`locales/${l}.json`)).translation.footer]));

describe('Подвал: счётчик «за сегодня», гарантии, Telegram, читаемость', () => {
    it('счётчик подписан «за сегодня» на всех языках', () => {
        expect(footer).toMatch(/<span class=hit-counter-label data-i18n=footer\.visitors>ЗА СЬОГОДНІ:<\/span>/);
        expect(locales.ua.visitors).toBe('ЗА СЬОГОДНІ:');
        expect(locales.ru.visitors).toBe('ЗА СЕГОДНЯ:');
        expect(locales.en.visitors).toBe('TODAY:');
    });

    it('из кэша показываем число только за сегодняшнюю дату', () => {
        const src = read('js/ui/system-features.js');
        expect(src).toMatch(/cachedDate === todayDate \? storeApi\.get\('nisha_last_hit_count', '0'\)/);
        expect(src).toMatch(/storeApi\.set\('nisha_last_hit_count', data\.count\);\s*storeApi\.set\('nisha_last_hit_date', todayDate\);/);
        expect(read('js/core/store.js')).toMatch(/lastHitDate: \{ storageKey: 'nisha_last_hit_date'/);
    });

    it('строка гарантий заменила длинный текст про возврат', () => {
        expect(footer).not.toMatch(/footer\.refund_policy/);
        const items = [...footer.matchAll(/<li data-i18n=(footer\.trust_\w+)>/g)].map((m) => m[1]);
        expect(items).toEqual(['footer.trust_return', 'footer.trust_delivery', 'footer.trust_cod']);
        for (const lang of ['ua', 'ru', 'en']) {
            const f = locales[lang];
            expect(f.refund_policy, lang).toBeUndefined();
            expect(f.trust_return, lang).toMatch(/14/);
            expect(f.trust_delivery, lang).toMatch(/Пошт|Почт|Poshta/);
            expect(f.trust_cod, lang).toBeTruthy();
            expect(f.telegram_title, lang).toMatch(/Telegram/);
        }
        // Варианты оплаты в оформлении действительно есть: наложка
        expect(html).toMatch(/data-i18n="checkout\.payment_cod"/);
    });

    it('Telegram — тот же контакт, что в разметке Organization, открывается безопасно в новой вкладке', () => {
        const tg = footer.match(/<a href="https:\/\/t\.me\/NISHA_ADMIN01"[^>]*>\[ TELEGRAM \]<\/a>/);
        expect(tg).not.toBeNull();
        expect(tg[0]).toContain('target=_blank');
        expect(tg[0]).toContain('rel="noopener noreferrer"');
        expect(tg[0]).toContain('data-i18n-title=footer.telegram_title');
        expect(html).toMatch(/"contactPoint"[\s\S]{0,200}"url": "https:\/\/t\.me\/NISHA_ADMIN01"/);
        expect(footer).toMatch(/class=footer-contacts-mail data-action="open-support-modal">nisha\.store\.ua@gmail\.com<\/a>/);
    });

    it('без инлайн-стилей в блоке поддержки; копирайт читаемый (#777 вместо #444)', () => {
        const contacts = footer.slice(footer.indexOf('<div class=footer-contacts>'), footer.indexOf('<p class=footer-copyright'));
        expect(contacts).not.toMatch(/style=/);
        expect(footer).not.toMatch(/color:#444|color:#555/);
        const css = read('css/01-base-and-catalog.css');
        expect(css).toMatch(/\.footer-copyright \{ margin-top: 15px; color: #777; \}/);
        expect(css).toMatch(/\.footer-trust li::before \{ content: "✓";/);
    });

    it('ПК: ссылки в строку через «·»; телефон: столбиком и с крупными зонами нажатия', () => {
        const css = read('css/01-base-and-catalog.css');
        expect(css).toMatch(/\.legal-links-col \{ display: flex; flex-flow: row wrap;/);
        expect(css).toMatch(/\.legal-links-col a \+ a::before \{ content: "·";[^}]*pointer-events: none;/);
        const mobileCss = read('css/06-mobile.css');
        const start = mobileCss.indexOf('@media (max-width: 900px)');
        const block = mobileCss.slice(start);
        expect(block).toMatch(/\.legal-links-col \{ flex-direction: column;/);
        expect(block).toMatch(/\.legal-links-col a \{ padding: 7px 14px; font-size: 13px; \}/);
        expect(block).toMatch(/\.legal-links-col a \+ a::before \{ content: none; \}/);
        expect(block).toMatch(/\.footer-trust \{ flex-direction: column;/);
        expect(block).toMatch(/\.legal-info \.footer-contacts-links a \{ padding: 8px 10px; font-size: 12px; \}/);
    });
});
