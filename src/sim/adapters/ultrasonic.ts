export interface UltrasonicModuleAdapter {
  readonly type: "ultrasonic";
  readonly pins: string[];
  setDistance(cm: number): void;
  distance(): number;
}

export function createUltrasonicAdapter(
  mod: any,
  getBoard: () => any,
  onLog?: (msg: string) => void,
): UltrasonicModuleAdapter {
  const pins = Array.isArray(mod.pins) ? [...mod.pins] : [];

  return {
    type: "ultrasonic",
    pins,
    setDistance(cm: number): void {
      const clamped = Math.max(0, Math.min(300, cm));
      onLog?.(`ultrasonic.setDistance(${clamped})`);
      mod.setDistance?.(clamped);
      try {
        getBoard()?.updateSubscribers?.();
      } catch {
        // ignore
      }
    },
    distance(): number {
      return Number(mod.distanceCm ?? 0);
    },
  };
}
