#!/usr/bin/env node
// Анализ бандла: что браузер качает при первой загрузке главной и что подгружается позже.
//
//   npm run analyze                                    — сборка + отчёт в bundle-report/
//   npm run analyze -- --compare old/bundle-report.json — то же и разница с прошлым отчётом
//
// Скрипт делает обычную production-сборку (dist/) и добавляет к ней плагин-сборщик статистики только
// на время этого запуска: в `npm run build` и на Vercel отчёт не попадает и сборку не замедляет.
// Результат: bundle-report/index.html (таблица чанков с модулями) и bundle-report/bundle-report.json.
import { build } from 'vite';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import { gzipSync, brotliCompressSync } from 'node:zlib';

const ROOT = resolve(import.meta.dirname, '..');
const OUT_DIR = resolve(ROOT, 'bundle-report');
const HTML_ENTRY = 'index.html';

const args = process.argv.slice(2);
const compareIdx = args.indexOf('--compare');
const comparePath = compareIdx >= 0 ? args[compareIdx + 1] : null;
if (compareIdx >= 0 && !comparePath) {
    console.error('Укажите файл: npm run analyze -- --compare путь/к/bundle-report.json');
    process.exit(1);
}

/** @param {string | Uint8Array} code */
function measure(code) {
    const buf = typeof code === 'string' ? Buffer.from(code) : Buffer.from(code);
    return {
        raw: buf.length,
        gzip: gzipSync(buf, { level: 9 }).length,
        brotli: brotliCompressSync(buf).length,
    };
}

/** @param {string} id */
function shortId(id) {
    const clean = id.split('?')[0];
    const rel = relative(ROOT, clean).replaceAll('\\', '/');
    return rel.startsWith('..') ? clean : rel;
}

let collected = null;

function collectStatsPlugin() {
    return {
        name: 'nisha-bundle-report',
        apply: 'build',
        enforce: 'post',
        generateBundle(_options, bundle) {
            const chunks = {};
            const assets = {};
            for (const output of Object.values(bundle)) {
                if (output.type === 'chunk') {
                    const modules = Object.entries(output.modules)
                        .map(([id, info]) => ({ id: shortId(id), size: info.renderedLength }))
                        .filter(m => m.size > 0)
                        .sort((a, b) => b.size - a.size);
                    chunks[output.fileName] = {
                        file: output.fileName,
                        name: output.name,
                        isEntry: output.isEntry,
                        facade: output.facadeModuleId ? shortId(output.facadeModuleId) : null,
                        imports: output.imports,
                        dynamicImports: output.dynamicImports,
                        css: [...(output.viteMetadata?.importedCss || [])],
                        modules,
                        ...measure(output.code),
                    };
                } else if (output.fileName.endsWith('.css')) {
                    assets[output.fileName] = { file: output.fileName, ...measure(output.source) };
                }
            }
            collected = { chunks, assets };
        },
    };
}

/**
 * Все чанки, которые браузер обязан скачать вместе со стартовыми (статические import по цепочке).
 * @param {Record<string, any>} chunks
 * @param {string[]} start
 */
function staticClosure(chunks, start) {
    const seen = new Set();
    const queue = [...start];
    while (queue.length > 0) {
        const file = queue.shift();
        if (seen.has(file) || !chunks[file]) continue;
        seen.add(file);
        queue.push(...chunks[file].imports);
    }
    return seen;
}

/** @param {Iterable<string>} files @param {Record<string, any>} table */
function sumSizes(files, table) {
    const total = { raw: 0, gzip: 0, brotli: 0 };
    for (const file of files) {
        const item = table[file];
        if (!item) continue;
        total.raw += item.raw;
        total.gzip += item.gzip;
        total.brotli += item.brotli;
    }
    return total;
}

/** @param {number} bytes */
function kb(bytes) {
    return `${(bytes / 1024).toFixed(1)} KB`;
}

/** @param {number} bytes */
function signedKb(bytes) {
    const sign = bytes > 0 ? '+' : bytes < 0 ? '−' : '±';
    return `${sign}${(Math.abs(bytes) / 1024).toFixed(1)} KB`;
}

/** @param {string} value */
function escapeHtml(value) {
    return String(value).replace(
        /[&<>"']/g,
        ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]
    );
}

function buildReport({ chunks, assets }) {
    const html = readFileSync(resolve(ROOT, 'dist', HTML_ENTRY), 'utf8');
    const referenced = [...html.matchAll(/(?:src|href)="\/(assets\/[^"]+)"/g)].map(m => m[1]);
    const entryChunks = referenced.filter(file => chunks[file] && chunks[file].isEntry);
    const initialJs = staticClosure(chunks, entryChunks);
    const initialCss = new Set(referenced.filter(file => file.endsWith('.css')));
    for (const file of initialJs) chunks[file].css.forEach(css => initialCss.add(css));

    const htmlSize = measure(html);
    const jsTotal = sumSizes(initialJs, chunks);
    const cssTotal = sumSizes(initialCss, assets);

    const lazy = [];
    for (const chunk of Object.values(chunks)) {
        if (initialJs.has(chunk.file) || chunk.isEntry) continue;
        const extra = [...staticClosure(chunks, [chunk.file])].filter(file => !initialJs.has(file));
        lazy.push({
            file: chunk.file,
            name: chunk.name,
            own: chunk,
            extraFiles: extra,
            extra: sumSizes(extra, chunks),
        });
    }
    lazy.sort((a, b) => b.extra.raw - a.extra.raw);

    return {
        generatedAt: new Date().toISOString(),
        entry: HTML_ENTRY,
        initial: {
            html: htmlSize,
            js: jsTotal,
            css: cssTotal,
            jsFiles: [...initialJs]
                .map(file => chunks[file])
                .sort((a, b) => b.raw - a.raw)
                .map(c => ({ file: c.file, name: c.name, raw: c.raw, gzip: c.gzip, brotli: c.brotli })),
            cssFiles: [...initialCss].map(file => assets[file]).filter(Boolean),
        },
        lazy: lazy.map(item => ({
            file: item.file,
            name: item.name,
            raw: item.own.raw,
            gzip: item.own.gzip,
            withDepsRaw: item.extra.raw,
            withDepsGzip: item.extra.gzip,
            pulls: item.extraFiles.filter(file => file !== item.file).map(file => chunks[file].name),
        })),
        chunks: Object.values(chunks).map(c => ({
            file: c.file,
            name: c.name,
            initial: initialJs.has(c.file),
            raw: c.raw,
            gzip: c.gzip,
            brotli: c.brotli,
            modules: c.modules,
        })),
    };
}

function renderHtml(report, previous) {
    const maxRaw = Math.max(...report.chunks.map(c => c.raw));
    const prevByName = new Map((previous?.chunks || []).map(c => [c.name, c]));
    const rows = [...report.chunks]
        .sort((a, b) => Number(b.initial) - Number(a.initial) || b.raw - a.raw)
        .map(c => {
            const prev = prevByName.get(c.name);
            const delta = prev ? signedKb(c.raw - prev.raw) : previous ? 'новый' : '';
            const modules = c.modules
                .slice(0, 60)
                .map(m => `<li><code>${escapeHtml(m.id)}</code> <span>${kb(m.size)}</span></li>`)
                .join('');
            const more = c.modules.length > 60 ? `<li>… ещё ${c.modules.length - 60}</li>` : '';
            return `<tr class="${c.initial ? 'initial' : 'lazy'}">
<td>${c.initial ? 'старт' : 'лениво'}</td>
<td><details><summary>${escapeHtml(c.name)}</summary><ul>${modules}${more}</ul></details><small>${escapeHtml(c.file)}</small></td>
<td class="num">${kb(c.raw)}</td><td class="num">${kb(c.gzip)}</td><td class="num">${kb(c.brotli)}</td>
<td class="num">${delta}</td>
<td><span class="bar" style="width:${((c.raw / maxRaw) * 100).toFixed(1)}%"></span></td>
</tr>`;
        })
        .join('\n');

    const { initial } = report;
    const prevInitial = previous?.initial;
    const cmp = (cur, prev) => (prev ? ` <small>(${signedKb(cur - prev)})</small>` : '');

    return `<!DOCTYPE html>
<html lang="ru"><head><meta charset="utf-8"><title>NISHA: анализ бандла</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
body{font:14px/1.45 system-ui,sans-serif;margin:24px;color:#111;background:#fafafa}
h1{font-size:20px;margin:0 0 4px}p{margin:4px 0 16px;color:#555}
.cards{display:flex;gap:12px;flex-wrap:wrap;margin-bottom:20px}
.card{background:#fff;border:1px solid #ddd;border-radius:6px;padding:10px 14px;min-width:180px}
.card b{display:block;font-size:20px}
table{border-collapse:collapse;width:100%;background:#fff}
th,td{border-bottom:1px solid #eee;padding:6px 8px;text-align:left;vertical-align:top}
th{position:sticky;top:0;background:#f0f0f0}
td.num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
tr.initial td:first-child{color:#b00020;font-weight:600}
tr.lazy td:first-child{color:#2e7d32}
.bar{display:inline-block;height:10px;background:#7a8cff;border-radius:2px}
small{color:#777;display:block}summary{cursor:pointer}ul{margin:6px 0 0;padding-left:18px}
li span{color:#777}
</style></head><body>
<h1>Анализ бандла: ${escapeHtml(report.entry)}</h1>
<p>Собрано ${escapeHtml(report.generatedAt)}. «Старт» — JS, который браузер обязан скачать и выполнить до запуска страницы (вход и все его статические import). Остальное грузится по требованию.</p>
<div class="cards">
<div class="card">JS на старте<b>${kb(initial.js.raw)}</b>gzip ${kb(initial.js.gzip)} · brotli ${kb(initial.js.brotli)}${cmp(initial.js.raw, prevInitial?.js.raw)}</div>
<div class="card">CSS на старте<b>${kb(initial.css.raw)}</b>gzip ${kb(initial.css.gzip)}${cmp(initial.css.raw, prevInitial?.css.raw)}</div>
<div class="card">index.html<b>${kb(initial.html.raw)}</b>gzip ${kb(initial.html.gzip)}${cmp(initial.html.raw, prevInitial?.html.raw)}</div>
<div class="card">Чанков на старте<b>${initial.jsFiles.length}</b>${prevInitial ? `было ${prevInitial.jsFiles.length}` : ''}</div>
</div>
<table><thead><tr><th>Когда</th><th>Чанк (раскройте — модули)</th><th>Размер</th><th>gzip</th><th>brotli</th><th>Разница</th><th></th></tr></thead>
<tbody>
${rows}
</tbody></table>
</body></html>
`;
}

function printSummary(report, previous) {
    const { initial } = report;
    const line = (label, cur, prev) =>
        `  ${label.padEnd(16)} ${kb(cur.raw).padStart(10)}  gzip ${kb(cur.gzip).padStart(9)}` +
        (prev ? `   (${signedKb(cur.raw - prev.raw)}, gzip ${signedKb(cur.gzip - prev.gzip)})` : '');

    console.log('\nПервая загрузка главной (index.html):');
    console.log(line('JS', initial.js, previous?.initial.js));
    console.log(line('CSS', initial.css, previous?.initial.css));
    console.log(line('index.html', initial.html, previous?.initial.html));
    console.log(`\n  Чанки на старте (${initial.jsFiles.length}):`);
    for (const c of initial.jsFiles) {
        console.log(`    ${c.name.padEnd(22)} ${kb(c.raw).padStart(10)}  gzip ${kb(c.gzip).padStart(9)}`);
    }
    if (previous) {
        const nowNames = new Set(initial.jsFiles.map(c => c.name));
        const removed = previous.initial.jsFiles.filter(c => !nowNames.has(c.name)).map(c => c.name);
        if (removed.length > 0) console.log(`\n  Больше не грузятся на старте: ${removed.join(', ')}`);
    }
    console.log('\n  Крупнейшие ленивые загрузки (с чанками, которые они подтягивают):');
    for (const item of report.lazy.slice(0, 8)) {
        console.log(
            `    ${item.name.padEnd(22)} ${kb(item.withDepsRaw).padStart(10)}  gzip ${kb(item.withDepsGzip).padStart(9)}`
        );
    }
    console.log(`\nОтчёт: ${relative(ROOT, resolve(OUT_DIR, 'index.html'))}\n`);
}

const previous = comparePath ? JSON.parse(readFileSync(resolve(process.cwd(), comparePath), 'utf8')) : null;

await build({
    root: ROOT,
    configFile: resolve(ROOT, 'vite.config.mjs'),
    logLevel: 'warn',
    plugins: [collectStatsPlugin()],
});

if (!collected) {
    console.error('Сборка не вернула статистику чанков.');
    process.exit(1);
}

const report = buildReport(collected);
mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(resolve(OUT_DIR, 'bundle-report.json'), `${JSON.stringify(report, null, 2)}\n`);
writeFileSync(resolve(OUT_DIR, 'index.html'), renderHtml(report, previous));
printSummary(report, previous);
