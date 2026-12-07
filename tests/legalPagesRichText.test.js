// @ts-nocheck
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(__dirname, '..');
const SCRIPT = fs.readFileSync(path.join(ROOT, 'public/legal-i18n.js'), 'utf8');
const readLocale = lang => JSON.parse(fs.readFileSync(path.join(ROOT, `public/locales/${lang}.json`), 'utf8'));

/**
 * Запускает public/legal-i18n.js в песочнице с минимальным DOM и возвращает HTML, который скрипт
 * записал в #docBody. Скрипт сам делает fetch('/locales/<lang>.json') — подменяем его ответом.
 */
async function renderLegalPage(docKey, lang, locale = readLocale(lang)) {
    const docBody = { innerHTML: '' };
    const sandbox = {
        document: {
            currentScript: { dataset: { docKey } },
            body: { dataset: {} },
            documentElement: {},
            querySelectorAll: () => [],
            getElementById: id => (id === 'docBody' ? docBody : null),
        },
        localStorage: { getItem: () => lang, setItem: () => {} },
        fetch: () => Promise.resolve({ json: () => Promise.resolve(locale) }),
    };
    vm.runInNewContext(SCRIPT, sandbox);
    await new Promise(resolve => setTimeout(resolve, 0));
    return docBody.innerHTML;
}

describe('Страницы «Доставка и оплата» / возврат / приватность: жирный текст из локалей', () => {
    for (const lang of ['ua', 'ru', 'en']) {
        for (const docKey of ['shipping', 'return', 'privacy']) {
            it(`${lang}/${docKey}: <b> рендерится тегом, а не видимым текстом &lt;b&gt;`, async () => {
                const html = await renderLegalPage(docKey, lang);
                expect(html).toContain('<b>');
                expect(html).not.toMatch(/&lt;\/?(b|strong)&gt;/);
            });
        }
    }

    it('ru/shipping: конкретная строка показывает «Новая Почта» жирным', async () => {
        const html = await renderLegalPage('shipping', 'ru');
        expect(html).toContain('через службу <b>«Новая Почта»</b>');
    });

    it('любой другой HTML и атрибуты остаются экранированным текстом (нет XSS)', async () => {
        const locale = readLocale('ru');
        const evil = structuredClone(locale);
        evil.translation.legal_docs.shipping.p1_1 =
            '<img src=x onerror=alert(1)><b onclick="x()">a</b><script>1</script>';
        evil.translation.legal_docs.shipping.title = '<b>T</b>';
        const html = await renderLegalPage('shipping', 'ru', evil);
        expect(html).not.toMatch(/<img|<script|<b /);
        expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
        expect(html).toContain('&lt;b onclick=&quot;x()&quot;&gt;a</b>');
        // Заголовки по-прежнему только текст.
        expect(html).toContain('<h1>&lt;b&gt;T&lt;/b&gt;</h1>');
    });
});
