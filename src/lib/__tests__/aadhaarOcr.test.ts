import { describe, expect, it } from 'vitest';
import {
  filterDuplicateMaskBoxes,
  findAadhaarMaskBoxesFromBlocks,
  verifyVerhoeff,
  type OcrBlock,
} from '../aadhaarOcr';

// Compute valid Verhoeff check digit helper for test vectors
function withVerhoeffCheckDigit(base11: string): string {
  for (let d = 0; d <= 9; d++) {
    const candidate = `${base11}${d}`;
    if (verifyVerhoeff(candidate)) {
      return candidate;
    }
  }
  throw new Error('Could not find valid Verhoeff digit');
}

describe('verifyVerhoeff', () => {
  it('validates valid Verhoeff numbers and rejects invalid ones', () => {
    const valid12 = withVerhoeffCheckDigit('23456789012');
    expect(verifyVerhoeff(valid12)).toBe(true);

    const badDigit = String((Number(valid12[11]) + 1) % 10);
    const invalid12 = `${valid12.slice(0, 11)}${badDigit}`;
    expect(verifyVerhoeff(invalid12)).toBe(false);

    expect(verifyVerhoeff('2363')).toBe(true);
    expect(verifyVerhoeff('2364')).toBe(false);
    expect(verifyVerhoeff('abc')).toBe(false);
  });
});

describe('findAadhaarMaskBoxesFromBlocks', () => {
  it('masks only first 8 digits of 4-4-4 Aadhaar and maps OCR coords to image coords', () => {
    const valid12 = withVerhoeffCheckDigit('23456789012');
    const g1 = valid12.slice(0, 4);
    const g2 = valid12.slice(4, 8);
    const g3 = valid12.slice(8, 12);

    // OCR image is 2000x1200; original working image is 4000x2400 (2x scale)
    const blocks: OcrBlock[] = [
      {
        paragraphs: [
          {
            lines: [
              {
                text: `${g1} ${g2} ${g3}`,
                words: [
                  { text: g1, bbox: { x0: 300, y0: 400, x1: 420, y1: 440 } },
                  { text: g2, bbox: { x0: 440, y0: 400, x1: 560, y1: 440 } },
                  { text: g3, bbox: { x0: 580, y0: 400, x1: 700, y1: 440 } },
                ],
              },
            ],
          },
        ],
      },
    ];

    const result = findAadhaarMaskBoxesFromBlocks(blocks, 2000, 1200, 4000, 2400);
    expect(result.totalMatches).toBe(1);
    expect(result.verhoeffVerifiedCount).toBe(1);
    expect(result.verhoeffUnverifiedCount).toBe(0);
    expect(result.boxes).toHaveLength(1);

    const box = result.boxes[0]!;
    // First 8 digits span OCR x=[300..560] -> original x=[600..1120] (+small pad)
    // Last 4 digits start at OCR x0=580 -> original x=1160; mask must NOT cover last 4 digits
    expect(box.x).toBeLessThanOrEqual(600);
    expect(box.x + box.width).toBeGreaterThanOrEqual(1120);
    expect(box.x + box.width).toBeLessThan(1160);
    expect(box.y).toBeLessThanOrEqual(800);
    expect(box.y + box.height).toBeGreaterThanOrEqual(880);
  });

  it('masks 12 continuous digits (keeping last 4 visible) and still masks failed Verhoeff matches', () => {
    const valid12 = withVerhoeffCheckDigit('23456789012');
    const badLastDigit = String((Number(valid12[11]) + 1) % 10);
    const failed12 = `${valid12.slice(0, 11)}${badLastDigit}`;

    const blocks: OcrBlock[] = [
      {
        paragraphs: [
          {
            lines: [
              {
                text: failed12,
                words: [
                  {
                    text: failed12,
                    bbox: { x0: 100, y0: 200, x1: 460, y1: 240 },
                  },
                ],
              },
            ],
          },
        ],
      },
    ];

    const result = findAadhaarMaskBoxesFromBlocks(blocks, 1000, 600, 1000, 600);
    expect(result.totalMatches).toBe(1);
    expect(result.verhoeffVerifiedCount).toBe(0);
    expect(result.verhoeffUnverifiedCount).toBe(1);

    const box = result.boxes[0]!;
    // 8/12 of [100..460] = 340
    expect(box.x).toBeLessThanOrEqual(100);
    expect(box.x + box.width).toBeGreaterThanOrEqual(338);
    expect(box.x + box.width).toBeLessThanOrEqual(342);
  });

  it('ignores 16-digit VIDs (both 4-4-4-4 and continuous 16 digits) while masking multiple Aadhaar occurrences', () => {
    const blocks: OcrBlock[] = [
      {
        paragraphs: [
          {
            lines: [
              {
                text: 'VID:9123 4567 8901 2345',
                words: [
                  { text: 'VID:9123', bbox: { x0: 100, y0: 100, x1: 260, y1: 130 } },
                  { text: '4567', bbox: { x0: 275, y0: 100, x1: 365, y1: 130 } },
                  { text: '8901', bbox: { x0: 380, y0: 100, x1: 470, y1: 130 } },
                  { text: '2345', bbox: { x0: 485, y0: 100, x1: 575, y1: 130 } },
                ],
              },
              {
                text: '9123456789012345',
                words: [{ text: '9123456789012345', bbox: { x0: 100, y0: 160, x1: 500, y1: 190 } }],
              },
              {
                text: '2345 6789 0123',
                words: [
                  { text: '2345', bbox: { x0: 100, y0: 300, x1: 190, y1: 330 } },
                  { text: '6789', bbox: { x0: 205, y0: 300, x1: 295, y1: 330 } },
                  { text: '0123', bbox: { x0: 310, y0: 300, x1: 400, y1: 330 } },
                ],
              },
              {
                text: '3456-7890-1234',
                words: [{ text: '3456-7890-1234', bbox: { x0: 100, y0: 500, x1: 440, y1: 530 } }],
              },
            ],
          },
        ],
      },
    ];

    const result = findAadhaarMaskBoxesFromBlocks(blocks, 1000, 800, 1000, 800);
    expect(result.totalMatches).toBe(2);
    expect(result.boxes).toHaveLength(2);
    expect(result.boxes[0]!.y).toBeGreaterThanOrEqual(290);
    expect(result.boxes[1]!.y).toBeGreaterThanOrEqual(490);
  });

  it('does not merge a distant 4-digit year on the same line into a fake 16-digit VID', () => {
    const blocks: OcrBlock[] = [
      {
        paragraphs: [
          {
            lines: [
              {
                text: '1994 2345 6789 0123',
                words: [
                  { text: '1994', bbox: { x0: 80, y0: 300, x1: 150, y1: 330 } },
                  { text: '2345', bbox: { x0: 450, y0: 300, x1: 540, y1: 330 } },
                  { text: '6789', bbox: { x0: 555, y0: 300, x1: 645, y1: 330 } },
                  { text: '0123', bbox: { x0: 660, y0: 300, x1: 750, y1: 330 } },
                ],
              },
            ],
          },
        ],
      },
    ];

    const result = findAadhaarMaskBoxesFromBlocks(blocks, 1000, 600, 1000, 600);
    expect(result.totalMatches).toBe(1);
    expect(result.boxes[0]!.x).toBeGreaterThanOrEqual(440);
  });

  it('handles 4-8, 8-4 splits and stray pipe/quote OCR noise around 4-4-4 digits', () => {
    const blocks: OcrBlock[] = [
      {
        paragraphs: [
          {
            lines: [
              {
                text: '|9051 81135946',
                words: [
                  { text: '|9051', bbox: { x0: 100, y0: 200, x1: 200, y1: 240 } },
                  { text: '81135946', bbox: { x0: 215, y0: 200, x1: 415, y1: 240 } },
                ],
              },
              {
                text: '23456789 0123',
                words: [
                  { text: '23456789', bbox: { x0: 100, y0: 400, x1: 300, y1: 440 } },
                  { text: '0123', bbox: { x0: 315, y0: 400, x1: 415, y1: 440 } },
                ],
              },
            ],
          },
        ],
      },
    ];

    const result = findAadhaarMaskBoxesFromBlocks(blocks, 1000, 600, 1000, 600);
    expect(result.totalMatches).toBe(2);
    // For 4-8 (9051 + 81135946), masks 9051 + first half of 81135946 (~315), leaving last 4 visible
    expect(result.boxes[0]!.x + result.boxes[0]!.width).toBeLessThanOrEqual(317);
    // For 8-4 (23456789 + 0123), masks 23456789 (<=308) and stops before 0123 (315)
    expect(result.boxes[1]!.x + result.boxes[1]!.width).toBeLessThan(315);
  });
});

describe('filterDuplicateMaskBoxes', () => {
  it('prevents duplicating already-masked Aadhaar boxes when run twice', () => {
    const candidate = { x: 200, y: 400, width: 280, height: 48 };
    const existing = [{ id: '1', x: 202, y: 400, width: 276, height: 48, mode: 'solid' as const }];

    expect(filterDuplicateMaskBoxes([candidate], existing)).toEqual([]);
    expect(filterDuplicateMaskBoxes([candidate, candidate], [])).toHaveLength(1);
  });
});
