// @ts-check
// ==========================================
// NISHA STORY — вертикальная картинка 9:16 для Instagram / TikTok
// ==========================================

export const STORY_WIDTH = 1080;
export const STORY_HEIGHT = 1920;

const PALETTES = {
    classic: {
        bg: '#000000',
        panel: '#111111',
        head: ['#002244', '#000a1a'],
        border: '#555555',
        text: '#ffffff',
        muted: '#8a8a8a',
        price: '#00ff00',
        accent: '#ffcc00',
        mark: '#ffcc00',
    },
    winter: {
        bg: '#050506',
        panel: '#111216',
        head: ['#3a2448', '#2a1b33'],
        border: '#545a63',
        text: '#e4ecf3',
        muted: '#8b919a',
        price: '#2fd59a',
        accent: '#a99cf5',
        mark: '#e4ecf3',
    },
};

const FONT = "'Courier New', Courier, monospace";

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
 * @param {CanvasRenderingContext2D} ctx @param {number} x @param {number} y
 * @param {number} w @param {number} h @param {number} r
 */
function roundedPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

/**
 * Звёздочка (классика).
 * @param {CanvasRenderingContext2D} ctx @param {number} cx @param {number} cy @param {number} radius
 */
function drawStar(ctx, cx, cy, radius) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 ? radius * 0.42 : radius;
        ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
}

/**
 * Пиксельная снежинка 9×9 (зима).
 * @param {CanvasRenderingContext2D} ctx @param {number} cx @param {number} cy @param {number} size
 */
function drawFlake(ctx, cx, cy, size) {
    const cell = size / 9;
    for (let x = 0; x < 9; x++) {
        for (let y = 0; y < 9; y++) {
            const onCross = x === 4 || y === 4;
            const onDiagonal = (x === y || x + y === 8) && x > 0 && x < 8;
            if (onCross || onDiagonal)
                ctx.fillRect(cx - size / 2 + x * cell, cy - size / 2 + y * cell, cell + 0.5, cell + 0.5);
        }
    }
}

/**
 * Рисует сторис. Важное держим в пределах y = 200…1680: сверху и снизу Instagram кладёт свои кнопки.
 * @param {{ photo: HTMLImageElement, name: string, price: string, size: string, sizeLabel: string, theme: 'classic'|'winter' }} data
 * @returns {HTMLCanvasElement}
 */
export function drawStory({ photo, name, price, size, sizeLabel, theme }) {
    const c = PALETTES[theme] || PALETTES.classic;
    const canvas = document.createElement('canvas');
    canvas.width = STORY_WIDTH;
    canvas.height = STORY_HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas unavailable');
    /** @type {(g: CanvasRenderingContext2D, x: number, y: number, s: number) => void} */
    const mark = theme === 'winter' ? drawFlake : (g, x, y, s) => drawStar(g, x, y, s / 2);

    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, STORY_WIDTH, STORY_HEIGHT);
    if (theme === 'winter') {
        ctx.fillStyle = 'rgba(228,236,243,0.45)';
        for (let i = 0; i < 90; i++)
            ctx.fillRect((i * 397 + 61) % STORY_WIDTH, (i * 683 + 29) % STORY_HEIGHT, 4 + (i % 3) * 2, 4 + (i % 3) * 2);
    }

    // Окно сайта
    roundedPath(ctx, 60, 190, 960, 1500, 44);
    ctx.fillStyle = c.panel;
    ctx.fill();
    ctx.save();
    ctx.clip();
    const head = ctx.createLinearGradient(0, 190, 0, 330);
    head.addColorStop(0, c.head[0]);
    head.addColorStop(1, c.head[1]);
    ctx.fillStyle = head;
    ctx.fillRect(60, 190, 960, 140);
    ctx.restore();
    roundedPath(ctx, 60, 190, 960, 1500, 44);
    ctx.lineWidth = 4;
    ctx.strokeStyle = c.border;
    ctx.stroke();

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = `bold 62px ${FONT}`;
    ctx.fillStyle = c.price;
    ctx.fillText('[ NISHA ]', 110, 262);
    ctx.fillStyle = c.mark;
    mark(ctx, 940, 260, 66);

    // Фото целиком, без обрезки
    const box = { x: 100, y: 370, w: 880, h: 940 };
    roundedPath(ctx, box.x, box.y, box.w, box.h, 32);
    ctx.fillStyle = '#000';
    ctx.fill();
    ctx.save();
    ctx.clip();
    const scale = Math.min(box.w / photo.naturalWidth, box.h / photo.naturalHeight);
    const w = photo.naturalWidth * scale;
    const h = photo.naturalHeight * scale;
    ctx.drawImage(photo, box.x + (box.w - w) / 2, box.y + (box.h - h) / 2, w, h);
    ctx.restore();

    ctx.textBaseline = 'alphabetic';
    ctx.font = `bold 52px ${FONT}`;
    ctx.fillStyle = c.text;
    wrapText(ctx, name, 880, 2).forEach((line, i) => ctx.fillText(line, 100, 1390 + i * 62));

    ctx.font = `bold 84px ${FONT}`;
    ctx.fillStyle = c.price;
    ctx.fillText(price, 100, 1560, 560);
    if (size) {
        ctx.textAlign = 'right';
        ctx.font = `bold 44px ${FONT}`;
        ctx.fillStyle = c.accent;
        ctx.fillText(`${sizeLabel}: ${size}`, 980, 1556, 300);
        ctx.textAlign = 'left';
    }
    ctx.font = `38px ${FONT}`;
    ctx.fillStyle = c.muted;
    ctx.fillText('nisha-store.shop', 100, 1640);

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
