// @ts-check
// ==========================================
// NISHA PRODUCT MEASUREMENTS TABLE RENDERER (delegates parsing to measurements-core.js)
// ==========================================

import {
    DEFAULT_PRODUCT_MEAS_LABELS,
    parseCanonicalMeasurements
} from '../core/measurements-core.js';

/** @param {string} key */
const _t = (key) => {
    const def = DEFAULT_PRODUCT_MEAS_LABELS[key] || key;
    if (typeof i18next !== 'undefined' && typeof i18next.t === 'function') {
        return i18next.t(`product.${key}`, { defaultValue: def });
    }
    return def;
};

/**
 * Parses measurement pairs from a raw product description string and returns
 * normalized measurement objects plus the remaining narrative description.
 * @param {string} rawDescription
 * @returns {{ measurements: Array<{ key: string, qualifier: string|null, value: string }>, cleanText: string }}
 */
export function parseItemMeasurements(rawDescription) {
    return parseCanonicalMeasurements(rawDescription);
}

/**
 * Renders Variant B receipt-style dotted measurement table HTML with full `data-i18n`
 * attributes so language switches update every label immediately.
 * @param {Array<{ key: string, qualifier: string|null, value: string }>} measurements
 * @param {(str: string) => string} escapeFn
 * @returns {string}
 */
export function renderMeasurementsTableHtml(measurements, escapeFn) {
    if (!Array.isArray(measurements) || measurements.length === 0) return '';
    const esc = typeof escapeFn === 'function' ? escapeFn : (/** @type {any} */ s) => String(s ?? '');

    const titleText = _t('measurements_title');
    const unitText = _t('meas_cm');

    const rowsHtml = measurements.map((m) => {
        const labelKey = `meas_${m.key}`;
        const labelText = _t(labelKey);
        const qualHtml = m.qualifier
            ? ` (<span class="product-measurement-qual" data-i18n="product.meas_qual_${esc(m.qualifier)}">${esc(_t(`meas_qual_${m.qualifier}`))}</span>)`
            : '';

        return `
            <div class="product-measurement-row">
                <span class="product-measurement-label"><span data-i18n="product.${esc(labelKey)}">${esc(labelText)}</span>${qualHtml}</span>
                <span class="product-measurement-dots" aria-hidden="true"></span>
                <span class="product-measurement-value">${esc(m.value)} <span data-i18n="product.meas_cm">${esc(unitText)}</span></span>
            </div>
        `;
    }).join('');

    return `
        <div class="product-measurements-box">
            <div class="product-measurements-title" data-i18n="product.measurements_title">${esc(titleText)}</div>
            <div class="product-measurements-list">
                ${rowsHtml}
            </div>
        </div>
    `;
}
