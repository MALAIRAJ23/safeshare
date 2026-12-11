import { describe, expect, it } from 'vitest';
import {
  clientPointToImagePoint,
  computeFittedDimensions,
  computePreviewBackingSize,
  hitTestRedactions,
  isMeaningfulSelection,
  MIN_BOX_SIZE,
  moveBoxClamped,
  normalizeImageRect,
  resizeBoxClamped,
} from '../coordinates';
import { INITIAL_REDACTION_STATE, redactionReducer } from '../../hooks/useRedactions';
import type { RedactionBox } from '../../types/safeshare';
import { buildExportFileName } from '../exporter';
import {
  detectFormatFromMagicBytes,
  FileValidationError,
  MAX_FILE_SIZE_BYTES,
  validateImageFile,
} from '../imageLoader';
import { mapQrCornersToImageRect } from '../qrMasker';

function makeFakeFile(
  bytes: number[],
  name: string,
  type: string,
  overrideSize?: number,
): File {
  const payload = new Uint8Array(bytes);
  const blob = new Blob([payload], { type });
  const file = new File([blob], name, { type });
  if (overrideSize !== undefined) {
    Object.defineProperty(file, 'size', { value: overrideSize });
  }
  return file;
}

describe('coordinates', () => {
  it('maps desktop and mobile viewport points accurately to image coordinates', () => {
    // 2000x1200 image rendered at 320x192 on mobile screen with offset
    const mobileRect = { left: 24, top: 140, width: 320, height: 192 };
    const center = clientPointToImagePoint(24 + 160, 140 + 96, mobileRect, 2000, 1200);
    expect(center).toEqual({ x: 1000, y: 600 });

    // Clamps outside canvas bounds
    const clamped = clientPointToImagePoint(5, 50, mobileRect, 2000, 1200);
    expect(clamped).toEqual({ x: 0, y: 0 });

    // 2000x1200 image rendered at 800x480 on desktop screen
    const desktopRect = { left: 100, top: 120, width: 800, height: 480 };
    const corner = clientPointToImagePoint(900, 600, desktopRect, 2000, 1200);
    expect(corner).toEqual({ x: 2000, y: 1200 });
  });

  it('normalizes reverse drags and validates meaningful selection thresholds', () => {
    const rect = normalizeImageRect({ x: 450.7, y: 310.2 }, { x: 120.3, y: 180.9 }, 1000, 600);
    expect(rect).toEqual({ x: 120, y: 180, width: 331, height: 131 });

    // Tiny accidental click (1px on screen) rejected
    expect(isMeaningfulSelection({ width: 3, height: 3 }, 320, 2000)).toBe(false);
    // Real drag on mobile accepted
    expect(isMeaningfulSelection({ width: 80, height: 40 }, 320, 2000)).toBe(true);
  });

  it('fits aspect ratios cleanly and bounds preview backing size', () => {
    expect(computeFittedDimensions(4000, 2500, 800, 600)).toEqual({ width: 800, height: 500 });
    expect(computeFittedDimensions(1000, 1600, 320, 400)).toEqual({ width: 250, height: 400 });

    const backing = computePreviewBackingSize(4000, 3000, 800, 600, 2);
    expect(backing).toEqual({ width: 1600, height: 1200 });

    const cappedBacking = computePreviewBackingSize(4000, 3000, 1400, 1050, 2);
    expect(cappedBacking).toEqual({ width: 2048, height: 1536 });
  });
});

describe('imageLoader validation', () => {
  it('detects magic bytes for JPEG, PNG, WebP, PDF, and HEIC', () => {
    expect(detectFormatFromMagicBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(
      detectFormatFromMagicBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    ).toBe('image/png');
    expect(
      detectFormatFromMagicBytes(
        new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]),
      ),
    ).toBe('image/webp');
    expect(
      detectFormatFromMagicBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37])),
    ).toBe('pdf');
    expect(
      detectFormatFromMagicBytes(
        new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]),
      ),
    ).toBe('heic');
  });

  it('returns clear validation errors for HEIC, PDF, unsupported formats, and >15 MB', async () => {
    const heicFile = makeFakeFile(
      [0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63],
      'aadhaar.heic',
      '',
    );
    await expect(validateImageFile(heicFile)).rejects.toMatchObject({
      name: 'FileValidationError',
      code: 'HEIC',
    });

    const pdfFile = makeFakeFile([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34], 'pan.pdf', 'application/pdf');
    await expect(validateImageFile(pdfFile)).rejects.toMatchObject({
      code: 'PDF',
    });

    const gifFile = makeFakeFile([0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 'id.gif', 'image/gif');
    await expect(validateImageFile(gifFile)).rejects.toMatchObject({
      code: 'UNSUPPORTED_TYPE',
    });

    const oversizedJpg = makeFakeFile(
      [0xff, 0xd8, 0xff, 0xe1],
      'huge.jpg',
      'image/jpeg',
      MAX_FILE_SIZE_BYTES + 1,
    );
    try {
      await validateImageFile(oversizedJpg);
      expect.unreachable('Should reject oversized file');
    } catch (err) {
      expect(err).toBeInstanceOf(FileValidationError);
      expect((err as FileValidationError).code).toBe('TOO_LARGE');
      expect((err as FileValidationError).message).toContain('15 MB');
    }

    const validPng = makeFakeFile(
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
      'dl.png',
      'image/png',
    );
    await expect(validateImageFile(validPng)).resolves.toBe('image/png');
  });
});

describe('exporter helpers', () => {
  it('builds sanitized export filenames', () => {
    expect(buildExportFileName('Aadhaar Front (2026).jpg', 'png')).toBe(
      'Aadhaar-Front-2026-safeshare.png',
    );
    expect(buildExportFileName('my.pan.card.webp', 'jpg')).toBe('my-pan-card-safeshare.jpg');
    expect(buildExportFileName('...', 'png')).toBe('safeshare-redacted.png');
  });
});

describe('qrMasker helpers', () => {
  it('maps 3x upscaled region QR corners back into padded image coordinates', () => {
    // 1024x722 image, bottom-right region sx=430, sy=274, sw=594, sh=448 upscaled 3x -> 1782x1344
    const rect = mapQrCornersToImageRect(
      [
        { x: 705, y: 759 },
        { x: 1116, y: 759 },
        { x: 1116, y: 1182 },
        { x: 705, y: 1182 },
      ],
      { sx: 430, sy: 274, sw: 594, sh: 448 },
      { width: 1782, height: 1344 },
      { width: 1024, height: 722 },
    );

    expect(rect).not.toBeNull();
    // Raw mapped box is x=[665..802], y=[527..668] (137x141), plus ~11px padding
    expect(rect!.x).toBeLessThan(665);
    expect(rect!.y).toBeLessThan(527);
    expect(rect!.x + rect!.width).toBeGreaterThan(802);
    expect(rect!.y + rect!.height).toBeGreaterThan(668);
  });
});

describe('box editing helpers', () => {
  const sampleBoxes: RedactionBox[] = [
    { id: 'box-1', x: 100, y: 100, width: 120, height: 60, mode: 'solid', source: 'aadhaar' },
    { id: 'box-2', x: 180, y: 120, width: 100, height: 80, mode: 'blur', source: 'manual' },
  ];

  it('hitTestRedactions returns topmost overlapping box first and respects tolerance', () => {
    expect(hitTestRedactions({ x: 150, y: 130 }, [])).toBeNull();
    expect(hitTestRedactions({ x: 50, y: 50 }, sampleBoxes)).toBeNull();

    // Exact hit in box-1 only
    expect(hitTestRedactions({ x: 120, y: 130 }, sampleBoxes)?.id).toBe('box-1');

    // Overlapping region returns box-2 (topmost / last)
    expect(hitTestRedactions({ x: 200, y: 140 }, sampleBoxes)?.id).toBe('box-2');

    // Exact hit on box-1 wins over nearby box-2 tolerance halo
    expect(hitTestRedactions({ x: 175, y: 130 }, sampleBoxes, 10)?.id).toBe('box-1');

    // Tolerance hits just outside box edge
    expect(hitTestRedactions({ x: 94, y: 130 }, sampleBoxes, 6)?.id).toBe('box-1');
    expect(hitTestRedactions({ x: 93, y: 130 }, sampleBoxes, 6)).toBeNull();
  });

  it('moveBoxClamped translates while keeping full box inside image bounds', () => {
    const box = { x: 100, y: 80, width: 120, height: 50 };

    expect(moveBoxClamped(box, 30, -20, 500, 300)).toEqual({
      x: 130,
      y: 60,
      width: 120,
      height: 50,
    });

    // Clamps top-left to (0, 0)
    expect(moveBoxClamped(box, -200, -150, 500, 300)).toEqual({
      x: 0,
      y: 0,
      width: 120,
      height: 50,
    });

    // Clamps bottom-right inside (500, 300)
    expect(moveBoxClamped(box, 400, 300, 500, 300)).toEqual({
      x: 380,
      y: 250,
      width: 120,
      height: 50,
    });
  });

  it('resizeBoxClamped handles all corners, clamps to bounds, and enforces >= 6px minimum size', () => {
    expect(MIN_BOX_SIZE).toBe(6);
    const box = { x: 100, y: 100, width: 100, height: 60 };

    // Expand SE beyond bounds -> clamped to 500x400
    expect(resizeBoxClamped(box, 'se', { x: 650, y: 500 }, 500, 400)).toEqual({
      x: 100,
      y: 100,
      width: 400,
      height: 300,
    });

    // Shrink SE past NW corner (even with smaller minSize=2 passed) -> enforces 6px min
    expect(resizeBoxClamped(box, 'se', { x: 80, y: 90 }, 500, 400, 2)).toEqual({
      x: 100,
      y: 100,
      width: 6,
      height: 6,
    });

    // Expand NW beyond origin -> clamped to (0, 0) while anchoring SE at (200, 160)
    expect(resizeBoxClamped(box, 'nw', { x: -40, y: -15 }, 500, 400)).toEqual({
      x: 0,
      y: 0,
      width: 200,
      height: 160,
    });

    // Shrink NW past SE corner -> anchored at (200, 160) with min size 6x6
    expect(resizeBoxClamped(box, 'nw', { x: 260, y: 210 }, 500, 400)).toEqual({
      x: 194,
      y: 154,
      width: 6,
      height: 6,
    });

    // Shrink NE and SW corners independently
    expect(resizeBoxClamped(box, 'ne', { x: 102, y: 190 }, 500, 400)).toEqual({
      x: 100,
      y: 154,
      width: 6,
      height: 6,
    });
    expect(resizeBoxClamped(box, 'sw', { x: 250, y: 101 }, 500, 400)).toEqual({
      x: 194,
      y: 100,
      width: 6,
      height: 6,
    });

    // Respects larger custom minSize
    expect(resizeBoxClamped(box, 'se', { x: 110, y: 110 }, 500, 400, 24)).toEqual({
      x: 100,
      y: 100,
      width: 24,
      height: 24,
    });
  });
});

describe('redactionReducer redo, selection, and lock enforcement', () => {
  const boxA: RedactionBox = {
    id: 'a',
    x: 10,
    y: 20,
    width: 100,
    height: 40,
    mode: 'solid',
    source: 'manual',
  };
  const lockedBox: RedactionBox = {
    id: 'locked-1',
    x: 50,
    y: 50,
    width: 80,
    height: 30,
    mode: 'solid',
    source: 'aadhaar',
    locked: true,
  };

  it('supports undo/redo stacks and clears future on new mutations', () => {
    let state = redactionReducer(INITIAL_REDACTION_STATE, { type: 'ADD_MANY', boxes: [boxA] });
    state = redactionReducer(state, { type: 'SELECT', id: 'a' });
    state = redactionReducer(state, { type: 'UPDATE_BOX', id: 'a', patch: { x: 40, mode: 'blur' } });

    expect(state.present[0]).toMatchObject({ x: 40, mode: 'blur' });
    expect(state.past).toHaveLength(2);
    expect(state.future).toHaveLength(0);

    // Undo move+mode change -> retains selection because 'a' still exists
    state = redactionReducer(state, { type: 'UNDO' });
    expect(state.present[0]).toMatchObject({ x: 10, mode: 'solid' });
    expect(state.selectedId).toBe('a');
    expect(state.future).toHaveLength(1);

    // Redo restores edited state
    state = redactionReducer(state, { type: 'REDO' });
    expect(state.present[0]).toMatchObject({ x: 40, mode: 'blur' });
    expect(state.selectedId).toBe('a');
    expect(state.future).toHaveLength(0);

    // Undo twice removes boxA and clears selection; new mutation clears future
    state = redactionReducer(state, { type: 'UNDO' });
    state = redactionReducer(state, { type: 'UNDO' });
    expect(state.present).toHaveLength(0);
    expect(state.selectedId).toBeNull();
    expect(state.future).toHaveLength(2);

    state = redactionReducer(state, { type: 'ADD_MANY', boxes: [lockedBox] });
    expect(state.future).toHaveLength(0);
  });

  it('respects box.locked on update and delete, and resets all stacks on RESET', () => {
    let state = redactionReducer(INITIAL_REDACTION_STATE, {
      type: 'ADD_MANY',
      boxes: [boxA, lockedBox],
    });
    state = redactionReducer(state, { type: 'SELECT', id: 'locked-1' });

    const afterLockedUpdate = redactionReducer(state, {
      type: 'UPDATE_BOX',
      id: 'locked-1',
      patch: { x: 200 },
    });
    expect(afterLockedUpdate).toBe(state);

    const afterLockedDelete = redactionReducer(state, { type: 'REMOVE_BY_ID', id: 'locked-1' });
    expect(afterLockedDelete).toBe(state);

    // Deleting unlocked selected box clears selectedId
    state = redactionReducer(state, { type: 'SELECT', id: 'a' });
    state = redactionReducer(state, { type: 'REMOVE_BY_ID', id: 'a' });
    expect(state.present).toHaveLength(1);
    expect(state.selectedId).toBeNull();

    state = redactionReducer(state, { type: 'UNDO' });
    expect(state.future).toHaveLength(1);

    state = redactionReducer(state, { type: 'RESET' });
    expect(state).toEqual(INITIAL_REDACTION_STATE);
  });
});
