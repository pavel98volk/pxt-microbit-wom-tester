export interface Dht11ModuleAdapter {
  readonly type: "dht11";
  readonly pins: string[];
  setTemperature(celsius: number): void;
  setHumidity(percent: number): void;
  temperature(): number;
  humidity(): number;
}

export function createDht11Adapter(
  mod: any,
  getBoard: () => any,
  onLog?: (msg: string) => void,
): Dht11ModuleAdapter {
  const pins = Array.isArray(mod.pins) ? [...mod.pins] : [];

  return {
    type: "dht11",
    pins,
    setTemperature(celsius: number): void {
      const clamped = Math.max(0, Math.min(50, celsius));
      onLog?.(`dht11.setTemperature(${clamped})`);
      // Preserve humidity because WomDht11Module.setTemperature runs updateHumidityFromPhysics()
      const prevHum = Number(mod.humidity ?? 60);
      mod.setTemperature?.(clamped);
      mod.setHumidity?.(prevHum);
      try {
        getBoard()?.updateSubscribers?.();
      } catch {
        // ignore
      }
    },
    setHumidity(percent: number): void {
      const clamped = Math.max(0, Math.min(100, percent));
      onLog?.(`dht11.setHumidity(${clamped})`);
      mod.setHumidity?.(clamped);
      try {
        getBoard()?.updateSubscribers?.();
      } catch {
        // ignore
      }
    },
    temperature(): number {
      return Number(mod.tempC ?? 25);
    },
    humidity(): number {
      return Number(mod.humidity ?? 60);
    },
  };
}
