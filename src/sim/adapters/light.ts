export interface LightModuleAdapter {
  readonly type: "light";
  readonly pins: string[];
  setLevel(level: number): void;
  level(): number;
}

export function createLightAdapter(
  mod: any,
  getBoard: () => any,
  onLog?: (msg: string) => void,
): LightModuleAdapter {
  const pins = Array.isArray(mod.pins) ? [...mod.pins] : [];

  return {
    type: "light",
    pins,
    setLevel(level: number): void {
      const clamped = Math.max(0, Math.min(1023, Math.round(level)));
      onLog?.(`light.setLevel(${clamped})`);
      mod.setLightLevel?.(clamped);
      try {
        getBoard()?.updateSubscribers?.();
      } catch {
        // ignore
      }
    },
    level(): number {
      return Number(mod.lightLevel ?? 0);
    },
  };
}
