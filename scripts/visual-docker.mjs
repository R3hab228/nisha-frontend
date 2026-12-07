#!/usr/bin/env node
// Запускает скриншот-тесты в официальном Docker-образе Playwright (Linux, те же шрифты, что и в CI).
// Шрифты и сглаживание на Windows/macOS другие, поэтому снимать и сверять базовые снимки нужно только здесь.
//
//   npm run test:visual:docker                       — сверить с базовыми снимками
//   npm run test:visual:docker -- --update-snapshots — перезаписать базовые снимки после намеренной правки вёрстки
//
// node_modules внутри контейнера свои (отдельный том), чтобы не смешивать бинарники с вашей ОС.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const { version } = JSON.parse(readFileSync(resolve(root, 'node_modules/@playwright/test/package.json'), 'utf8'));
const image = `mcr.microsoft.com/playwright:v${version}-noble`;
const extraArgs = process.argv
    .slice(2)
    .map(arg => `'${arg.replace(/'/g, `'\\''`)}'`)
    .join(' ');

const inner = [
    'npm ci --no-audit --no-fund --loglevel=error',
    'npm run build',
    `npx playwright test --project=visual-desktop --project=visual-mobile ${extraArgs}`,
].join(' && ');

const result = spawnSync(
    'docker',
    [
        'run',
        '--rm',
        '--ipc=host',
        '-e',
        'CI=1',
        '-v',
        `${root}:/work`,
        '-v',
        'nisha-visual-node-modules:/work/node_modules',
        '-w',
        '/work',
        image,
        'bash',
        '-lc',
        inner,
    ],
    { stdio: 'inherit' }
);

if (result.error) {
    console.error(`Не удалось запустить Docker (${result.error.message}). Установите Docker Desktop и повторите.`);
    process.exit(1);
}
process.exit(result.status ?? 1);
