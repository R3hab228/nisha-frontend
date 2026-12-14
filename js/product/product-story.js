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
        head: ['#002244', '#000a1a'],
        title: '#c0c0c0',
        ticker: '#ffcc00',
        sizeBg: '#222222',
        sizeText: '#aaaaaa',
        sizeLine: '#444444',
        button: '#ffcc00',
        buttonText: '#000000',
        buttonLight: '#ffffff',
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
        head: ['#2a1b33', '#0d0910'],
        title: '#e4ecf3',
        ticker: '#a99cf5',
        sizeBg: '#2a1b33',
        sizeText: '#c9c0ff',
        sizeLine: '#4a3560',
        button: '#c2185b',
        buttonText: '#ffffff',
        buttonLight: '#f0a8c4',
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
 * Фото на всю ширину карточки без чёрных полос: если пропорции близки — обрезаем по краям,
 * иначе вещь целиком, а поля заполняет то же фото, размытое и затемнённое.
 * (Размытие через уменьшенную копию: ctx.filter есть не во всех Safari.)
 * @param {CanvasRenderingContext2D} ctx @param {HTMLImageElement} img
 * @param {{ x: number, y: number, w: number, h: number }} box
 */
function drawPhoto(ctx, img, { x, y, w, h }) {
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    const cover = Math.max(w / iw, h / ih);
    const contain = Math.min(w / iw, h / ih);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    /** @param {CanvasImageSource} source @param {number} sw @param {number} sh @param {number} scale */
    const put = (source, sw, sh, scale) =>
        ctx.drawImage(source, x + (w - sw * scale) / 2, y + (h - sh * scale) / 2, sw * scale, sh * scale);
    if (contain / cover > 0.86) put(img, iw, ih, cover);
    else {
        const small = document.createElement('canvas');
        small.width = 24;
        small.height = Math.max(1, Math.round((24 * ih) / iw));
        const g = small.getContext('2d');
        if (g) {
            g.drawImage(img, 0, 0, small.width, small.height);
            put(small, small.width, small.height, Math.max(w / small.width, h / small.height));
        }
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        ctx.fillRect(x, y, w, h);
        put(img, iw, ih, contain);
    }
    ctx.restore();
}

/**
 * Рисует сторис как страницу сайта: шапка, бегущая строка и большая карточка товара из каталога.
 * Важное держим в пределах y = 100…1720: сверху и снизу Instagram кладёт свои кнопки.
 * @param {{ photo: HTMLImageElement, name: string, price: string, size: string, sizeLabel: string,
 *           brand?: string, condition?: string, ticker?: string, theme: 'classic'|'winter', decor?: StoryDecor }} data
 * @returns {HTMLCanvasElement}
 */
export function drawStory({ photo, name, price, size, sizeLabel, brand, condition, ticker, theme, decor = {} }) {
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
    const snow = (/** @type {number} */ count, /** @type {number} */ height) => {
        if (!winter) return;
        ctx.fillStyle = 'rgba(228,236,243,0.55)';
        for (let i = 0; i < count; i++)
            ctx.fillRect((i * 397 + 61) % STORY_WIDTH, (i * 683 + 29) % height, 4 + (i % 3) * 2, 4 + (i % 3) * 2);
    };
    snow(90, STORY_HEIGHT);

    // Шапка сайта с логотипом и мигающим курсором
    const head = ctx.createLinearGradient(0, 0, 0, 250);
    head.addColorStop(0, c.head[0]);
    head.addColorStop(1, c.head[1]);
    ctx.fillStyle = head;
    ctx.fillRect(0, 0, STORY_WIDTH, 250);
    snow(36, 240);
    ctx.fillStyle = c.light;
    ctx.fillRect(0, 250, STORY_WIDTH, 6);
    ctx.imageSmoothingEnabled = false;
    tile(ctx, decor.garland, 0, 0, STORY_WIDTH, 288, 48);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = `bold 104px ${MONO}`;
    const logo = '[ NISHA ]';
    const logoX = (STORY_WIDTH - ctx.measureText(logo).width - 44) / 2;
    ctx.fillStyle = '#000000';
    ctx.fillText(logo, logoX + 6, 162);
    ctx.fillStyle = c.green;
    ctx.fillText(logo, logoX, 156);
    ctx.fillRect(logoX + ctx.measureText(logo).width + 16, 106, 28, 96);

    // Бегущая строка
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 256, STORY_WIDTH, 72);
    ctx.fillStyle = c.line;
    ctx.fillRect(0, 328, STORY_WIDTH, 3);
    if (ticker) {
        ctx.font = `bold 34px ${MONO}`;
        ctx.fillStyle = c.ticker;
        ctx.fillText(`${ticker}   ${ticker}`, 36, 293);
    }

    // Карточка товара, как в каталоге под курсором: акцентная рамка и свечение
    const card = { x: 54, y: 372, w: 972, h: 1350 };
    ctx.save();
    if (!winter) {
        ctx.shadowColor = 'rgba(0,255,0,0.35)';
        ctx.shadowBlur = 50;
    }
    ctx.fillStyle = c.green;
    ctx.fillRect(card.x, card.y, card.w, card.h);
    ctx.restore();
    ctx.fillStyle = c.card;
    ctx.fillRect(card.x + 4, card.y + 4, card.w - 8, card.h - 8);

    const left = card.x + 40;
    const width = card.w - 80;

    // Снизу вверх: кнопка, бренд и состояние, размер, цена, название — фото занимает всё оставшееся место
    const button = { x: card.x + 24, y: card.y + card.h - 144, w: card.w - 48, h: 120 };
    ctx.fillStyle = c.buttonLight;
    ctx.fillRect(button.x, button.y, button.w, button.h);
    ctx.fillStyle = '#8a8a8a';
    ctx.fillRect(button.x + 6, button.y + 6, button.w - 6, button.h - 6);
    ctx.fillStyle = c.button;
    ctx.fillRect(button.x + 6, button.y + 6, button.w - 12, button.h - 12);
    ctx.textAlign = 'center';
    ctx.font = `bold 48px ${SANS}`;
    ctx.fillStyle = c.buttonText;
    ctx.fillText('NISHA-STORE.SHOP', STORY_WIDTH / 2, button.y + button.h / 2 + 2);

    let bottom = button.y - 36;
    ctx.textBaseline = 'alphabetic';
    if (brand || condition) {
        ctx.font = `bold 36px ${MONO}`;
        ctx.fillStyle = c.muted;
        ctx.textAlign = 'left';
        ctx.fillText(String(brand || '').toUpperCase(), left, bottom, width - 260);
        ctx.textAlign = 'right';
        ctx.fillText(String(condition || ''), left + width, bottom, 240);
        ctx.fillStyle = c.line;
        for (let x = left; x < left + width; x += 20) ctx.fillRect(x, bottom - 62, 11, 3);
        bottom -= 98;
    }

    ctx.textAlign = 'left';
    if (size) {
        const label = `${sizeLabel}: ${size}`.toUpperCase();
        ctx.font = `bold 40px ${SANS}`;
        const boxW = Math.min(ctx.measureText(label).width + 48, width);
        ctx.fillStyle = c.sizeLine;
        ctx.fillRect(left, bottom - 70, boxW, 70);
        ctx.fillStyle = c.sizeBg;
        ctx.fillRect(left + 3, bottom - 67, boxW - 6, 64);
        ctx.fillStyle = c.sizeText;
        ctx.fillText(label, left + 24, bottom - 20, boxW - 48);
        bottom -= 106;
    }

    ctx.font = `bold 100px ${MONO}`;
    ctx.fillStyle = c.green;
    ctx.fillText(price, left, bottom, width);
    bottom -= 112;

    ctx.font = `bold 56px ${MONO}`;
    ctx.fillStyle = c.title;
    const lines = wrapText(ctx, name, width, 2);
    lines.forEach((line, i) => ctx.fillText(line, left, bottom - (lines.length - 1 - i) * 66));
    bottom -= lines.length * 66 + 8;

    const box = { x: card.x + 4, y: card.y + 4, w: card.w - 8, h: bottom - card.y - 4 };
    drawPhoto(ctx, photo, box);
    ctx.imageSmoothingEnabled = false;
    if (decor.frost) {
        ctx.drawImage(decor.frost, box.x, box.y, 160, 160);
        ctx.save();
        ctx.translate(box.x + box.w, box.y);
        ctx.scale(-1, 1);
        ctx.drawImage(decor.frost, 0, 0, 160, 160);
        ctx.restore();
    }
    ctx.textBaseline = 'middle';
    favMark(ctx, decor.flake, winter, box.x + box.w - 72, box.y + 76);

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
