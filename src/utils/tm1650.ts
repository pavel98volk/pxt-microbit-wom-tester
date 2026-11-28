export interface Tm1650Digit {
  char: string;
  dot: boolean;
  mask: number;
}

export interface Tm1650TextOptions {
  trim?: boolean;
  ignoreDots?: boolean;
}

export interface Tm1650ShowsOptions {
  caseSensitive?: boolean;
  ignoreDots?: boolean;
  strictChars?: boolean;
  trim?: boolean;
}

/**
 * 7-segment bitmask -> canonical character lookup matching sim/visuals/womTm1650.ts
 * and libs/tm1650/tm1650.ts.
 */
const SEG_TO_CHAR: Record<number, string> = {
  0x00: " ",
  0x3f: "0",
  0x06: "1",
  0x5b: "2",
  0x4f: "3",
  0x66: "4",
  0x6d: "5",
  0x7d: "6",
  0x07: "7",
  0x7f: "8",
  0x6f: "9",
  0x77: "A",
  0x5f: "a",
  0x7c: "b",
  0x39: "C",
  0x58: "c",
  0x5e: "d",
  0x79: "E",
  0x7b: "e",
  0x71: "F",
  0x76: "H",
  0x74: "h",
  0x1e: "J",
  0x38: "L",
  0x54: "n",
  0x5c: "o",
  0x73: "P",
  0x67: "q",
  0x50: "r",
  0x78: "t",
  0x3e: "U",
  0x1c: "u",
  0x6e: "y",
  0x40: "-",
  0x08: "_",
};

/**
 * Character -> primary 7-segment mask (from libs/tm1650/tm1650.ts TM1650_CDigits).
 */
const CHAR_TO_MASKS_EXACT: Record<string, number[]> = {
  " ": [0x00],
  "0": [0x3f],
  "1": [0x06],
  "2": [0x5b],
  "3": [0x4f],
  "4": [0x66],
  "5": [0x6d],
  "6": [0x7d],
  "7": [0x07],
  "8": [0x7f],
  "9": [0x6f],
  "-": [0x40],
  "_": [0x08],
  "=": [0x48],
  A: [0x77],
  a: [0x5f],
  B: [0x7c],
  b: [0x7c],
  C: [0x39],
  c: [0x58],
  D: [0x5e],
  d: [0x5e],
  E: [0x79],
  e: [0x7b],
  F: [0x71],
  f: [0x71],
  G: [0x6f],
  g: [0x6f],
  H: [0x76],
  h: [0x74],
  I: [0x06],
  i: [0x02, 0x06],
  J: [0x1e],
  j: [0x1e],
  L: [0x38],
  l: [0x06, 0x38],
  N: [0x54],
  n: [0x54],
  O: [0x3f],
  o: [0x5c],
  P: [0x73],
  p: [0x73],
  Q: [0x67],
  q: [0x67],
  R: [0x50],
  r: [0x50],
  S: [0x6d],
  s: [0x6d],
  T: [0x78],
  t: [0x78],
  U: [0x3e],
  u: [0x1c],
  Y: [0x6e],
  y: [0x6e],
  Z: [0x5b],
  z: [0x5b],
};

/**
 * Decodes 4 raw TM1650 digit masks (`0x34..0x37`) into `{ char, dot, mask }[]`.
 */
export function decodeDigitMasks(digitMasks: number[]): Tm1650Digit[] {
  const result: Tm1650Digit[] = [];
  for (let i = 0; i < 4; i++) {
    const raw = (digitMasks[i] ?? 0) & 0xff;
    const segMask = raw & 0x7f;
    const dot = (raw & 0x80) !== 0;
    const char = SEG_TO_CHAR[segMask] ?? "?";
    result.push({ char, dot, mask: raw });
  }
  return result;
}

export function formatTm1650Text(
  digits: Tm1650Digit[],
  displayOn: boolean,
  options: Tm1650TextOptions = {},
): string {
  if (!displayOn) {
    return options.trim ? "" : "    ";
  }

  let out = "";
  for (const d of digits) {
    out += d.char;
    if (d.dot && !options.ignoreDots) {
      out += ".";
    }
  }
  return options.trim ? out.trim() : out;
}

export function parseTm1650Number(
  digits: Tm1650Digit[],
  displayOn: boolean,
): number | null {
  if (!displayOn) return null;
  const text = formatTm1650Text(digits, true, { trim: true, ignoreDots: false });
  if (!text) return null;
  // Normalize spaces around minus signs or leading whitespace
  const compact = text.replace(/\s+/g, "");
  if (!/^-?(\d+(\.\d*)?|\.\d+)$/.test(compact)) {
    return null;
  }
  const num = Number(compact);
  return Number.isFinite(num) ? num : null;
}

interface ParsedExpectedToken {
  ch: string;
  dot: boolean;
}

function tokenizeExpected(str: string, ignoreDots: boolean): ParsedExpectedToken[] {
  const tokens: ParsedExpectedToken[] = [];
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === ".") {
      if (ignoreDots) continue;
      if (tokens.length > 0 && !tokens[tokens.length - 1].dot) {
        tokens[tokens.length - 1].dot = true;
      } else {
        tokens.push({ ch: " ", dot: true });
      }
      continue;
    }
    tokens.push({ ch, dot: false });
  }
  return tokens;
}

function getAllowedMasksForChar(
  ch: string,
  caseSensitive: boolean,
  strictChars: boolean,
): Set<number> {
  const masks = new Set<number>();

  if (caseSensitive) {
    const exact = CHAR_TO_MASKS_EXACT[ch];
    if (exact) {
      for (const m of exact) masks.add(m);
    }
    if (!strictChars && ch >= "0" && ch <= "9") {
      // digits only have one form
    } else if (!strictChars) {
      // Allow 7-segment equivalence that preserves case where distinct
      if (ch === "S") masks.add(0x6d);
      if (ch === "s") masks.add(0x6d);
      if (ch === "O") masks.add(0x3f);
      if (ch === "0") masks.add(0x3f);
      if (ch === "I") masks.add(0x06);
      if (ch === "1") masks.add(0x06);
    }
    return masks;
  }

  const lower = ch.toLowerCase();
  const upper = ch.toUpperCase();
  for (const variant of [ch, lower, upper]) {
    const list = CHAR_TO_MASKS_EXACT[variant];
    if (list) {
      for (const m of list) masks.add(m);
    }
  }

  if (!strictChars) {
    // 7-segment visual equivalences (e.g., 5 <-> S, 0 <-> O, 1 <-> I, 2 <-> Z, 9 <-> g)
    const equivGroups: Array<[string, number]> = [
      ["5s", 0x6d],
      ["0o", 0x3f],
      ["1il", 0x06],
      ["2z", 0x5b],
      ["9g", 0x6f],
    ];
    for (const [chars, mask] of equivGroups) {
      if (chars.includes(lower)) {
        masks.add(mask);
      }
    }
  }

  return masks;
}

/**
 * Checks whether the TM1650 display currently matches `expected` (number or string).
 * Supports 7-segment-aware matching (`S` ~ `5`, `O` ~ `0`, etc.) and case sensitivity.
 */
export function tm1650Shows(
  digits: Tm1650Digit[],
  displayOn: boolean,
  expected: string | number,
  options: Tm1650ShowsOptions = {},
): boolean {
  if (!displayOn) return false;

  const caseSensitive = options.caseSensitive ?? false;
  const ignoreDots = options.ignoreDots ?? false;
  const strictChars = options.strictChars ?? false;
  const trim = options.trim ?? true;

  if (typeof expected === "number") {
    const parsed = parseTm1650Number(digits, displayOn);
    if (parsed !== null && parsed === expected) {
      return true;
    }
    expected = String(expected);
  }

  const normalizedExpected = trim ? expected.trim() : expected;
  const expectedTokens = tokenizeExpected(normalizedExpected, ignoreDots);

  let actualDigits = digits.slice(0, 4);
  if (trim) {
    let start = 0;
    let end = actualDigits.length;
    while (
      start < end &&
      actualDigits[start].char === " " &&
      (ignoreDots || !actualDigits[start].dot)
    ) {
      start++;
    }
    while (
      end > start &&
      actualDigits[end - 1].char === " " &&
      (ignoreDots || !actualDigits[end - 1].dot)
    ) {
      end--;
    }
    actualDigits = actualDigits.slice(start, end);
  }

  if (actualDigits.length !== expectedTokens.length) {
    return false;
  }

  for (let i = 0; i < actualDigits.length; i++) {
    const actual = actualDigits[i];
    const exp = expectedTokens[i];

    if (!ignoreDots && actual.dot !== exp.dot) {
      return false;
    }

    const actualSegMask = actual.mask & 0x7f;

    if (strictChars) {
      const actualChar = actual.char;
      if (caseSensitive) {
        if (actualChar !== exp.ch) return false;
      } else {
        if (actualChar.toLowerCase() !== exp.ch.toLowerCase()) return false;
      }
      continue;
    }

    const allowedMasks = getAllowedMasksForChar(exp.ch, caseSensitive, strictChars);
    if (!allowedMasks.has(actualSegMask)) {
      return false;
    }
  }

  return true;
}
