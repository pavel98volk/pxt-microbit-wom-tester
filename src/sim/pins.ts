export interface PinsApi {
  digitalRead(pin: string): 0 | 1;
  analogRead(pin: string): number;
  servoPulse(pin: string): number | null;
}

const PIN_IDS: Record<string, number> = {
  P19: 119,
  P20: 120,
};
for (let i = 0; i <= 16; i++) {
  PIN_IDS[`P${i}`] = 100 + i;
}

export function resolveBoardPin(board: any, pinName: string): any | null {
  const norm = pinName.trim().toUpperCase();
  const id = PIN_IDS[norm];
  const ec = board?.edgeConnectorState;
  if (!ec || id === undefined) return null;

  if (typeof ec.getPin === "function") {
    const p = ec.getPin(id);
    if (p) return p;
  }
  if (Array.isArray(ec.pins)) {
    const idx = norm === "P19" ? 19 : norm === "P20" ? 20 : Number(norm.slice(1));
    if (Number.isInteger(idx) && ec.pins[idx]) {
      return ec.pins[idx];
    }
    return ec.pins.find((p: any) => p?.id === id) ?? null;
  }
  return null;
}

export function createPinsApi(getBoard: () => any): PinsApi {
  return {
    digitalRead(pin: string): 0 | 1 {
      const p = resolveBoardPin(getBoard(), pin);
      if (!p) throw new Error(`Unknown or unavailable pin "${pin}"`);
      if (p.womDigitalValue !== undefined && p.womDigitalValue >= 0) {
        return p.womDigitalValue ? 1 : 0;
      }
      return p.value > 100 ? 1 : 0;
    },

    analogRead(pin: string): number {
      const p = resolveBoardPin(getBoard(), pin);
      if (!p) throw new Error(`Unknown or unavailable pin "${pin}"`);
      if (p.womAnalogValue !== undefined) {
        return Number(p.womAnalogValue) || 0;
      }
      return Number(p.value) || 0;
    },

    servoPulse(pin: string): number | null {
      const p = resolveBoardPin(getBoard(), pin);
      if (!p) throw new Error(`Unknown or unavailable pin "${pin}"`);
      return p.womServoPulse ?? null;
    },
  };
}
