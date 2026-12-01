import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const mockHeicTo = vi.fn();
vi.mock('heic-to/csp', () => ({
    heicTo: mockHeicTo,
    isHeic: vi.fn(async () => true)
}));

describe('idb v8 & lazy CSP-safe heic-to integration', () => {
    const rootDir = resolve(import.meta.dirname, '..');

    beforeEach(() => {
        mockHeicTo.mockReset();
    });

    it('uses official idb openDB in helpers-storage-idb.js with upgrade/blocked/blocking/terminated lifecycle', () => {
        const idbSrc = readFileSync(resolve(rootDir, 'js/core/helpers-storage-idb.js'), 'utf8');
        expect(idbSrc).toContain("import { openDB } from 'idb'");
        expect(idbSrc).toContain('openDB(DB_NAME, 1,');
        expect(idbSrc).toContain('for await (const cursor of tx.store)');
        expect(idbSrc).toContain('terminated()');
    });

    it('isolates heic-to/csp into a dedicated lazy feature-heic chunk without unsafe-eval', () => {
        const viteCfg = readFileSync(resolve(rootDir, 'vite.config.mjs'), 'utf8');
        const dropImgSrc = readFileSync(resolve(rootDir, 'js/drop/drop-images.js'), 'utf8');

        expect(viteCfg).toContain("if (id.includes('heic-to')) return 'feature-heic';");
        expect(dropImgSrc).toContain("import('heic-to/csp')");
        expect(dropImgSrc).not.toContain("from 'heic-to'");
    });

    it('detects iPhone HEIC/HEIF files accurately via MIME type or filename extension', async () => {
        const { isHeicFile } = await import('../js/drop/drop-images.js');

        expect(isHeicFile(new File(['a'], 'IMG_4021.HEIC', { type: '' }))).toBe(true);
        expect(isHeicFile(new File(['a'], 'photo.heif', { type: 'application/octet-stream' }))).toBe(true);
        expect(isHeicFile(new File(['a'], 'photo.bin', { type: 'image/heic' }))).toBe(true);
        expect(isHeicFile(new File(['a'], 'photo.bin', { type: 'image/heif-sequence' }))).toBe(true);
        expect(isHeicFile(new File(['a'], 'photo.jpg', { type: 'image/jpeg' }))).toBe(false);
        expect(isHeicFile(new File(['a'], 'photo.webp', { type: 'image/webp' }))).toBe(false);
        expect(isHeicFile(new File(['a'], 'clip.mp4', { type: 'video/mp4' }))).toBe(false);
    });

    it('lazily decodes HEIC via heic-to/csp when native OffscreenCanvas cannot decode it, and fails open on errors', async () => {
        const { compressImage, convertHeicFileToJpeg } = await import('../js/drop/drop-images.js');
        const fakeJpegBlob = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])], { type: 'image/jpeg' });
        mockHeicTo.mockResolvedValueOnce(fakeJpegBlob);

        const heicFile = new File([new Uint8Array([0, 0, 0, 24])], 'IMG_9999.HEIC', { type: 'image/heic' });
        const converted = await convertHeicFileToJpeg(heicFile, 5000);

        expect(mockHeicTo).toHaveBeenCalledTimes(1);
        expect(mockHeicTo).toHaveBeenCalledWith({
            blob: heicFile,
            type: 'image/jpeg',
            quality: 0.9
        });
        expect(converted).toBeInstanceOf(File);
        expect(converted?.name).toBe('IMG_9999.jpg');
        expect(converted?.type).toBe('image/jpeg');

        // Through compressImage: when createImageBitmap/OffscreenCanvas is unavailable, falls back to heic-to/csp
        mockHeicTo.mockResolvedValueOnce(fakeJpegBlob);
        const compressed = await compressImage(heicFile);
        expect(compressed.type).toBe('image/jpeg');
        expect(compressed.name).toBe('IMG_9999.jpg');

        // Fail-open when decoder rejects: returns original HEIC file cleanly without throwing
        mockHeicTo.mockRejectedValueOnce(new Error('Decoder failed'));
        const fallback = await compressImage(heicFile);
        expect(fallback).toBe(heicFile);
    });
});
