import { describe, expect, it } from 'vitest';
import { verifyVerhoeff, type OcrBlock, type OcrSymbol, type OcrWord } from '../aadhaarOcr';
import {
  filterDuplicateFieldBoxes,
  findSensitiveFieldsFromBlocks,
  PAN_MASKED_PREFIX_CHARS,
} from '../sensitiveFields';
import type { RedactionBox } from '../../types/safeshare';

function withVerhoeffCheckDigit(base11: string): string {
  for (let d = 0; d <= 9; d++) {
    const candidate = `${base11}${d}`;
    if (verifyVerhoeff(candidate)) {
      return candidate;
    }
  }
  throw new Error('Could not find valid Verhoeff digit');
}

function makeWord(
  text: string,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  withSymbols = false,
): OcrWord {
  if (!withSymbols) {
    return { text, bbox: { x0, y0, x1, y1 } };
  }
  const charWidth = (x1 - x0) / text.length;
  const symbols: OcrSymbol[] = Array.from(text).map((ch, idx) => ({
    text: ch,
    bbox: {
      x0: x0 + idx * charWidth,
      y0,
      x1: x0 + (idx + 1) * charWidth,
      y1,
    },
  }));
  return { text, bbox: { x0, y0, x1, y1 }, symbols };
}

function makeBlocks(lines: Array<OcrWord[]>): OcrBlock[] {
  return [
    {
      paragraphs: [
        {
          lines: lines.map((words) => ({
            text: words.map((w) => w.text).join(' '),
            words,
          })),
        },
      ],
    },
  ];
}

describe('PAN detection', () => {
  it('masks first 6 characters (PAN_MASKED_PREFIX_CHARS) and keeps last 4 visible', () => {
    expect(PAN_MASKED_PREFIX_CHARS).toBe(6);

    // Proportional fallback (no symbols): [100..400] width=300 => 6/10 = 280
    const noSymBlocks = makeBlocks([[makeWord('ABCDE1234F', 100, 100, 400, 130)]]);
    const noSymResult = findSensitiveFieldsFromBlocks(noSymBlocks, 1000, 600, 1000, 600);

    expect(noSymResult.counts.pan).toBe(1);
    expect(noSymResult.boxes).toHaveLength(1);
    const box1 = noSymResult.boxes[0]!;
    expect(box1.type).toBe('pan');
    expect(box1.verhoeffValid).toBeUndefined();
    expect(box1.x).toBeLessThanOrEqual(100);
    expect(box1.x + box1.width).toBeGreaterThanOrEqual(278);
    expect(box1.x + box1.width).toBeLessThanOrEqual(282);

    // Symbol-aligned PAN inside a prefixed word ("PAN:ABCDE1234F")
    const symBlocks = makeBlocks([[makeWord('PAN:ABCDE1234F', 100, 200, 520, 230, true)]]);
    const symResult = findSensitiveFieldsFromBlocks(symBlocks, 1000, 600, 1000, 600);
    expect(symResult.counts.pan).toBe(1);
    const box2 = symResult.boxes[0]!;
    // Each char is 30px wide: "PAN:" is 100..220, "ABCDE1" is 220..400, "234F" is 400..520
    expect(box2.x).toBeGreaterThanOrEqual(210);
    expect(box2.x).toBeLessThanOrEqual(220);
    expect(box2.x + box2.width).toBeGreaterThanOrEqual(398);
    expect(box2.x + box2.width).toBeLessThanOrEqual(402);
  });

  it('tolerates OCR confusion (0/O, 1/I, 5/S, 8/B) by position and normalizes lowercase', () => {
    const blocks = makeBlocks([
      // Letter slots: 0->O, 1->I, 5->S, 8->B; digit slots: O->0, I->1, S->5, B->8
      [makeWord('a0c1eO158f', 100, 100, 350, 130)],
      [makeWord('5b8i0SB120', 100, 180, 350, 210)],
    ]);

    const result = findSensitiveFieldsFromBlocks(blocks, 1000, 600, 1000, 600);
    expect(result.counts.pan).toBe(2);
    expect(result.aadhaarVerhoeffVerifiedCount).toBe(0);
    expect(result.aadhaarVerhoeffUnverifiedCount).toBe(0);
  });

  it('rejects 10-letter English words, pure 10-digit numbers, and tokens with adjacent alphanumerics', () => {
    const blocks = makeBlocks([
      [makeWord('COMMISSION', 100, 80, 300, 110)],
      [makeWord('COMPASSION', 100, 130, 300, 160)],
      [makeWord('PERMISSION', 100, 180, 300, 210)],
      [makeWord('GOVERNMENT', 100, 230, 300, 260)],
      [makeWord('8015812345', 100, 280, 300, 310)],
      [makeWord('XABCDE1234F', 100, 330, 320, 360)],
      [makeWord('ABCDE1234F1', 100, 380, 320, 410)],
      [makeWord('PAN123456A', 100, 430, 320, 460)],
    ]);

    const result = findSensitiveFieldsFromBlocks(blocks, 1000, 600, 1000, 600);
    expect(result.counts.pan).toBe(0);
    expect(result.counts.mobile).toBe(1); // 8015812345 is a valid 10-digit mobile, not PAN
    expect(result.boxes.every((b) => b.type !== 'pan')).toBe(true);
  });
});

describe('DOB detection', () => {
  it('masks dd/mm/yyyy, dd-mm-yyyy, dd.mm.yyyy, bilingual DOB labels, and Year of Birth / YOB', () => {
    const blocks = makeBlocks([
      [makeWord('DOB:', 80, 80, 140, 105), makeWord('15/08/1992', 150, 80, 290, 105)],
      [
        makeWord('जन्म', 80, 140, 130, 165),
        makeWord('तिथि', 135, 140, 185, 165),
        makeWord('/', 190, 140, 200, 165),
        makeWord('DOB', 205, 140, 250, 165),
        makeWord(':', 255, 140, 265, 165),
        makeWord('05-11-1988', 275, 140, 415, 165),
      ],
      [makeWord('12.04.2001', 100, 200, 240, 225)],
      [
        makeWord('Year', 80, 260, 130, 285),
        makeWord('of', 138, 260, 160, 285),
        makeWord('Birth:', 168, 260, 235, 285),
        makeWord('1994', 245, 260, 310, 285),
      ],
      [makeWord('YOB:1979', 80, 320, 200, 345)],
    ]);

    const result = findSensitiveFieldsFromBlocks(blocks, 1000, 600, 1000, 600);
    expect(result.counts.dob).toBe(5);
    expect(result.boxes).toHaveLength(5);

    // Line 1: masks full date [150..290] without covering label "DOB:" [80..140]
    expect(result.boxes[0]!.x).toBeGreaterThan(140);
    expect(result.boxes[0]!.x + result.boxes[0]!.width).toBeGreaterThanOrEqual(290);

    // Line 4: masks only "1994" [245..310], not "Year of Birth:"
    expect(result.boxes[3]!.x).toBeGreaterThan(235);
    expect(result.boxes[3]!.x + result.boxes[3]!.width).toBeGreaterThanOrEqual(310);

    // Line 5: YOB:1979 masks only "1979" (right half of [80..200] => [140..200])
    expect(result.boxes[4]!.x).toBeGreaterThanOrEqual(135);
    expect(result.boxes[4]!.x + result.boxes[4]!.width).toBeGreaterThanOrEqual(200);
  });

  it('ignores non-DOB issue/download/expiry dates and implausible calendar dates', () => {
    const blocks = makeBlocks([
      [
        makeWord('Aadhaar', 80, 80, 170, 105),
        makeWord('no.', 178, 80, 210, 105),
        makeWord('issued:', 218, 80, 300, 105),
        makeWord('24/10/2015', 310, 80, 450, 105),
      ],
      [
        makeWord('Issued', 80, 140, 160, 165),
        makeWord('on', 168, 140, 195, 165),
        makeWord('12/05/2020', 205, 140, 345, 165),
      ],
      [
        makeWord('Download', 80, 200, 190, 225),
        makeWord('Date:', 198, 200, 255, 225),
        makeWord('03/07/2023', 265, 200, 405, 225),
      ],
      [
        makeWord('Valid', 80, 260, 145, 285),
        makeWord('Till:', 153, 260, 200, 285),
        makeWord('01/01/2035', 210, 260, 350, 285),
      ],
      // Invalid calendar values
      [makeWord('32/01/1990', 80, 320, 220, 345)],
      [makeWord('15/13/1990', 80, 380, 220, 405)],
      [makeWord('15/05/1850', 80, 440, 220, 465)],
      [makeWord('Year', 80, 500, 130, 525), makeWord('of', 138, 500, 160, 525), makeWord('Birth:', 168, 500, 235, 525), makeWord('2150', 245, 500, 310, 525)],
    ]);

    const result = findSensitiveFieldsFromBlocks(blocks, 1000, 600, 1000, 600);
    expect(result.counts.dob).toBe(0);
    expect(result.boxes).toHaveLength(0);
  });

  it('does not carry non-DOB suppression from an already-satisfied issued line to a subsequent DOB line', () => {
    const blocks = makeBlocks([
      [makeWord('Issued:', 80, 80, 160, 105), makeWord('24/10/2015', 170, 80, 310, 105)],
      [makeWord('15/08/1992', 80, 140, 220, 165)],
    ]);

    const result = findSensitiveFieldsFromBlocks(blocks, 1000, 600, 1000, 600);
    expect(result.counts.dob).toBe(1);
    expect(result.boxes[0]!.y).toBeGreaterThanOrEqual(130);
  });
});

describe('Mobile detection and Aadhaar/VID exclusion', () => {
  it('detects +91, 91, 0, spaced and hyphenated Indian mobile numbers and keeps last 2 digits visible', () => {
    const blocks = makeBlocks([
      [makeWord('+91', 100, 80, 160, 105), makeWord('9876543210', 170, 80, 370, 105)],
      [makeWord('+91-98765-43210', 100, 150, 400, 175)],
      [makeWord('09876543210', 100, 220, 320, 245)],
      [makeWord('98765', 100, 290, 200, 315), makeWord('43210', 210, 290, 310, 315)],
      // Invalid mobile numbers (starts with 5, 11 digits without valid prefix, 9 digits)
      [makeWord('5876543210', 100, 360, 300, 385)],
      [makeWord('19876543210', 100, 420, 320, 445)],
      [makeWord('987654321', 100, 480, 280, 505)],
    ]);

    const result = findSensitiveFieldsFromBlocks(blocks, 1000, 600, 1000, 600);
    expect(result.counts.mobile).toBe(4);
    expect(result.boxes).toHaveLength(4);

    // Line 1: "+91 9876543210" -> last 2 digits "10" start at 170 + 200*0.8 = 330
    expect(result.boxes[0]!.x).toBeLessThanOrEqual(100);
    expect(result.boxes[0]!.x + result.boxes[0]!.width).toBeGreaterThanOrEqual(328);
    expect(result.boxes[0]!.x + result.boxes[0]!.width).toBeLessThanOrEqual(332);

    // Line 2: "+91-98765-43210" [100..400] (len 15) -> prefix+8 = 13/15 => 100 + 260 = 360
    expect(result.boxes[1]!.x).toBeLessThanOrEqual(100);
    expect(result.boxes[1]!.x + result.boxes[1]!.width).toBeGreaterThanOrEqual(358);
    expect(result.boxes[1]!.x + result.boxes[1]!.width).toBeLessThanOrEqual(362);

    // Line 4: "98765 43210" -> "43210" is [210..310], first 3 digits "432" end at 270
    expect(result.boxes[3]!.x).toBeLessThanOrEqual(100);
    expect(result.boxes[3]!.x + result.boxes[3]!.width).toBeGreaterThanOrEqual(268);
    expect(result.boxes[3]!.x + result.boxes[3]!.width).toBeLessThanOrEqual(272);
  });

  it('never masks 10-digit substrings inside 12-digit Aadhaar or 16-digit VID (even when maskVid is false)', () => {
    const blocks = makeBlocks([
      // 12-digit Aadhaar starting with 9 (contains 9876543210 and 919876543210)
      [makeWord('987654321012', 100, 80, 340, 105)],
      [makeWord('919876543210', 100, 140, 340, 165)],
      [
        makeWord('9876', 100, 200, 180, 225),
        makeWord('5432', 195, 200, 275, 225),
        makeWord('1012', 290, 200, 370, 225),
      ],
      // 16-digit VIDs (should never produce mobile hits whether maskVid is true or false)
      [
        makeWord('VID:9123', 100, 260, 240, 285),
        makeWord('4567', 255, 260, 335, 285),
        makeWord('8901', 350, 260, 430, 285),
        makeWord('2345', 445, 260, 525, 285),
      ],
      [makeWord('9876543210123456', 100, 320, 420, 345)],
    ]);

    const withoutVid = findSensitiveFieldsFromBlocks(blocks, 1000, 600, 1000, 600, {
      maskVid: false,
    });
    expect(withoutVid.counts.aadhaar).toBe(3);
    expect(withoutVid.counts.vid).toBe(0);
    expect(withoutVid.counts.mobile).toBe(0);

    const withVid = findSensitiveFieldsFromBlocks(blocks, 1000, 600, 1000, 600, {
      maskVid: true,
    });
    expect(withVid.counts.aadhaar).toBe(3);
    expect(withVid.counts.vid).toBe(2);
    expect(withVid.counts.mobile).toBe(0);
  });
});

describe('VID masking and Verhoeff scoping', () => {
  it('omits 16-digit VID by default (maskVid: false) and masks first 12 digits when maskVid: true', () => {
    const validAadhaar = withVerhoeffCheckDigit('23456789012');
    const blocks = makeBlocks([
      [
        makeWord(validAadhaar.slice(0, 4), 100, 80, 180, 105),
        makeWord(validAadhaar.slice(4, 8), 195, 80, 275, 105),
        makeWord(validAadhaar.slice(8, 12), 290, 80, 370, 105),
      ],
      [
        makeWord('VID:9123', 100, 160, 260, 185),
        makeWord('4567', 275, 160, 355, 185),
        makeWord('8901', 370, 160, 450, 185),
        makeWord('2345', 465, 160, 545, 185),
      ],
      [makeWord('9123456789012345', 100, 240, 420, 265)],
      [makeWord('ABCDE1234F', 100, 320, 300, 345)],
    ]);

    const defaultResult = findSensitiveFieldsFromBlocks(blocks, 1000, 600, 1000, 600);
    expect(defaultResult.counts).toEqual({
      aadhaar: 1,
      pan: 1,
      dob: 0,
      mobile: 0,
      vid: 0,
    });
    expect(defaultResult.aadhaarVerhoeffVerifiedCount).toBe(1);
    expect(defaultResult.aadhaarVerhoeffUnverifiedCount).toBe(0);

    const vidEnabled = findSensitiveFieldsFromBlocks(blocks, 1000, 600, 1000, 600, {
      maskVid: true,
    });
    expect(vidEnabled.counts).toEqual({
      aadhaar: 1,
      pan: 1,
      dob: 0,
      mobile: 0,
      vid: 2,
    });
    // Verhoeff applies ONLY to Aadhaar, never to VID or PAN
    expect(vidEnabled.aadhaarVerhoeffVerifiedCount).toBe(1);
    expect(vidEnabled.aadhaarVerhoeffUnverifiedCount).toBe(0);

    const vidBoxes = vidEnabled.boxes.filter((b) => b.type === 'vid');
    expect(vidBoxes).toHaveLength(2);
    expect(vidBoxes[0]!.verhoeffValid).toBeUndefined();
    expect(vidBoxes[1]!.verhoeffValid).toBeUndefined();
    // 4-4-4-4 VID: masks first 3 groups [..450], stops before "2345" at x0=465
    expect(vidBoxes[0]!.x + vidBoxes[0]!.width).toBeLessThan(465);
    // 16-digit continuous VID [100..420] width=320 => first 12/16 = 340
    expect(vidBoxes[1]!.x + vidBoxes[1]!.width).toBeGreaterThanOrEqual(338);
    expect(vidBoxes[1]!.x + vidBoxes[1]!.width).toBeLessThanOrEqual(342);
  });
});

describe('65% overlap deduplication across single run and existing redactions', () => {
  it('deduplicates dual-pass OCR hits within a single run and filters against existing solid boxes', () => {
    // Simulate SPARSE_TEXT and AUTO passes returning identical fields in two blocks
    const pass1 = makeBlocks([
      [makeWord('ABCDE1234F', 100, 100, 300, 130)],
      [makeWord('DOB:', 100, 180, 160, 205), makeWord('15/08/1992', 170, 180, 310, 205)],
    ]);
    const pass2 = makeBlocks([
      [makeWord('ABCDE1234F', 102, 100, 302, 130)],
      [makeWord('DOB:', 100, 180, 160, 205), makeWord('15/08/1992', 172, 180, 312, 205)],
    ]);

    const result = findSensitiveFieldsFromBlocks(
      [...pass1, ...pass2],
      1000,
      600,
      1000,
      600,
    );
    expect(result.counts).toEqual({
      aadhaar: 0,
      pan: 1,
      dob: 1,
      mobile: 0,
      vid: 0,
    });
    expect(result.boxes).toHaveLength(2);

    // Filter against existing solid redaction covering >= 65% of the PAN box,
    // while ignoring non-solid ('blur') redactions covering the DOB box.
    const panBox = result.boxes.find((b) => b.type === 'pan')!;
    const dobBox = result.boxes.find((b) => b.type === 'dob')!;

    const existing: RedactionBox[] = [
      {
        id: 'solid-1',
        x: panBox.x,
        y: panBox.y,
        width: Math.round(panBox.width * 0.7),
        height: panBox.height,
        mode: 'solid',
        source: 'pan',
      },
      {
        id: 'blur-1',
        x: dobBox.x,
        y: dobBox.y,
        width: dobBox.width,
        height: dobBox.height,
        mode: 'blur',
        source: 'dob',
      },
    ];

    const filtered = filterDuplicateFieldBoxes(result.boxes, existing);
    expect(filtered).toHaveLength(1);
    expect(filtered[0]!.type).toBe('dob');

    // Also prevents duplicates within the candidate array passed to filterDuplicateFieldBoxes
    expect(filterDuplicateFieldBoxes([panBox, { ...panBox, x: panBox.x + 2 }], [])).toHaveLength(1);
  });
});
