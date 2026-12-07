// @ts-check
// ==========================================
// NISHA CORE — UNIFIED MEASUREMENTS PARSER, DICTIONARY & I18N FORMATTER
// ==========================================
// Единый источник правды для парсинга и перевода замеров (карточка товара + десктопный тултип).

import { escapeRegExp } from './es2025-utils.js';

const MEASUREMENT_CACHE_LIMIT = 250;
const _measurementParseCache = new Map();

/**
 * Canonical measurement term definitions ordered from longest/most-specific phrases
 * to shortest so compound labels match before generic ones.
 * @type {Array<{ pattern: string, key: string, qualifier?: string }>}
 */
export const MEASUREMENT_PATTERNS = [
    // Встречаются в реальных описаниях (в т.ч. с опечатками) — длинные варианты раньше коротких
    { pattern: 'длинна по спине', key: 'length' },
    { pattern: 'длина по спине', key: 'length' },
    { pattern: 'довжина по спині', key: 'length' },
    { pattern: 'от подмышки до подмышки', key: 'chest' },
    { pattern: 'від пахви до пахви', key: 'chest' },
    { pattern: 'подмышками', key: 'chest' },
    { pattern: 'подмышки', key: 'chest' },
    { pattern: 'підмишки', key: 'chest' },
    { pattern: 'пахи', key: 'chest' },
    { pattern: 'рыкав от плеча', key: 'sleeve', qualifier: 'from_shoulder' },
    { pattern: 'рыкав', key: 'sleeve' },

    // Leg opening
    { pattern: 'ширина штанины снизу (выход)', key: 'leg_opening' },
    { pattern: 'ширина штанины внизу (выход)', key: 'leg_opening' },
    { pattern: 'ширина штанины внизу (вихід)', key: 'leg_opening' },
    { pattern: 'ширина штанины на выходе', key: 'leg_opening' },
    { pattern: 'ширина штанини на виході', key: 'leg_opening' },
    { pattern: 'ширина штанины снизу', key: 'leg_opening' },
    { pattern: 'ширина штанины внизу', key: 'leg_opening' },
    { pattern: 'ширина штанини внизу', key: 'leg_opening' },
    { pattern: 'выход штанины', key: 'leg_opening' },
    { pattern: 'вихід штанини', key: 'leg_opening' },
    { pattern: 'leg opening', key: 'leg_opening' },

    // Sleeve (with optional qualifier)
    { pattern: 'довжина рукава від плеча', key: 'sleeve', qualifier: 'from_shoulder' },
    { pattern: 'довжина рукава віл плеча', key: 'sleeve', qualifier: 'from_shoulder' },
    { pattern: 'длина рукава от плеча', key: 'sleeve', qualifier: 'from_shoulder' },
    { pattern: 'длинна рукава от плеча', key: 'sleeve', qualifier: 'from_shoulder' },
    { pattern: 'рукава від плечей', key: 'sleeve', qualifier: 'from_shoulder' },
    { pattern: 'рукава от плеч', key: 'sleeve', qualifier: 'from_shoulder' },
    { pattern: 'рукава от плеча', key: 'sleeve', qualifier: 'from_shoulder' },
    { pattern: 'довжина рукава від горла', key: 'sleeve', qualifier: 'from_neck' },
    { pattern: 'довжина рукава віл горла', key: 'sleeve', qualifier: 'from_neck' },
    { pattern: 'длина рукава от горла', key: 'sleeve', qualifier: 'from_neck' },
    { pattern: 'довжина рукава від шва', key: 'sleeve', qualifier: 'from_seam' },
    { pattern: 'довжина рукава віл шва', key: 'sleeve', qualifier: 'from_seam' },
    { pattern: 'длина рукава от шва', key: 'sleeve', qualifier: 'from_seam' },
    { pattern: 'длинна рукава от шва', key: 'sleeve', qualifier: 'from_seam' },
    { pattern: 'рукав від плеча', key: 'sleeve', qualifier: 'from_shoulder' },
    { pattern: 'рукав віл плеча', key: 'sleeve', qualifier: 'from_shoulder' },
    { pattern: 'рукав от плеча', key: 'sleeve', qualifier: 'from_shoulder' },
    { pattern: 'рукав з плечем', key: 'sleeve', qualifier: 'from_shoulder' },
    { pattern: 'рукав с плечом', key: 'sleeve', qualifier: 'from_shoulder' },
    { pattern: 'рукав від горла', key: 'sleeve', qualifier: 'from_neck' },
    { pattern: 'рукав віл горла', key: 'sleeve', qualifier: 'from_neck' },
    { pattern: 'рукав от горла', key: 'sleeve', qualifier: 'from_neck' },
    { pattern: 'рукав від шва', key: 'sleeve', qualifier: 'from_seam' },
    { pattern: 'рукав віл шва', key: 'sleeve', qualifier: 'from_seam' },
    { pattern: 'рукав от шва', key: 'sleeve', qualifier: 'from_seam' },
    { pattern: 'довжина рукава від воротника', key: 'sleeve', qualifier: 'from_neck' },
    { pattern: 'довжина рукава від коміра', key: 'sleeve', qualifier: 'from_neck' },
    { pattern: 'длина рукава от воротника', key: 'sleeve', qualifier: 'from_neck' },
    { pattern: 'длинна рукава от воротника', key: 'sleeve', qualifier: 'from_neck' },
    { pattern: 'рукав від воротника', key: 'sleeve', qualifier: 'from_neck' },
    { pattern: 'рукав від коміра', key: 'sleeve', qualifier: 'from_neck' },
    { pattern: 'рукав от воротника', key: 'sleeve', qualifier: 'from_neck' },
    { pattern: 'довжина замка', key: 'zip_length' },
    { pattern: 'довжина блискавки', key: 'zip_length' },
    { pattern: 'длина замка', key: 'zip_length' },
    { pattern: 'длинна замка', key: 'zip_length' },
    { pattern: 'длина молнии', key: 'zip_length' },
    { pattern: 'zip length', key: 'zip_length' },
    { pattern: 'довжина рукава', key: 'sleeve' },
    { pattern: 'длина рукава', key: 'sleeve' },
    { pattern: 'длинна рукава', key: 'sleeve' },

    // Waist & waist circumference
    { pattern: 'обхват талії', key: 'waist_circumference' },
    { pattern: 'обхват талии', key: 'waist_circumference' },
    { pattern: "об'єм талії", key: 'waist_circumference' },
    { pattern: 'об’єм талії', key: 'waist_circumference' },
    { pattern: 'обєм талії', key: 'waist_circumference' },
    { pattern: 'объем талии', key: 'waist_circumference' },
    { pattern: 'обьем талии', key: 'waist_circumference' },
    { pattern: 'обхват поясу', key: 'waist_circumference' },
    { pattern: 'обхват пояса', key: 'waist_circumference' },
    { pattern: 'waist circumference', key: 'waist_circumference' },
    { pattern: 'ширина в талії (найвужче місце)', key: 'waist' },
    { pattern: 'ширина в талии (самое узкое место)', key: 'waist' },
    { pattern: 'талія (напівобхват)', key: 'waist' },
    { pattern: 'талія(напівобхват)', key: 'waist' },
    { pattern: 'талія (півобхват)', key: 'waist' },
    { pattern: 'талія(півобхват)', key: 'waist' },
    { pattern: 'талия (полуобхват)', key: 'waist' },
    { pattern: 'талия(полуобхват)', key: 'waist' },
    { pattern: 'пояс (напівобхват)', key: 'half_waist' },
    { pattern: 'пояс(напівобхват)', key: 'half_waist' },
    { pattern: 'пояс (полуобхват)', key: 'half_waist' },
    { pattern: 'пояс(полуобхват)', key: 'half_waist' },
    { pattern: 'полуобхват по поясу', key: 'half_waist' },
    { pattern: 'напівобхват по поясу', key: 'half_waist' },
    { pattern: 'полуобхват талии', key: 'waist' },
    { pattern: 'полу обхват талии', key: 'waist' },
    { pattern: 'пол обхват талии', key: 'waist' },
    { pattern: 'напівобхват талії', key: 'waist' },
    { pattern: 'напів обхват талії', key: 'waist' },
    { pattern: 'півобхват талії', key: 'waist' },
    { pattern: 'пів обхват талії', key: 'waist' },
    { pattern: 'ширина в талии', key: 'waist' },
    { pattern: 'ширина в талії', key: 'waist' },

    // Chest & chest circumference
    { pattern: 'а в грудях (напівобхват під пахвами)', key: 'chest' },
    { pattern: 'ширина в грудях (напівобхват під пахвами)', key: 'chest' },
    { pattern: 'ширина (полуобхват груди)', key: 'chest' },
    { pattern: 'ширина (полуобхват грудей)', key: 'chest' },
    { pattern: 'напівобхват під пахвами', key: 'chest' },
    { pattern: 'напів обхват під пахвами', key: 'chest' },
    { pattern: 'пів обхват під пахвами', key: 'chest' },
    { pattern: 'полуобхват грудей', key: 'chest' },
    { pattern: 'полуобхват груди', key: 'chest' },
    { pattern: 'полу обхват груди', key: 'chest' },
    { pattern: 'пол обхват груди', key: 'chest' },
    { pattern: 'півобхват грудей', key: 'chest' },
    { pattern: 'пів обхват грудей', key: 'chest' },
    { pattern: 'напівобхват грудей', key: 'chest' },
    { pattern: 'напів обхват грудей', key: 'chest' },
    { pattern: 'обхват у грудях', key: 'chest_circumference' },
    { pattern: 'обхват в грудях', key: 'chest_circumference' },
    { pattern: 'обхват в груди', key: 'chest_circumference' },
    { pattern: 'обхват грудей', key: 'chest_circumference' },
    { pattern: 'обхват груди', key: 'chest_circumference' },
    { pattern: 'обхват груді', key: 'chest_circumference' },
    { pattern: "об'єм грудей", key: 'chest_circumference' },
    { pattern: 'об’єм грудей', key: 'chest_circumference' },
    { pattern: 'обєм грудей', key: 'chest_circumference' },
    { pattern: 'объем груди', key: 'chest_circumference' },
    { pattern: 'обьем груди', key: 'chest_circumference' },
    { pattern: 'chest circumference', key: 'chest_circumference' },
    { pattern: 'bust circumference', key: 'chest_circumference' },
    { pattern: 'груди (півобхват)', key: 'chest' },
    { pattern: 'груди (полуобхват)', key: 'chest' },
    { pattern: 'грудь (полуобхват)', key: 'chest' },
    { pattern: 'ширина по пахвах', key: 'chest' },
    { pattern: 'ширина в грудях', key: 'chest' },
    { pattern: 'грудь( пол обхват)', key: 'chest' },
    { pattern: 'грудь (пол обхват)', key: 'chest' },
    { pattern: 'груди повністю', key: 'chest_circumference' },
    { pattern: 'грудь полностью', key: 'chest_circumference' },
    { pattern: 'pit to pit', key: 'chest' },

    // Shoulders
    { pattern: 'плечи(пол обхват)', key: 'shoulders' },
    { pattern: 'плечи (пол обхват)', key: 'shoulders' },
    { pattern: 'плечи полуобхват', key: 'shoulders' },
    { pattern: 'плечі напівобхват', key: 'shoulders' },
    { pattern: 'ширина плечей', key: 'shoulders' },
    { pattern: 'ширина плеч', key: 'shoulders' },

    // Hips & hips circumference
    { pattern: 'обхват стегон', key: 'hips_circumference' },
    { pattern: 'обхват бёдер', key: 'hips_circumference' },
    { pattern: 'обхват бедер', key: 'hips_circumference' },
    { pattern: "об'єм стегон", key: 'hips_circumference' },
    { pattern: 'об’єм стегон', key: 'hips_circumference' },
    { pattern: 'обєм стегон', key: 'hips_circumference' },
    { pattern: 'объем бёдер', key: 'hips_circumference' },
    { pattern: 'объем бедер', key: 'hips_circumference' },
    { pattern: 'обьем бёдер', key: 'hips_circumference' },
    { pattern: 'обьем бедер', key: 'hips_circumference' },
    { pattern: 'hips circumference', key: 'hips_circumference' },
    { pattern: 'полуобхват бёдер', key: 'hips' },
    { pattern: 'полуобхват бедер', key: 'hips' },
    { pattern: 'полу обхват бедер', key: 'hips' },
    { pattern: 'пол обхват бедер', key: 'hips' },
    { pattern: 'напівобхват стегон', key: 'hips' },
    { pattern: 'напів обхват стегон', key: 'hips' },
    { pattern: 'півобхват стегон', key: 'hips' },
    { pattern: 'пів обхват стегон', key: 'hips' },
    { pattern: 'ширина в бёдрах', key: 'hips' },
    { pattern: 'ширина в бедрах', key: 'hips' },
    { pattern: 'ширина у стегнах', key: 'hips' },

    // Length
    { pattern: 'довжина по спинці', key: 'length' },
    { pattern: 'длина по спинке', key: 'length' },
    { pattern: 'довжина від плеча', key: 'length' },
    { pattern: 'длина от плеча', key: 'length' },
    { pattern: 'длина от пояса', key: 'length' },
    { pattern: 'довжина від пояса', key: 'length' },
    { pattern: 'длина до угла', key: 'length' },
    { pattern: 'общая длина', key: 'length' },
    { pattern: 'загальна довжина', key: 'length' },
    { pattern: 'довжина куртки', key: 'length' },
    { pattern: 'длина куртки', key: 'length' },
    { pattern: 'довжина виробу', key: 'length' },
    { pattern: 'длина изделия', key: 'length' },

    // Inseam, elastic, wrist, neckline, generic width
    { pattern: 'по внутреннему шву', key: 'inseam' },
    { pattern: 'по внутрішньому шву', key: 'inseam' },
    { pattern: 'внутренний шов', key: 'inseam' },
    { pattern: 'внутрішній крок', key: 'inseam' },
    { pattern: 'внутрішній шов', key: 'inseam' },
    { pattern: 'кроковий шов', key: 'inseam' },
    { pattern: 'шаговый шов', key: 'inseam' },
    { pattern: 'обхват запястья', key: 'wrist' },
    { pattern: "обхват зап'ястя", key: 'wrist' },
    { pattern: 'ширина полуобхват', key: 'width' },
    { pattern: 'ширина напівобхват', key: 'width' },
    { pattern: 'ширина резинки', key: 'elastic_width' },
    { pattern: 'ширина вирізу', key: 'neck_width' },
    { pattern: 'ширина выреза', key: 'neck_width' },

    // Single-word terms
    { pattern: 'полупояс', key: 'half_waist' },
    { pattern: 'напівпояс', key: 'half_waist' },
    { pattern: 'полуобхват', key: 'half_measure' },
    { pattern: 'полу обхват', key: 'half_measure' },
    { pattern: 'пол обхват', key: 'half_measure' },
    { pattern: 'напівобхват', key: 'half_measure' },
    { pattern: 'напів обхват', key: 'half_measure' },
    { pattern: 'півобхват', key: 'half_measure' },
    { pattern: 'пів обхват', key: 'half_measure' },
    { pattern: 'посадка', key: 'rise' },
    { pattern: 'rise', key: 'rise' },
    { pattern: 'half waist', key: 'half_waist' },
    { pattern: 'shoulders', key: 'shoulders' },
    { pattern: 'длинна', key: 'length' },
    { pattern: 'довжина', key: 'length' },
    { pattern: 'дожвина', key: 'length' },
    { pattern: 'длина', key: 'length' },
    { pattern: 'length', key: 'length' },
    { pattern: 'ширина', key: 'width' },
    { pattern: 'width', key: 'width' },
    { pattern: 'рукав', key: 'sleeve' },
    { pattern: 'sleeve', key: 'sleeve' },
    { pattern: 'плечи', key: 'shoulders' },
    { pattern: 'плечі', key: 'shoulders' },
    { pattern: 'талия', key: 'waist' },
    { pattern: 'талія', key: 'waist' },
    { pattern: 'waist', key: 'waist' },
    { pattern: 'пояс', key: 'half_waist' },
    { pattern: 'грудь', key: 'chest' },
    { pattern: 'груди', key: 'chest' },
    { pattern: 'chest', key: 'chest' },
    { pattern: 'пог', key: 'chest' },
    { pattern: 'бёдра', key: 'hips' },
    { pattern: 'бедра', key: 'hips' },
    { pattern: 'стегна', key: 'hips' },
    { pattern: 'hips', key: 'hips' },
    { pattern: 'ляжка', key: 'thigh' },
    { pattern: 'ляшка', key: 'thigh' },
    { pattern: 'ляха', key: 'thigh' },
    { pattern: 'стегно', key: 'thigh' },
    { pattern: 'бедро', key: 'thigh' },
    { pattern: 'thigh', key: 'thigh' },
    { pattern: 'колено', key: 'knee' },
    { pattern: 'коліно', key: 'knee' },
    { pattern: 'knee', key: 'knee' },
    { pattern: 'выход', key: 'leg_opening' },
    { pattern: 'вихід', key: 'leg_opening' },
    { pattern: 'шаговый', key: 'inseam' },
    { pattern: 'кроковий', key: 'inseam' },
    { pattern: 'крок', key: 'inseam' },
    { pattern: 'inseam', key: 'inseam' },
    { pattern: 'стелька', key: 'insole' },
    { pattern: 'устілка', key: 'insole' },
    { pattern: 'insole', key: 'insole' },
    { pattern: 'запястье', key: 'wrist' },
    { pattern: 'wrist', key: 'wrist' },
    { pattern: 'высота', key: 'height' },
    { pattern: 'висота', key: 'height' },
    { pattern: 'height', key: 'height' }
];

/** @type {Record<string, string>} */
export const DEFAULT_PRODUCT_MEAS_LABELS = {
    measurements_title: 'ЗАМЕРЫ:',
    meas_cm: 'см',
    meas_length: 'Длина',
    meas_width: 'Ширина',
    meas_chest: 'Грудь',
    meas_chest_circumference: 'Обхват груди',
    meas_shoulders: 'Плечи',
    meas_sleeve: 'Рукав',
    meas_waist: 'Талия',
    meas_waist_circumference: 'Обхват талии',
    meas_half_waist: 'Полупояс',
    meas_hips: 'Бёдра',
    meas_hips_circumference: 'Обхват бёдер',
    meas_thigh: 'Бедро (ляжка)',
    meas_knee: 'Колено',
    meas_leg_opening: 'Выход штанины',
    meas_inseam: 'Шаговый шов',
    meas_insole: 'Стелька',
    meas_elastic_width: 'Ширина резинки',
    meas_neck_width: 'Ширина выреза',
    meas_half_measure: 'Полуобхват',
    meas_rise: 'Посадка',
    meas_wrist: 'Запястье',
    meas_height: 'Высота',
    meas_zip_length: 'Длина замка',
    meas_qual_from_shoulder: 'от плеча',
    meas_qual_from_seam: 'от шва',
    meas_qual_from_neck: 'от горла'
};

export const MEASUREMENT_NOTE_TRANSLATIONS = [
    {
        pattern: /(?:тро[шх][ки]?\s*тягнет[ьс]+я|немного\s*тянет[ьс]+я|чуть\s*тянет[ьс]+я|тягнет[ьс]+я|тянет[ьс]+я|стрейч|stretch)/i,
        ru: 'тянется',
        ua: 'тягнеться',
        en: 'stretches'
    },
    {
        pattern: /(?:в\s*натя[гж][ку]?|натягнуто)/i,
        ru: 'в натяг',
        ua: 'в натяг',
        en: 'stretched'
    },
    {
        pattern: /(?:на\s*резин[кц][еі])/i,
        ru: 'на резинке',
        ua: 'на резинці',
        en: 'elastic'
    },
    {
        pattern: /(?:без\s*натя[гж][ку]?|в[іе]льно|свободно)/i,
        ru: 'без натяжки',
        ua: 'без натягу',
        en: 'relaxed'
    },
    {
        pattern: /(?:максимум|макс\.?)/i,
        ru: 'макс.',
        ua: 'макс.',
        en: 'max'
    }
];

export const MEASUREMENT_LABEL_TRANSLATIONS = [
    {
        pattern: /(?:(?:довжина|длин+а)\s+р[ууы]кав[аеу]?(?:\s*(?:від|от)?\s*плеч[аея])?|р[ууы]кав[аеу]?\s*(?:від|от)?\s*плеч[аея])/i,
        ru: 'Рукав от плеча',
        ua: 'Рукав від плеча',
        en: 'Sleeve from shoulder'
    },
    {
        pattern: /(?:(?:довжина|длин+а)\s+р[ууы]кав[аеу]?(?:\s*(?:від|от)?\s*(?:ши[їи]|горл[ае]|ворот[ае]|комір[ае])|р[ууы]кав[аеу]?\s*(?:від|от)?\s*(?:ши[їи]|горл[ае]|ворот[ае]|комір[ае])))/i,
        ru: 'Рукав от шеи',
        ua: 'Рукав від шиї',
        en: 'Sleeve from neck'
    },
    {
        pattern: /(?:(?:довжина|длин+а)\s+р[ууы]кав[аеу]?)/i,
        ru: 'Длина рукава',
        ua: 'Довжина рукава',
        en: 'Sleeve length'
    },
    {
        pattern: /(?:(?:довжина|длин+а)\s*(?:по\s*спин[іе]|спин[иы]))/i,
        ru: 'Длина по спине',
        ua: 'Довжина по спині',
        en: 'Back length'
    },
    {
        pattern: /(?:(?:довжина|длин+а)\s*замк[аи])/i,
        ru: 'Длина замка',
        ua: 'Довжина замка',
        en: 'Zipper length'
    },
    {
        pattern: /(?:(?:довжина|длин+а)\s*штанин[иы])/i,
        ru: 'Длина штанины',
        ua: 'Довжина штанини',
        en: 'Leg length'
    },
    {
        pattern: /(?:вихід\s*штанин[иы]|выход\s*штанин[ыи]|вихід|выход|низ\s*штанин[ыи])/i,
        ru: 'Выход штанины',
        ua: 'Вихід штанини',
        en: 'Leg opening'
    },
    {
        pattern: /(?:полуобхват\s*груд[еиейяі]|напівобхват\s*груд[еиейяі]|пог(?![а-яёa-zієїґ]))/i,
        ru: 'Полуобхват груди',
        ua: 'Напівобхват грудей',
        en: 'Chest (pit-to-pit)'
    },
    {
        pattern: /(?:полуобхват\s*тал[иі][їие]|напівобхват\s*тал[иі][їие]|пот(?![а-яёa-zієїґ]))/i,
        ru: 'Полуобхват талии',
        ua: 'Напівобхват талії',
        en: 'Waist width'
    },
    {
        pattern: /(?:полуобхват\s*(?:бедер|стегон)|напівобхват\s*(?:бедер|стегон)|поб(?![а-яёa-zієїґ]))/i,
        ru: 'Полуобхват бедер',
        ua: 'Напівобхват стегон',
        en: 'Hips width'
    },
    {
        pattern: /(?:(?:обхват|об['’]?єм|об[ъь]ем)\s*(?:[ув]\s*)?груд[еиейяі]+|(?:chest|bust)\s*circumference)/i,
        ru: 'Обхват груди',
        ua: 'Обхват грудей',
        en: 'Chest circumference'
    },
    {
        pattern: /(?:(?:обхват|об['’]?єм|об[ъь]ем)\s*(?:тал[иі][їие]+|пояс[ау]?)|waist\s*circumference)/i,
        ru: 'Обхват талии',
        ua: 'Обхват талії',
        en: 'Waist circumference'
    },
    {
        pattern: /(?:(?:обхват|об['’]?єм|об[ъь]ем)\s*(?:б[её]дер|стегон)|hips\s*circumference)/i,
        ru: 'Обхват бёдер',
        ua: 'Обхват стегон',
        en: 'Hips circumference'
    },
    {
        pattern: /(?:шагов(?:ый|ий)\s*шов|кроков(?:ий|ый)\s*шов|внутр[іе]шн[іий]{2}\s*шов|внутренн[ий]{2}\s*шов|шагов(?:ый|ий)|кроков(?:ий|ый)|шаг(?![а-яёa-zієїґ]))/i,
        ru: 'Шаговый шов',
        ua: 'Кроковий шов',
        en: 'Inseam'
    },
    {
        pattern: /(?:(?:от\s*плеча\s*до\s*)?подмышк[иае]|(?:від\s*плеча\s*до\s*)?підмишк[иае]|пахи|подмыхи|підмихами|пах(?![а-яёa-zієїґ]))/i,
        ru: 'Подмышки',
        ua: 'Підмишки',
        en: 'Pit to pit'
    },
    {
        pattern: /(?:(?:загальн[ао]|общ[ая]|полн[ая])\s+(?:довжина|длин+а)|довжина|длин+а)/i,
        ru: 'Длина',
        ua: 'Довжина',
        en: 'Length'
    },
    {
        pattern: /(?:плеч[иіея]?)/i,
        ru: 'Плечи',
        ua: 'Плечі',
        en: 'Shoulders'
    },
    {
        pattern: /(?:груд[иіеяь])/i,
        ru: 'Грудь',
        ua: 'Груди',
        en: 'Chest'
    },
    {
        pattern: /(?:р[ууы]кав[аеу]?)/i,
        ru: 'Рукав',
        ua: 'Рукав',
        en: 'Sleeve'
    },
    {
        pattern: /(?:(?:по\s*)?тал[иі][яеєїі])/i,
        ru: 'Талия',
        ua: 'Талія',
        en: 'Waist'
    },
    {
        pattern: /(?:полупояс|напівпояс|півпояс)/i,
        ru: 'Полупояс',
        ua: 'Півпояс',
        en: 'Half waist'
    },
    {
        pattern: /(?:(?:по\s*)?пояс[ау]?)/i,
        ru: 'Пояс',
        ua: 'Пояс',
        en: 'Waistband'
    },
    {
        pattern: /(?:зап['’]?[яє]ст[ья][яь]?|wrist)/i,
        ru: 'Обхват запястья',
        ua: 'Обхват зап’ястя',
        en: 'Wrist'
    },
    {
        pattern: /(?:полуобхват|напівобхват)/i,
        ru: 'Полуобхват',
        ua: 'Напівобхват',
        en: 'Half circumference'
    },
    {
        pattern: /(?:ляха|ляжк[аи]|ляшк[аи])/i,
        ru: 'Ляжка',
        ua: 'Стегно',
        en: 'Thigh'
    },
    {
        pattern: /(?:колен[оа]|колін[оа])/i,
        ru: 'Колено',
        ua: 'Коліно',
        en: 'Knee'
    },
    {
        pattern: /(?:стегн[ао]|бедр[ао])/i,
        ru: 'Бедра',
        ua: 'Стегна',
        en: 'Hips'
    },
    {
        pattern: /(?:штанин[аы])/i,
        ru: 'Штанина',
        ua: 'Штанина',
        en: 'Leg length'
    },
    {
        pattern: /(?:посадк[аи])/i,
        ru: 'Посадка',
        ua: 'Посадка',
        en: 'Rise'
    },
    {
        pattern: /(?:устілк[аи]|стельк[аи])/i,
        ru: 'Стелька',
        ua: 'Устілка',
        en: 'Insole'
    },
    {
        pattern: /(?:висот[аы]|высот[аы])/i,
        ru: 'Высота',
        ua: 'Висота',
        en: 'Height'
    },
    {
        pattern: /(?:ширин[аы])/i,
        ru: 'Ширина',
        ua: 'Ширина',
        en: 'Width'
    },
    {
        pattern: /(?:замок|блискавк[аи])/i,
        ru: 'Замок',
        ua: 'Замок',
        en: 'Zipper'
    },
    {
        pattern: /(?:комір[ае]?|воротник[ае]?|ворот[ае]?)/i,
        ru: 'Воротник',
        ua: 'Комір',
        en: 'Collar'
    },
    {
        pattern: /(?:манжет[аы]?)/i,
        ru: 'Манжет',
        ua: 'Манжет',
        en: 'Cuff'
    },
    {
        pattern: /(?:низ(?![а-яёa-zієїґ]))/i,
        ru: 'Низ',
        ua: 'Низ',
        en: 'Bottom'
    },
    {
        pattern: /(?:глубин[аы]|глибин[аи])/i,
        ru: 'Глубина',
        ua: 'Глибина',
        en: 'Depth'
    }
];

const WORD_CHAR_CLASS = 'а-яА-ЯёЁіІїЇєЄґҐa-zA-Z0-9_';
const TERMS_ALTERNATION = MEASUREMENT_PATTERNS.map((p) => escapeRegExp(p.pattern)).join('|');
const PATTERN_LOOKUP = new Map(MEASUREMENT_PATTERNS.map((p) => [p.pattern, p]));

const MEASUREMENT_LINE_RE = new RegExp(
    // Пояснение в скобках перед числом допускается: «полуобхват талии (по поясу): 48», «(выход) — 24».
    // Значение может быть диапазоном: «длинна 55-56» (группа 4 — верхняя граница).
    `(^|[^${WORD_CHAR_CLASS}])(${TERMS_ALTERNATION})(?:\\s*\\([^()\\d]{1,30}\\))?(?:[\\s:=\\u2014\\u2013\\-~≈•]+)?(\\d{1,3}(?:[.,]\\d{1,2})?)(?:\\s*[-–—]\\s*(\\d{1,3}(?:[.,]\\d{1,2})?))?(?:\\s*(?:см|cm)(?![${WORD_CHAR_CLASS}]))?`,
    'gi'
);
const INSOLE_PREFIX_RE = new RegExp(
    `(^|[^${WORD_CHAR_CLASS}])(\\d{1,2}(?:[.,]\\d{1,2})?)\\s*(?:см|cm)?\\s+(стелька|устілка|insole)(?![${WORD_CHAR_CLASS}])`,
    'gi'
);

/**
 * Normalizes invisible bidi/zero-width Unicode marks commonly inserted by mobile keyboards/messengers.
 * @param {string} raw
 * @returns {string}
 */
export function normalizeMeasurementSourceText(raw) {
    return String(raw || '')
        .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '')
        .replace(/\u00A0/g, ' ')
        .replace(/\s*\[ТОРГ:?[^\]]*\]/gi, '')
        .trim();
}

/** @param {string} rawNote @param {'ua'|'ru'|'en'} lang */
export function formatMeasurementNote(rawNote, lang) {
    if (!rawNote) return '';
    const cleaned = rawNote.trim();
    for (const rule of MEASUREMENT_NOTE_TRANSLATIONS) {
        if (rule.pattern.test(cleaned)) {
            const tr = rule[lang] || rule.ru;
            return ` (${tr})`;
        }
    }
    if (lang === 'en' && /[а-яёієїґ]/i.test(cleaned)) {
        return '';
    }
    return ` (${cleaned})`;
}

/** @param {string} rawLabel @param {'ua'|'ru'|'en'} lang */
export function translateMeasurementLabel(rawLabel, lang) {
    for (const rule of MEASUREMENT_LABEL_TRANSLATIONS) {
        if (rule.pattern.test(rawLabel)) {
            return rule[lang] || rule.ru || rawLabel;
        }
    }
    return rawLabel.charAt(0).toUpperCase() + rawLabel.slice(1);
}

/**
 * Нормализует единицы измерения в строке замера (`см` / `мм`).
 * @param {string} str
 * @returns {string}
 */
export function normalizeMeasurementUnits(str) {
    if (!str) return '';
    const s = str.trim()
        .replace(/^[\-\–—\•\*\:\s]+/, '')
        .replace(/[\.\,\;\:\s]+$/, '')
        .trim();

    if (/(\d+(?:[\.,]\d+)?)\s*(?:см|cm|с|c)\.?(?![а-яёa-zієїґ])/i.test(s)) {
        return s.replace(/(\d+(?:[\.,]\d+)?)\s*(?:см|cm|с|c)\.?(?![а-яёa-zієїґ])/gi, '$1 см');
    }
    if (/(\d+(?:[\.,]\d+)?)\s*(?:мм|mm)\.?(?![а-яёa-zієїґ])/i.test(s)) {
        return s.replace(/(\d+(?:[\.,]\d+)?)\s*(?:мм|mm)\.?(?![а-яёa-zієїґ])/gi, '$1 мм');
    }
    if (/(\d+(?:[\.,]\d+)?)$/.test(s)) {
        return s.replace(/(\d+(?:[\.,]\d+)?)$/, '$1 см');
    }
    if (/^(\d+(?:[\.,]\d+)?)\s+([а-яёa-z].*)$/i.test(s)) {
        return s.replace(/^(\d+(?:[\.,]\d+)?)\s+([а-яёa-z].*)$/i, '$1 см $2');
    }
    return s.replace(/(\d+(?:[\.,]\d+)?)/, '$1 см');
}

/**
 * В английском дробная часть через точку: «19,5» → «19.5».
 * @param {string} num
 * @param {'ua'|'ru'|'en'} lang
 */
function localizeDecimal(num, lang) {
    return lang === 'en' ? num.replace(/(\d),(\d)/g, '$1.$2') : num;
}

/**
 * Форматирует и переводит отдельную строку замера.
 * @param {string} str
 * @param {'ua'|'ru'|'en'} lang
 * @returns {string}
 */
export function formatMeasurementLine(str, lang) {
    if (!str) return '';
    let s = str.trim().replace(/^[\-\–—\•\*\:\s]+/, '').replace(/[\.\,\;\:\s]+$/, '').trim();
    if (!s) return '';

    let noteText = '';
    const noteMatch = s.match(/\s*[\(\[]([^\)\]]+)[\)\]]?\s*$/);
    if (noteMatch) {
        noteText = noteMatch[1].trim();
        s = s.slice(0, noteMatch.index).trim();
    }
    // Без числа это не замер, а фраза из описания («але в житті це майже непомітно»)
    if (!/\d/.test(s)) return '';

    const formattedNote = formatMeasurementNote(noteText, lang);
    const unit = lang === 'en' ? 'cm' : 'см';

    // «Талия38» — число может идти вплотную к названию
    // Значение может быть диапазоном: «длинна 55-56»
    const match = s.match(/^(.*?[^\d\s\-–—:.,])(?:[\s\-–—:]*)(\d+(?:[\.,]\d+)?(?:\s*[-–—]\s*\d+(?:[\.,]\d+)?)?\s*(?:см|cm|с|c|мм|mm)?)\s*$/i);
    if (match) {
        const rawLabel = match[1].trim().replace(/^[\-\–—\•\*\s]+/, '').trim();
        const numMatch = match[2].match(/(\d+(?:[\.,]\d+)?)(?:\s*[-–—]\s*(\d+(?:[\.,]\d+)?))?/);
        const num = numMatch ? (numMatch[2] ? `${numMatch[1]}–${numMatch[2]}` : numMatch[1]) : match[2].trim();
        const translatedLabel = translateMeasurementLabel(rawLabel, lang);
        return `${translatedLabel} ${localizeDecimal(num, lang)} ${unit}${formattedNote}`;
    }

    const matchReverse = s.match(/^(\d+(?:[\.,]\d+)?\s*(?:см|cm|с|c|мм|mm)?)\s+(.*?)$/i);
    if (matchReverse) {
        const numMatch = matchReverse[1].match(/(\d+(?:[\.,]\d+)?)/);
        const num = numMatch ? numMatch[1] : matchReverse[1].trim();
        const rawLabel = matchReverse[2].trim();
        const translatedLabel = translateMeasurementLabel(rawLabel, lang);
        return `${translatedLabel} ${localizeDecimal(num, lang)} ${unit}${formattedNote}`;
    }

    let normalized = normalizeMeasurementUnits(s);
    if (lang === 'en') {
        // Только единицы после числа: иначе «с» внутри слов превращалось в «cm»
        normalized = normalized.replace(/(\d)\s*(?:см|с)\.?(?![а-яёa-zієїґ])/gi, '$1 cm');
    }
    return `${normalized}${formattedNote}`;
}

/** @param {string} key @param {any} value */
function setBoundedCache(key, value) {
    if (_measurementParseCache.size >= MEASUREMENT_CACHE_LIMIT) {
        const firstKey = _measurementParseCache.keys().next().value;
        _measurementParseCache.delete(firstKey);
    }
    _measurementParseCache.set(key, value);
}

/**
 * Parses canonical measurement pairs from raw product description and returns
 * normalized measurement objects plus the cleaned narrative text.
 * @param {string} rawDescription
 * @returns {{ measurements: Array<{ key: string, qualifier: string|null, value: string }>, cleanText: string }}
 */
export function parseCanonicalMeasurements(rawDescription) {
    const source = normalizeMeasurementSourceText(rawDescription);
    if (!source) return { measurements: [], cleanText: '' };

    const cached = _measurementParseCache.get(source);
    if (cached) return cached;

    const found = [];
    const matchedSpans = [];
    MEASUREMENT_LINE_RE.lastIndex = 0;

    let match;
    while ((match = MEASUREMENT_LINE_RE.exec(source)) !== null) {
        const prefix = match[1] || '';
        const termRaw = match[2];
        const valueRaw = match[3];
        let startIdx = match.index + prefix.length;
        if (prefix === '-' && startIdx >= 2 && source.slice(startIdx - 2, startIdx) === '--') {
            startIdx -= 2;
        } else if (prefix === '-' && startIdx >= 1) {
            startIdx -= 1;
        }
        const endIdx = match.index + match[0].length;

        const afterTail = source.slice(endIdx, endIdx + 12).toLowerCase();
        if (/^\s*\/\s*\d/.test(afterTail) || /^\s*(?:грн|uah|\$|€|р\.|год|року)/.test(afterTail)) {
            continue;
        }

        const numVal = Number.parseFloat(valueRaw.replace(',', '.'));
        if (!Number.isFinite(numVal) || numVal <= 0 || numVal > 350) {
            continue;
        }

        const entry = PATTERN_LOOKUP.get(termRaw.toLowerCase());
        if (!entry) continue;

        // Диапазон «55-56» показываем целиком, если верхняя граница правдоподобна
        const rangeTo = match[4] ? Number.parseFloat(match[4].replace(',', '.')) : NaN;
        const value = Number.isFinite(rangeTo) && rangeTo > numVal && rangeTo <= 350
            ? `${valueRaw.replace(',', '.')}–${match[4].replace(',', '.')}`
            : valueRaw.replace(',', '.');
        found.push({
            key: entry.key,
            qualifier: entry.qualifier || null,
            value
        });
        matchedSpans.push([startIdx, endIdx]);
    }

    if (!found.some((m) => m.key === 'insole')) {
        INSOLE_PREFIX_RE.lastIndex = 0;
        let inMatch;
        while ((inMatch = INSOLE_PREFIX_RE.exec(source)) !== null) {
            const prefix = inMatch[1] || '';
            const val = Number.parseFloat(inMatch[2].replace(',', '.'));
            if (Number.isFinite(val) && val >= 15 && val <= 36) {
                found.push({ key: 'insole', qualifier: null, value: inMatch[2].replace(',', '.') });
                matchedSpans.push([inMatch.index + prefix.length, inMatch.index + inMatch[0].length]);
            }
        }
    }

    const hasExplicitHeader = /(?:^|[\s.])(?:основные\s+замеры|основні\s+заміри|замеры|заміри|measurements)\s*(?::|\r?\n|$)/i.test(source);
    const hasInsoleOnly = found.length === 1 && found[0].key === 'insole';
    if (found.length < 2 && !hasInsoleOnly && !(found.length === 1 && hasExplicitHeader)) {
        const result = { measurements: [], cleanText: source };
        setBoundedCache(source, result);
        return result;
    }

    const sortedSpans = typeof matchedSpans.toSorted === 'function'
        ? matchedSpans.toSorted((a, b) => a[0] - b[0])
        : [...matchedSpans].sort((a, b) => a[0] - b[0]);
    let rebuilt = '';
    let cursor = 0;
    for (const [s, e] of sortedSpans) {
        if (s < cursor) continue;
        rebuilt += source.slice(cursor, s);
        cursor = e;
    }
    rebuilt += source.slice(cursor);

    const cleanText = rebuilt
        .replace(/(?:основные\s+замеры|основні\s+заміри|замеры|заміри|measurements)\s*:?[ \t]*(?=\r?\n|$)/gi, '')
        .replace(/(?:основные\s+замеры|основні\s+заміри|замеры|заміри|measurements)\s*:\s*/gi, '')
        .replace(/\(\s*[,;—–\-•·\s]*\)/g, '')
        .replace(/[ \t]*[•·]+(?=[ \t]*(?:\r?\n|$|[•·]))/g, '')
        .replace(/[ \t]*[,;—–\-]+(?=[ \t]*(?:\r?\n|$|\.|,))/g, '')
        .replace(/^\s*[,;—–\-•·]+\s*/gm, '')
        .replace(/([.!?])[ \t]*,+(?:[ \t]*[.,])*|[ \t]*,+[ \t]*(?=\r?\n|$)/g, '$1')
        .replace(/\s+[.,]+(?=\r?\n|$)/g, '')
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/(?:[ \t]*\r?\n){3,}/g, '\n\n')
        .trim();

    const result = { measurements: found, cleanText };
    setBoundedCache(source, result);
    return result;
}
