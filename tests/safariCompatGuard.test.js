// @ts-check
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * @param {string} dir
 * @param {string[]} acc
 */
function collectJsFiles(dir, acc = []) {
    for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) {
            collectJsFiles(full, acc);
        } else if (entry.endsWith('.js')) {
            acc.push(full);
        }
    }
    return acc;
}

describe('Safari / iOS Compatibility Regression Guards', () => {
    const rootDir = resolve(__dirname, '..');
    const sourceFiles = [
        ...collectJsFiles(join(rootDir, 'js')),
        ...collectJsFiles(join(rootDir, 'src'))
    ];

    it('contains zero regex lookbehind assertions (?<! or (?<=) that crash Safari < 16.4 at parse time', () => {
        /** @type {string[]} */
        const offenders = [];
        for (const file of sourceFiles) {
            const code = readFileSync(file, 'utf8');
            if (/\(\?<[=!]/.test(code)) {
                offenders.push(file.replace(rootDir, ''));
            }
        }
        expect(offenders).toEqual([]);
    });

    it('contains zero unguarded .matches(":popover-open") calls outside try/catch (Safari < 17 SyntaxError)', () => {
        /** @type {string[]} */
        const offenders = [];
        for (const file of sourceFiles) {
            const lines = readFileSync(file, 'utf8').split(/\r?\n/);
            lines.forEach((line, idx) => {
                if (line.includes(".matches(':popover-open')") || line.includes('.matches(":popover-open")')) {
                    const contextWindow = lines.slice(Math.max(0, idx - 3), idx + 1).join('\n');
                    if (!contextWindow.includes('try {') && !contextWindow.includes('try{')) {
                        offenders.push(`${file.replace(rootDir, '')}:${idx + 1}`);
                    }
                }
            });
        }
        expect(offenders).toEqual([]);
    });
});
