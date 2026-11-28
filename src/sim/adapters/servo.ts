import { resolveBoardPin } from "../pins.ts";

export type ServoMode = "360" | "270" | "continuous";
export type ServoDirection = "cw" | "ccw" | "stopped";

export interface ServoModuleAdapter {
  readonly type: "servo";
  readonly pins: string[];
  servoType(): ServoMode;
  angle(): number;
  targetAngle(): number;
  rpm(): number;
  direction(): ServoDirection;
  pulse(): number | null;
}

export function createServoAdapter(mod: any, getBoard: () => any): ServoModuleAdapter {
  const pins = Array.isArray(mod.pins) ? [...mod.pins] : [];

  return {
    type: "servo",
    pins,
    servoType(): ServoMode {
      const m = mod.mode;
      if (m === "270" || m === "continuous") return m;
      return "360";
    },
    angle(): number {
      return Number(mod.currentAngle ?? 0);
    },
    targetAngle(): number {
      return Number(mod.targetAngle ?? 0);
    },
    rpm(): number {
      return Number(mod.targetRpm ?? 0);
    },
    direction(): ServoDirection {
      const rpm = Number(mod.targetRpm ?? 0);
      if (rpm > 0) return "cw";
      if (rpm < 0) return "ccw";
      return "stopped";
    },
    pulse(): number | null {
      const pinName = pins[0];
      if (!pinName) return null;
      const p = resolveBoardPin(getBoard(), pinName);
      return p?.womServoPulse ?? null;
    },
  };
}
