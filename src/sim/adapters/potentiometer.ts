export interface PotentiometerModuleAdapter {
  readonly type: "potentiometer";
  readonly pins: string[];
  setValue(val: number): void;
  setPercent(percent: number): void;
  value(): number;
}

export function createPotentiometerAdapter(
  mod: any,
  getBoard: () => any,
  onLog?: (msg: string) => void,
): PotentiometerModuleAdapter {
  const pins = Array.isArray(mod.pins) ? [...mod.pins] : [];

  return {
    type: "potentiometer",
    pins,
    setValue(val: number): void {
      const clamped = Math.max(0, Math.min(1023, Math.round(val)));
      onLog?.(`potentiometer.setValue(${clamped})`);
      mod.setValue?.(clamped);
      try {
        getBoard()?.updateSubscribers?.();
      } catch {
        // ignore
      }
    },
    setPercent(percent: number): void {
      const clampedPct = Math.max(0, Math.min(100, percent));
      const mapped = Math.round((clampedPct / 100) * 1023);
      this.setValue(mapped);
    },
    value(): number {
      return Number(mod.currentValue ?? 0);
    },
  };
}
