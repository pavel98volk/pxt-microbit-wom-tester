export interface LedApi {
  isEnabled(): boolean;
  brightness(x: number, y: number): number;
  isLit(x: number, y: number): boolean;
  litCount(): number;
  isAllOff(): boolean;
  grid(): number[][];
  matches(pattern: string): boolean;
}

function assertCoord(val: number, name: string): void {
  if (!Number.isInteger(val) || val < 0 || val > 4) {
    throw new Error(`LED coordinate ${name} must be an integer in 0..4 (got ${val})`);
  }
}

export function createLedApi(getBoard: () => any): LedApi {
  const isEnabled = (): boolean => {
    const state = getBoard()?.ledMatrixState;
    return state ? state.disabled !== true : false;
  };

  const rawBrightness = (x: number, y: number): number => {
    assertCoord(x, "x");
    assertCoord(y, "y");
    const state = getBoard()?.ledMatrixState;
    const img = state?.image;
    if (!img) return 0;
    if (typeof img.get === "function") {
      return Number(img.get(x, y)) || 0;
    }
    const width = Number(img.width) || 5;
    return Number(img.data?.[y * width + x]) || 0;
  };

  const isLit = (x: number, y: number): boolean => {
    return isEnabled() && rawBrightness(x, y) > 0;
  };

  const grid = (): number[][] => {
    const rows: number[][] = [];
    for (let y = 0; y < 5; y++) {
      const row: number[] = [];
      for (let x = 0; x < 5; x++) {
        row.push(rawBrightness(x, y));
      }
      rows.push(row);
    }
    return rows;
  };

  return {
    isEnabled,
    brightness: rawBrightness,
    isLit,
    litCount(): number {
      if (!isEnabled()) return 0;
      let count = 0;
      for (let y = 0; y < 5; y++) {
        for (let x = 0; x < 5; x++) {
          if (rawBrightness(x, y) > 0) count++;
        }
      }
      return count;
    },
    isAllOff(): boolean {
      return this.litCount() === 0;
    },
    grid,
    matches(pattern: string): boolean {
      const lines = pattern
        .trim()
        .split(/\r?\n/)
        .map((line) => line.replace(/\s+/g, ""))
        .filter((line) => line.length > 0);

      if (lines.length !== 5 || lines.some((l) => l.length !== 5)) {
        throw new Error(
          `LED pattern must have 5 rows of 5 symbols ('#', '.', '?'). Received:\n${pattern}`,
        );
      }

      for (let y = 0; y < 5; y++) {
        for (let x = 0; x < 5; x++) {
          const ch = lines[y][x];
          if (ch === "?") continue;
          const lit = isLit(x, y);
          if (ch === "#" && !lit) return false;
          if (ch === "." && lit) return false;
          if (ch !== "#" && ch !== ".") {
            throw new Error(`Invalid LED pattern symbol '${ch}' (expected '#', '.', or '?')`);
          }
        }
      }
      return true;
    },
  };
}
