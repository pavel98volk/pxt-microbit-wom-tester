import { describe, expect as vitestExpect, it } from "vitest";
import { AssertionError, assert, expect } from "../src/runtime/expect.ts";

describe("expect & assert helpers", () => {
  it("supports custom trailing failMsg on matchers", () => {
    let caught: unknown;
    try {
      expect(false).toBe(true, "RGB must light up immediately");
    } catch (e) {
      caught = e;
    }
    vitestExpect(caught).toBeInstanceOf(AssertionError);
    const err = caught as AssertionError;
    vitestExpect(err.customMessage).toBe("RGB must light up immediately");
    vitestExpect(err.message).toContain("RGB must light up immediately");
    vitestExpect(err.message).toContain("expected true, got false");
  });

  it("interprets toBeCloseTo 2nd arg as absolute +/- tolerance", () => {
    expect(24.2).toBeCloseTo(25, 2);
    expect(25.005).toBeCloseTo(25, "Within default 0.01");
    vitestExpect(() => expect(20).toBeCloseTo(25, 2, "Too far")).toThrow(/Too far/);
  });

  it("supports .not, toEqual, inequalities, toContain, toMatch, and assert", () => {
    expect(5).not.toBe(0);
    expect({ r: 255, g: 0, b: 0 }).toEqual({ r: 255, g: 0, b: 0 });
    expect(11).toBeGreaterThan(10);
    expect(10).toBeGreaterThanOrEqual(10);
    expect(9).toBeLessThan(10);
    expect(10).toBeLessThanOrEqual(10);
    expect("hello").toContain("ell");
    expect("12.5").toMatch(/^\d+(\.\d+)?$/);
    assert(true);
    vitestExpect(() => assert(false, "Broken invariant")).toThrow(/Broken invariant/);
  });
});
