import { describe, it, expect, vi, afterEach } from 'vitest';
import { reportSilentError } from '../js/core/report-error.js';

describe('reportSilentError: swallowed errors stay visible in Sentry', () => {
    afterEach(() => {
        delete globalThis.captureWarning;
        vi.restoreAllMocks();
    });

    it('forwards the error and context to captureWarning when telemetry is loaded', () => {
        globalThis.captureWarning = vi.fn();
        const err = new Error('np down');
        reportSilentError(err, { action: 'checkout_np_city_ref' });
        expect(globalThis.captureWarning).toHaveBeenCalledWith(err, { action: 'checkout_np_city_ref' });
    });

    it('falls back to console.debug before telemetry is loaded', () => {
        const debug = vi.spyOn(console, 'debug').mockImplementation(() => {});
        reportSilentError(new Error('early'), { action: 'x' });
        expect(debug).toHaveBeenCalledTimes(1);
    });

    it('never throws, even if the reporter itself fails', () => {
        globalThis.captureWarning = () => {
            throw new Error('reporter broken');
        };
        expect(() => reportSilentError(new Error('boom'))).not.toThrow();
    });

    it('ignores empty errors', () => {
        globalThis.captureWarning = vi.fn();
        reportSilentError(null);
        expect(globalThis.captureWarning).not.toHaveBeenCalled();
    });
});
