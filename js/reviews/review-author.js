// @ts-check
// ==========================================
// NISHA REVIEWS — как показывать автора отзыва
// ==========================================
// Ник («lostinflow», «podmost_23») — с «@», как и раньше.
// Настоящее имя («Данило Воропаєв») — без «@» и без полной фамилии: «Данило В.».

const NAME_WORD_RE = /^[\p{L}][\p{L}'’ʼ.-]*$/u;
const CYRILLIC_RE = /\p{Script=Cyrillic}/u;

/**
 * @param {unknown} raw имя из отзыва (reviews.user_name)
 * @returns {string} готовая подпись или '' (тогда показываем «Покупатель»)
 */
export function formatReviewAuthor(raw) {
    const clean = String(raw ?? '')
        // eslint-disable-next-line no-control-regex -- убираем управляющие и невидимые символы
        .replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/^@+/, '')
        .trim();
    // «User» — заглушка, которую сайт подставлял, когда имени не было
    if (!clean || /^user$/i.test(clean)) return '';

    const words = clean.split(' ');
    const allNameWords = words.every(w => NAME_WORD_RE.test(w));

    // Несколько слов из букв — имя и фамилия
    if (words.length > 1 && allNameWords) {
        const first = words[0];
        const last = words[words.length - 1];
        const initial = last
            .replace(/^[^\p{L}]+/u, '')
            .charAt(0)
            .toLocaleUpperCase();
        return initial ? `${first} ${initial}.` : first;
    }

    // Одно слово кириллицей без цифр и «_» — это имя («Данило»), а не ник
    if (words.length === 1 && allNameWords && CYRILLIC_RE.test(clean)) {
        return clean;
    }

    // Остальное — ник (латиница, цифры, «_», «.»): ставим «@», пробелы убираем
    return `@${clean.replace(/\s+/g, '')}`;
}
