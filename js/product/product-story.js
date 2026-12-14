// @ts-check
// ==========================================
// NISHA STORY — вертикальная картинка 9:16 для Instagram / TikTok
// ==========================================

export const STORY_WIDTH = 1080;
export const STORY_HEIGHT = 1920;

// Цвета — те же, что в CSS сайта (css/01-base-and-catalog.css и зимняя тема)
const PALETTES = {
    classic: {
        bg: '#000000',
        dot: 'rgba(255,255,255,0.07)',
        panel: '#111111',
        card: '#0a0a0a',
        head: ['#002244', '#002244'],
        light: '#6a6a6a',
        dark: '#2a2a2a',
        line: '#333333',
        text: '#ffffff',
        muted: '#8a8a8a',
        green: '#00ff00',
        closeBg: '#c0c0c0',
        closeText: '#000000',
        closeLight: '#eeeeee',
    },
    winter: {
        bg: '#050506',
        dot: 'rgba(228,236,243,0.06)',
        panel: '#111216',
        card: '#0b0b0d',
        head: ['#3a2347', '#1d1325'],
        light: '#7a818c',
        dark: '#2b2f36',
        line: '#2b2f36',
        text: '#e4ecf3',
        muted: '#8b919a',
        green: '#2fd59a',
        closeBg: '#f5ecdc',
        closeText: '#2b2118',
        closeLight: '#fffaf0',
    },
};

const MONO = "'Courier New', Courier, monospace";
const SANS = 'Tahoma, Verdana, sans-serif';
// Зимние украшения — те же пиксельные картинки, что и на сайте
const WINTER_DECOR = {
    garland: '/themes/garland-still.svg',
    snow: '/themes/badge-snow-mid.svg',
    frost: '/themes/frost-corner.svg',
    flake: '/themes/fav-snowflake.svg',
};

/** @typedef {Partial<Record<keyof typeof WINTER_DECOR, HTMLImageElement>>} StoryDecor */

/**
 * Украшения темы. Если какая-то картинка не загрузилась, сторис просто рисуется без неё.
 * @param {'classic'|'winter'} theme
 * @returns {Promise<StoryDecor>}
 */
export async function loadStoryDecor(theme) {
    /** @type {StoryDecor} */
    const decor = {};
    if (theme !== 'winter') return decor;
    await Promise.all(
        Object.entries(WINTER_DECOR).map(async ([key, src]) => {
            try {
                decor[/** @type {keyof typeof WINTER_DECOR} */ (key)] = await loadStoryPhoto(src);
            } catch {}
        })
    );
    return decor;
}

/**
 * Загружает фото так, чтобы canvas не стал «грязным». Отдельный query-параметр нужен,
 * чтобы не взять из кэша копию, загруженную галереей без CORS.
 * @param {string} src
 * @returns {Promise<HTMLImageElement>}
 */
export function loadStoryPhoto(src) {
    return new Promise((resolve, reject) => {
        if (!src) return reject(new Error('no photo'));
        const img = new Image();
        img.crossOrigin = 'anonymous';
        const timer = setTimeout(() => reject(new Error('photo timeout')), 15000);
        img.onload = () => {
            clearTimeout(timer);
            resolve(img);
        };
        img.onerror = () => {
            clearTimeout(timer);
            reject(new Error('photo failed'));
        };
        const isRemote = /^https?:/i.test(src);
        img.src = isRemote ? `${src}${src.includes('?') ? '&' : '?'}story=1` : src;
    });
}

/**
 * Разбивает текст на строки; лишнее обрезается многоточием.
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} text
 * @param {number} maxWidth
 * @param {number} maxLines
 * @returns {string[]}
 */
export function wrapText(ctx, text, maxWidth, maxLines) {
    const words = String(text || '')
        .trim()
        .split(/\s+/)
        .filter(Boolean);
    /** @type {string[]} */
    const lines = [];
    let line = '';
    for (const word of words) {
        const next = line ? `${line} ${word}` : word;
        if (ctx.measureText(next).width <= maxWidth || !line) line = next;
        else {
            lines.push(line);
            line = word;
        }
    }
    if (line) lines.push(line);
    const clipped = lines.length > maxLines;
    return lines.slice(0, maxLines).map((value, index) => {
        let out = value;
        const needsDots = (clipped && index === maxLines - 1) || ctx.measureText(out).width > maxWidth;
        if (!needsDots) return out;
        while (out && ctx.measureText(`${out}…`).width > maxWidth) out = out.slice(0, -1);
        return `${out}…`;
    });
}

/**
 * Прямоугольник с объёмной рамкой в стиле Win95 (outset — выпуклый, inset — вдавленный).
 * @param {CanvasRenderingContext2D} ctx
 * @param {{ x: number, y: number, w: number, h: number }} box
 * @param {{ fill: string, light: string, dark: string, width?: number, inset?: boolean }} style
 */
function bevel(ctx, { x, y, w, h }, { fill, light, dark, width = 6, inset = false }) {
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = inset ? dark : light;
    ctx.fillRect(x, y, w, width);
    ctx.fillRect(x, y, width, h);
    ctx.fillStyle = inset ? light : dark;
    ctx.fillRect(x, y + h - width, w, width);
    ctx.fillRect(x + w - width, y, width, h);
}

/**
 * Повторяет картинку по горизонтали (гирлянда, снежная шапка).
 * @param {CanvasRenderingContext2D} ctx @param {HTMLImageElement | undefined} img
 * @param {number} x @param {number} y @param {number} width @param {number} tileW @param {number} tileH
 */
function tile(ctx, img, x, y, width, tileW, tileH) {
    if (!img) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, width, tileH);
    ctx.clip();
    for (let left = x; left < x + width; left += tileW) ctx.drawImage(img, left, y, tileW, tileH);
    ctx.restore();
}

/**
 * Значок избранного, как на карточке товара: серая звёздочка, зимой — серая снежинка.
 * @param {CanvasRenderingContext2D} ctx @param {HTMLImageElement | undefined} flake
 * @param {boolean} winter @param {number} cx @param {number} cy
 */
function favMark(ctx, flake, winter, cx, cy) {
    ctx.save();
    ctx.shadowColor = '#000';
    ctx.shadowOffsetX = 3;
    ctx.shadowOffsetY = 3;
    if (!winter) {
        ctx.font = `90px ${SANS}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#4a4a4a';
        ctx.fillText('★', cx, cy);
    } else if (flake) {
        // Картинка снежинки — чёрный силуэт: перекрашиваем на отдельном холсте
        const layer = document.createElement('canvas');
        layer.width = layer.height = 80;
        const g = layer.getContext('2d');
        if (g) {
            g.drawImage(flake, 0, 0, 80, 80);
            g.globalCompositeOperation = 'source-in';
            g.fillStyle = '#6b727c';
            g.fillRect(0, 0, 80, 80);
            ctx.drawImage(layer, cx - 40, cy - 40);
        }
    }
    ctx.restore();
}

/**
 * Рисует сторис как окно сайта. Важное держим в пределах y = 140…1700: сверху и снизу Instagram кладёт свои кнопки.
 * @param {{ photo: HTMLImageElement, name: string, price: string, size: string, sizeLabel: string,
 *           condition?: string, conditionLabel?: string, theme: 'classic'|'winter', decor?: StoryDecor }} data
 * @returns {HTMLCanvasElement}
 */
export function drawStory({ photo, name, price, size, sizeLabel, condition, conditionLabel, theme, decor = {} }) {
    const winter = theme === 'winter';
    const c = PALETTES[theme] || PALETTES.classic;
    const canvas = document.createElement('canvas');
    canvas.width = STORY_WIDTH;
    canvas.height = STORY_HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas unavailable');

    // Фон в мелкую точку, как у сайта; зимой сверху ещё снег
    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, STORY_WIDTH, STORY_HEIGHT);
    ctx.fillStyle = c.dot;
    for (let y = 0; y < STORY_HEIGHT; y += 12) for (let x = 0; x < STORY_WIDTH; x += 12) ctx.fillRect(x, y, 4, 4);
    if (winter) {
        ctx.fillStyle = 'rgba(228,236,243,0.55)';
        for (let i = 0; i < 90; i++)
            ctx.fillRect((i * 397 + 61) % STORY_WIDTH, (i * 683 + 29) % STORY_HEIGHT, 4 + (i % 3) * 2, 4 + (i % 3) * 2);
    }

    // Шапка сайта
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `bold 92px ${MONO}`;
    // Логотип как в шапке сайта: акцентный цвет темы с чёрной тенью
    ctx.fillStyle = '#000000';
    ctx.fillText('[ NISHA ]', STORY_WIDTH / 2 + 5, 195);
    ctx.fillStyle = c.green;
    ctx.fillText('[ NISHA ]', STORY_WIDTH / 2, 190);
    ctx.imageSmoothingEnabled = false;
    tile(ctx, decor.garland, 0, 0, STORY_WIDTH, 288, 48);

    // Окно ITEM_INFO.EXE
    const win = { x: 54, y: 270, w: 972, h: 1430 };
    bevel(ctx, win, { fill: c.panel, light: c.light, dark: c.dark });
    const head = ctx.createLinearGradient(win.x, 0, win.x + win.w, 0);
    head.addColorStop(0, c.head[0]);
    head.addColorStop(1, c.head[1]);
    ctx.fillStyle = head;
    ctx.fillRect(win.x + 6, win.y + 6, win.w - 12, 108);
    bevel(ctx, { x: win.x + 6, y: win.y + 114, w: win.w - 12, h: 6 }, { fill: c.light, light: c.light, dark: c.light });
    if (winter) {
        ctx.fillStyle = 'rgba(255,255,255,0.8)';
        for (let i = 0; i < 40; i++)
            ctx.fillRect(win.x + 20 + ((i * 233) % 800), win.y + 14 + ((i * 47) % 90), 3 + (i % 3), 3 + (i % 3));
    }
    ctx.textAlign = 'left';
    ctx.font = `bold 46px ${MONO}`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText('ITEM_INFO.EXE', win.x + 38, win.y + 62);
    const close = { x: win.x + win.w - 118, y: win.y + 24, w: 88, h: 74 };
    bevel(ctx, close, { fill: c.closeBg, light: c.closeLight, dark: '#555555' });
    ctx.textAlign = 'center';
    ctx.font = `bold 44px ${SANS}`;
    ctx.fillStyle = c.closeText;
    ctx.fillText('X', close.x + close.w / 2, close.y + close.h / 2 + 2);
    tile(ctx, decor.snow, win.x, win.y - 22, win.w, 148, 36);

    // Снизу вверх: кнопка, состояние, цена, название — фото занимает всё оставшееся место
    const left = win.x + 36;
    const width = win.w - 72;
    const buttonBox = { x: left, y: win.y + win.h - 152, w: width, h: 116 };
    bevel(ctx, buttonBox, { fill: c.green, light: '#ffffff', dark: '#8a8a8a' });
    ctx.font = `bold 48px ${SANS}`;
    ctx.fillStyle = '#000000';
    ctx.fillText('NISHA-STORE.SHOP', STORY_WIDTH / 2, buttonBox.y + buttonBox.h / 2 + 2);

    let bottom = buttonBox.y - 40;
    ctx.textBaseline = 'alphabetic';
    const score = Number.parseInt(String(condition || '').match(/\d+/)?.[0] || '', 10);
    if (score > 0) {
        const barY = bottom - 26;
        ctx.fillStyle = c.card;
        ctx.fillRect(left, barY, width, 26);
        const cell = width / 10;
        ctx.fillStyle = c.green;
        for (let i = 0; i < Math.min(score, 10); i++) ctx.fillRect(left + i * cell + 3, barY + 4, cell - 6, 18);
        ctx.font = `bold 34px ${MONO}`;
        ctx.textAlign = 'right';
        ctx.fillText(String(condition), left + width, barY - 20);
        ctx.textAlign = 'left';
        ctx.fillStyle = c.muted;
        ctx.fillText(String(conditionLabel || '').toUpperCase(), left, barY - 20, width - 220);
        bottom = barY - 82;
    }

    ctx.textAlign = 'left';
    ctx.font = `bold 96px ${MONO}`;
    ctx.fillStyle = c.green;
    ctx.fillText(price, left, bottom, 540);
    if (size) {
        const label = `${sizeLabel}: ${size}`.toUpperCase();
        ctx.font = `bold 40px ${MONO}`;
        const boxW = Math.min(ctx.measureText(label).width + 48, 340);
        const badge = { x: left + width - boxW, y: bottom - 66, w: boxW, h: 78 };
        bevel(ctx, badge, { fill: c.card, light: c.line, dark: c.line, width: 4 });
        ctx.fillStyle = c.green;
        ctx.fillText(label, badge.x + 24, bottom - 13, boxW - 48);
    }
    bottom -= 122;

    ctx.font = `bold 54px ${MONO}`;
    ctx.fillStyle = c.text;
    const lines = wrapText(ctx, name, width, 2);
    lines.forEach((line, i) => ctx.fillText(line, left, bottom - (lines.length - 1 - i) * 62));
    bottom -= lines.length * 62 + 10;

    // Фото целиком, без обрезки, во вдавленной рамке
    const box = { x: left, y: win.y + 150, w: width, h: bottom - (win.y + 150) };
    bevel(ctx, box, { fill: '#000000', light: c.light, dark: c.dark, inset: true });
    const scale = Math.min((box.w - 12) / photo.naturalWidth, (box.h - 12) / photo.naturalHeight);
    const w = photo.naturalWidth * scale;
    const h = photo.naturalHeight * scale;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(photo, box.x + (box.w - w) / 2, box.y + (box.h - h) / 2, w, h);
    ctx.imageSmoothingEnabled = false;
    if (decor.frost) {
        ctx.drawImage(decor.frost, box.x + 6, box.y + 6, 160, 160);
        ctx.save();
        ctx.translate(box.x + box.w - 6, box.y + 6);
        ctx.scale(-1, 1);
        ctx.drawImage(decor.frost, 0, 0, 160, 160);
        ctx.restore();
    }
    favMark(ctx, decor.flake, winter, box.x + box.w - 70, box.y + 72);

    return canvas;
}

/**
 * @param {HTMLCanvasElement} canvas
 * @returns {Promise<Blob>}
 */
export function storyToBlob(canvas) {
    return new Promise((resolve, reject) => {
        canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('export failed'))), 'image/jpeg', 0.92);
    });
}
