import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Регресс: заявка уходила с HTML-экранированием («levi&#39;s»), и бот показывал код вместо апострофа.
describe('proposal form sends plain text', () => {
    const src = readFileSync(new URL('../js/drop/drop-submit.js', import.meta.url), 'utf8');

    it('поля заявки не прогоняются через sanitizeText (экранирует тот, кто выводит)', () => {
        expect(src).not.toMatch(/resolveAction\(\s*['"]sanitizeText['"]\s*\)/);
    });

    it('управляющие символы убираются, перевод строки остаётся', () => {
        const m = /\.replace\((\/\[[^\n]*?\]\/g), ''\)/.exec(src);
        expect(m).toBeTruthy();
        const re = new Function(`return ${m[1]}`)();
        expect("levi's <b>&\n\tx\u0007".replace(re, '')).toBe("levi's <b>&\n\tx");
    });
});
