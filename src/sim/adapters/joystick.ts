import type { WaitHelper } from "../../runtime/wait.ts";

export type JoystickDirectionInput = "up" | "down" | "left" | "right" | "center";
export type JoystickDirectionLabel = "Up" | "Down" | "Left" | "Right" | "Center";

export interface JoystickModuleAdapter {
  readonly type: "joystick";
  readonly pins: string[];
  move(direction: JoystickDirectionInput): void;
  release(): void;
  hold(direction: JoystickDirectionInput, durationMs: number): Promise<void>;
  setXY(x: number, y: number): void;
  direction(): JoystickDirectionLabel;
  xy(): { x: number; y: number };
}

export function createJoystickAdapter(
  mod: any,
  getBoard: () => any,
  wait: WaitHelper,
  onLog?: (msg: string) => void,
): JoystickModuleAdapter {
  const pins = Array.isArray(mod.pins) ? [...mod.pins] : [];

  const flushDisplay = () => {
    try {
      getBoard()?.updateSubscribers?.();
    } catch {
      // ignore
    }
  };

  const applyDirection = (dir: JoystickDirectionInput) => {
    const key = dir.toLowerCase();
    const maxR = Number(mod.maxRadius ?? 12);
    mod.stopSpring?.();
    if (key === "up") {
      mod.applyOffset?.(0, -maxR, 512, 1023);
    } else if (key === "down") {
      mod.applyOffset?.(0, maxR, 512, 0);
    } else if (key === "left") {
      mod.applyOffset?.(-maxR, 0, 0, 512);
    } else if (key === "right") {
      mod.applyOffset?.(maxR, 0, 1023, 512);
    } else if (key === "center") {
      mod.applyOffset?.(0, 0, 512, 512);
    } else {
      throw new Error(`Unknown joystick direction "${dir}"`);
    }
    flushDisplay();
  };

  return {
    type: "joystick",
    pins,
    move(dir: JoystickDirectionInput): void {
      onLog?.(`rocker.move(${dir})`);
      applyDirection(dir);
    },
    release(): void {
      onLog?.("rocker.release()");
      applyDirection("center");
    },
    async hold(dir: JoystickDirectionInput, durationMs: number): Promise<void> {
      onLog?.(`rocker.hold(${dir}, ${durationMs}ms)`);
      applyDirection(dir);
      await wait(durationMs);
      applyDirection("center");
    },
    setXY(x: number, y: number): void {
      const cx = Math.max(0, Math.min(1023, Math.round(x)));
      const cy = Math.max(0, Math.min(1023, Math.round(y)));
      onLog?.(`rocker.setXY(${cx}, ${cy})`);
      const maxR = Number(mod.maxRadius ?? 12);
      const dx = ((cx - 512) / 512) * maxR;
      const dy = -((cy - 512) / 512) * maxR;
      mod.stopSpring?.();
      mod.applyOffset?.(dx, dy, cx, cy);
      flushDisplay();
    },
    direction(): JoystickDirectionLabel {
      if (typeof mod.getDirectionLabel === "function") {
        return mod.getDirectionLabel() as JoystickDirectionLabel;
      }
      const x = Number(mod.xVal ?? 512);
      const y = Number(mod.yVal ?? 512);
      if (x < 100) return "Left";
      if (x > 700) return "Right";
      if (y < 100) return "Down";
      if (y > 700) return "Up";
      return "Center";
    },
    xy(): { x: number; y: number } {
      return {
        x: Number(mod.xVal ?? 512),
        y: Number(mod.yVal ?? 512),
      };
    },
  };
}
