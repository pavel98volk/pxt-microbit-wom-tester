import {
  classifyRgbColor,
  matchesColorName,
  matchesRgb,
  type CanonicalColorName,
  type RgbColor,
} from "../../utils/color.ts";
import { resolveBoardPin } from "../pins.ts";

export interface RgbModuleAdapter {
  readonly type: "rgb";
  readonly pins: string[];
  rgb(): RgbColor;
  isRgb(r: number, g: number, b: number, tolerance?: number): boolean;
  isOff(): boolean;
  colorName(): CanonicalColorName;
  isColor(name: string): boolean;
}

function pinToByte(board: any, pinName: string): number {
  const pin = resolveBoardPin(board, pinName);
  const raw = Number(pin?.value ?? 0);
  const clamped = Math.max(0, Math.min(1023, raw));
  return Math.round((clamped / 1023) * 255);
}

export function createRgbAdapter(mod: any, getBoard: () => any): RgbModuleAdapter {
  const pins = Array.isArray(mod.pins) ? [...mod.pins] : ["P12", "P13", "P14"];

  const readRgb = (): RgbColor => {
    const board = getBoard();
    // P13 = Red, P14 = Green, P12 = Blue (SIM_INTERNALS.md §3.2)
    return {
      r: pinToByte(board, "P13"),
      g: pinToByte(board, "P14"),
      b: pinToByte(board, "P12"),
    };
  };

  return {
    type: "rgb",
    pins,
    rgb: readRgb,
    isRgb(r: number, g: number, b: number, tolerance: number = 5): boolean {
      return matchesRgb(readRgb(), r, g, b, tolerance);
    },
    isOff(): boolean {
      return classifyRgbColor(readRgb().r, readRgb().g, readRgb().b) === "off";
    },
    colorName(): CanonicalColorName {
      const { r, g, b } = readRgb();
      return classifyRgbColor(r, g, b);
    },
    isColor(name: string): boolean {
      return matchesColorName(readRgb(), name);
    },
  };
}
