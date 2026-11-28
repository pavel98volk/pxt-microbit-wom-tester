import { describe, expect, it } from "vitest";
import {
  decodeDigitMasks,
  formatTm1650Text,
  parseTm1650Number,
  tm1650Shows,
} from "../src/utils/tm1650.ts";

describe("TM1650 7-segment decoder & matcher", () => {
  it("decodes numeric and decimal point masks", () => {
    // " 12.5" -> [' ', '1', '2.', '5']
    const digits = decodeDigitMasks([0x00, 0x06, 0x5b | 0x80, 0x6d]);
    expect(formatTm1650Text(digits, true)).toBe(" 12.5");
    expect(formatTm1650Text(digits, true, { trim: true })).toBe("12.5");
    expect(parseTm1650Number(digits, true)).toBe(12.5);
    expect(tm1650Shows(digits, true, "12.5")).toBe(true);
    expect(tm1650Shows(digits, true, "125", { ignoreDots: true })).toBe(true);
    expect(tm1650Shows(digits, true, 12.5)).toBe(true);
  });

  it("matches leading-zero integers from showNumber()", () => {
    const digits = decodeDigitMasks([0x3f, 0x3f, 0x3f, 0x06]); // "0001"
    expect(parseTm1650Number(digits, true)).toBe(1);
    expect(tm1650Shows(digits, true, 1)).toBe(true);
  });

  it("supports 7-segment-aware and caseSensitive matching for StOP", () => {
    // S(0x6d), t(0x78), O(0x3f), P(0x73)
    const digits = decodeDigitMasks([0x6d, 0x78, 0x3f, 0x73]);
    expect(tm1650Shows(digits, true, "stop")).toBe(true);
    expect(tm1650Shows(digits, true, "Stop")).toBe(true);
    expect(tm1650Shows(digits, true, "5t0P")).toBe(true);
    expect(tm1650Shows(digits, true, "Stop", { caseSensitive: true })).toBe(false);
    expect(tm1650Shows(digits, true, "Stop", { strictChars: true })).toBe(false);
    expect(tm1650Shows(digits, true, "5t0P", { strictChars: true })).toBe(true);
    expect(tm1650Shows(digits, false, "stop")).toBe(false);
  });
});
