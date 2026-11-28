import { describe, expect, it } from "vitest";
import { classifyRgbColor, matchesColorName, matchesRgb } from "../src/utils/color.ts";

describe("HSV color classification", () => {
  it("classifies off, white, and primary colors accurately", () => {
    expect(classifyRgbColor(0, 0, 0)).toBe("off");
    expect(classifyRgbColor(10, 12, 14)).toBe("off");
    expect(classifyRgbColor(255, 255, 255)).toBe("white");
    expect(classifyRgbColor(180, 175, 170)).toBe("white");
    expect(classifyRgbColor(255, 0, 0)).toBe("red");
    expect(classifyRgbColor(100, 0, 0)).toBe("red");
    expect(classifyRgbColor(255, 128, 0)).toBe("orange");
    expect(classifyRgbColor(255, 255, 0)).toBe("yellow");
    expect(classifyRgbColor(0, 255, 0)).toBe("green");
    expect(classifyRgbColor(0, 255, 255)).toBe("cyan");
    expect(classifyRgbColor(0, 0, 255)).toBe("blue");
    expect(classifyRgbColor(160, 0, 255)).toBe("purple");
    expect(classifyRgbColor(255, 0, 200)).toBe("magenta");
  });

  it("supports color aliases and case-insensitive matching", () => {
    expect(matchesColorName({ r: 0, g: 0, b: 0 }, "BLACK")).toBe(true);
    expect(matchesColorName({ r: 0, g: 255, b: 255 }, "Aqua")).toBe(true);
    expect(matchesColorName({ r: 255, g: 0, b: 200 }, "pink")).toBe(true);
    expect(matchesColorName({ r: 255, g: 0, b: 0 }, "Yellow")).toBe(false);
  });

  it("checks RGB channel tolerances", () => {
    expect(matchesRgb({ r: 252, g: 3, b: 1 }, 255, 0, 0)).toBe(true);
    expect(matchesRgb({ r: 240, g: 0, b: 0 }, 255, 0, 0)).toBe(false);
    expect(matchesRgb({ r: 240, g: 0, b: 0 }, 255, 0, 0, 15)).toBe(true);
  });
});
