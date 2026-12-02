// @ts-nocheck
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const html = read('index.html');
const footer = html.slice(html.indexOf('<footer>'), html.indexOf('</footer>'));
const locales = Object.fromEntries(['ua', 'ru', 'en'].map((l) => [l, JSON.parse(read(`locales/${l}.json`)).translation.footer]));

describe('Подвал: счётчик «за сегодня», Telegram, читаемость', () => {
    it('счётчик подписан «за сегодня» на всех языках', () => {
        expect(footer).toMatch(/<span class=hit-counter-label data-i18n=footer\.visitors>ЗА СЬОГОДНІ:<\/span>/);
        expect(locales.ua.visitors).toBe('ЗА СЬОГОДНІ:');
        expect(locales.ru.visitors).toBe('ЗА СЕГОДНЯ:');
        expect(locales.en.visitors).toBe('TODAY:');
    });

    it('счётчик как механический: 5 ячеек, ведущие нули приглушены, без innerHTML', () => {
        expect(footer).toContain('<span id=hitCounterValue class=hit-digits>' + '<span class=hit-digit>-</span>'.repeat(5) + '</span>');
        const css = read('css/01-base-and-catalog.css');
        expect(css).toMatch(/\.hit-counter-label \{ color: #8a8a8a;/);
        expect(css).toMatch(/\.hit-digit \{[^}]*width: 20px; height: 26px;/);
        expect(css).toMatch(/\.hit-digit\.is-lead \{/);
        expect(css).not.toMatch(/\.hit-counter span \{/);
        const src = read('js/ui/system-features.js');
        expect(src).toMatch(/function renderHitDigits\(el, count\)/);
        expect(src).toMatch(/el\.replaceChildren\(frag\)/);
        expect(src).toMatch(/renderHitDigits\(counterEl, data\.count\)/);
    });

    it('из кэша показываем число только за сегодняшнюю дату', () => {
        const src = read('js/ui/system-features.js');
        expect(src).toMatch(/cachedDate === todayDate \? storeApi\.get\('nisha_last_hit_count', '0'\)/);
        expect(src).toMatch(/storeApi\.set\('nisha_last_hit_count', data\.count\);\s*storeApi\.set\('nisha_last_hit_date', todayDate\);/);
        expect(read('js/core/store.js')).toMatch(/lastHitDate: \{ storageKey: 'nisha_last_hit_date'/);
    });

    it('в подвале нет строки гарантий и длинного текста про возврат', () => {
        expect(footer).not.toMatch(/footer\.refund_policy|footer-trust|footer\.trust_/);
        for (const lang of ['ua', 'ru', 'en']) {
            const f = locales[lang];
            expect(f.refund_policy, lang).toBeUndefined();
            expect(Object.keys(f).filter((k) => k.startsWith('trust_')), lang).toEqual([]);
            expect(f.telegram_title, lang).toMatch(/Telegram/);
        }
        expect(read('css/01-base-and-catalog.css')).not.toMatch(/footer-trust/);
        expect(read('css/06-mobile.css')).not.toMatch(/footer-trust/);
    });

    it('Telegram — тот же контакт, что в разметке Organization, открывается безопасно в новой вкладке', () => {
        const tg = footer.match(/<a href="https:\/\/t\.me\/NISHA_ADMIN01"[^>]*>\[ TELEGRAM \]<\/a>/);
        expect(tg).not.toBeNull();
        expect(tg[0]).toContain('target=_blank');
        expect(tg[0]).toContain('rel="noopener noreferrer"');
        expect(tg[0]).toContain('data-i18n-title=footer.telegram_title');
        expect(html).toMatch(/"contactPoint"[\s\S]{0,200}"url": "https:\/\/t\.me\/NISHA_ADMIN01"/);
        // Почта открывает почтовый клиент (mailto), окно поддержки — по кнопке SUPPORT
        expect(footer).toMatch(/<a href="mailto:nisha\.store\.ua@gmail\.com" class=footer-contacts-mail>nisha\.store\.ua@gmail\.com<\/a>/);
        // SUPPORT и TELEGRAM — соседние кнопки в одном ряду; SUPPORT открывает окно поддержки
        expect(footer).toMatch(/<div class=footer-contacts-btns>\n<a href="#" class=footer-contacts-tag data-action="open-support-modal">\[ SUPPORT \]<\/a>\n<a href="https:\/\/t\.me\/NISHA_ADMIN01" class=footer-contacts-tg/);
    });

    it('без инлайн-стилей в блоке поддержки; копирайт читаемый (#777 вместо #444)', () => {
        const contacts = footer.slice(footer.indexOf('<div class=footer-contacts>'), footer.indexOf('<p class=footer-copyright'));
        expect(contacts).not.toMatch(/style=/);
        expect(footer).not.toMatch(/color:#444|color:#555/);
        const css = read('css/01-base-and-catalog.css');
        expect(css).toMatch(/\.footer-copyright \{ margin-top: 15px; color: #777; \}/);
    });

    it('ПК: ссылки в строку через «·»; телефон: плитки 2×2, SUPPORT и TELEGRAM — одинаковые кнопки в ряд', () => {
        const css = read('css/01-base-and-catalog.css');
        expect(css).toMatch(/\.legal-links-col \{ display: flex; flex-flow: row wrap;/);
        expect(css).toMatch(/\.legal-links-col a \+ a::before \{ content: "·";[^}]*pointer-events: none;/);
        const mobileCss = read('css/06-mobile.css');
        const start = mobileCss.indexOf('@media (max-width: 900px)');
        const block = mobileCss.slice(start);
        expect(block).toMatch(/\.legal-links-col \{ display: grid; grid-template-columns: 1fr 1fr;/);
        expect(block).toMatch(/\.legal-links-col a \{ display: flex;[^}]*min-height: 42px;/);
        expect(block).toMatch(/\.legal-links-col a \+ a::before \{ content: none; \}/);
        expect(block).toMatch(/\.footer-contacts-btns \{ gap: 18px; \}/);
        expect(css).toMatch(/\.footer-contacts-btns \{ display: flex; justify-content: center; align-items: center; gap: 26px; \}/);
        expect(css).not.toMatch(/footer-contacts-btns \{ display: contents/);
        expect(block).toMatch(/\.legal-info \.footer-contacts-btns a \{ display: flex;[^}]*min-height: 44px;[^}]*font-size: 13px;/);
    });
});
