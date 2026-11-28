export interface RgbColor {
  r: number;
  g: number;
  b: number;
}

export interface HsvColor {
  h: number;
  s: number;
  v: number;
}

export type CanonicalColorName =
  | "off"
  | "white"
  | "red"
  | "orange"
  | "yellow"
  | "green"
  | "cyan"
  | "blue"
  | "purple"
  | "magenta";

const COLOR_ALIASES: Record<string, CanonicalColorName> = {
  off: "off",
  black: "off",
  none: "off",
  white: "white",
  red: "red",
  orange: "orange",
  yellow: "yellow",
  green: "green",
  cyan: "cyan",
  aqua: "cyan",
  blue: "blue",
  purple: "purple",
  violet: "purple",
  magenta: "magenta",
  pink: "magenta",
};

function clampByte(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(255, Math.round(n)));
}

/**
 * Converts RGB (0..255) to HSV where H is in [0, 360), S in [0, 1], V in [0, 1].
 */
export function rgbToHsv(r: number, g: number, b: number): HsvColor {
  const rn = clampByte(r) / 255;
  const gn = clampByte(g) / 255;
  const bn = clampByte(b) / 255;

  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === rn) {
      h = 60 * (((gn - bn) / d) % 6);
    } else if (max === gn) {
      h = 60 * ((bn - rn) / d + 2);
    } else {
      h = 60 * ((rn - gn) / d + 4);
    }
  }
  if (h < 0) h += 360;

  const s = max === 0 ? 0 : d / max;
  const v = max;

  return { h, s, v };
}

/**
 * Classifies an (r, g, b) tuple using the HSV thresholds documented in TEST_SYNTAX.md §6.3.
 */
export function classifyRgbColor(r: number, g: number, b: number): CanonicalColorName {
  const cr = clampByte(r);
  const cg = clampByte(g);
  const cb = clampByte(b);

  if (cr < 15 && cg < 15 && cb < 15) {
    return "off";
  }

  const { h, s } = rgbToHsv(cr, cg, cb);
  if (s < 0.20) {
    return "white";
  }

  if (h < 15 || h >= 345) return "red";
  if (h < 45) return "orange";
  if (h < 75) return "yellow";
  if (h < 155) return "green";
  if (h < 205) return "cyan";
  if (h < 260) return "blue";
  if (h < 290) return "purple";
  return "magenta";
}

export function normalizeColorName(name: string): CanonicalColorName | null {
  const key = name.trim().toLowerCase();
  return COLOR_ALIASES[key] ?? null;
}

export function matchesColorName(rgb: RgbColor, expectedName: string): boolean {
  const target = normalizeColorName(expectedName);
  if (!target) return false;
  return classifyRgbColor(rgb.r, rgb.g, rgb.b) === target;
}

export function matchesRgb(
  actual: RgbColor,
  r: number,
  g: number,
  b: number,
  tolerance: number = 5,
): boolean {
  return (
    Math.abs(actual.r - r) <= tolerance &&
    Math.abs(actual.g - g) <= tolerance &&
    Math.abs(actual.b - b) <= tolerance
  );
}
