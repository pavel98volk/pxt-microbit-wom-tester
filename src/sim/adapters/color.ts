import type { WaitHelper } from "../../runtime/wait.ts";
import type { RgbColor } from "../../utils/color.ts";

export type ColorSensorTarget = "red" | "green" | "blue" | "yellow" | "none";

export interface ColorModuleAdapter {
  readonly type: "color";
  readonly pins: string[];
  show(color: ColorSensorTarget): void;
  clear(): void;
  showFor(color: ColorSensorTarget, durationMs: number): Promise<void>;
  showRgb(r: number, g: number, b: number): void;
  rgb(): RgbColor;
}

const ORIG_SAMPLE_KEY = "__womTesterOrigSampleRgb";
const CUSTOM_RGB_KEY = "__womTesterCustomRgb";

export function createColorAdapter(
  mod: any,
  getBoard: () => any,
  wait: WaitHelper,
  onLog?: (msg: string) => void,
): ColorModuleAdapter {
  const pins = Array.isArray(mod.pins) ? [...mod.pins] : ["P19", "P20"];

  const ensureSampleWrapper = () => {
    if (!mod[ORIG_SAMPLE_KEY] && typeof mod.sampleRgb === "function") {
      const origSample = mod.sampleRgb.bind(mod);
      mod[ORIG_SAMPLE_KEY] = origSample;
      mod.sampleRgb = (force?: boolean) => {
        const custom = mod[CUSTOM_RGB_KEY] as RgbColor | undefined;
        if (custom) {
          mod.currentR = custom.r;
          mod.currentG = custom.g;
          mod.currentB = custom.b;
          mod.centerSwatch?.setAttribute?.(
            "fill",
            `rgb(${custom.r}, ${custom.g}, ${custom.b})`,
          );
          return;
        }
        return origSample(force);
      };
    }
  };

  const parkAllBalls = () => {
    const floorY = Number(mod.floorY ?? 123);
    const balls = Array.isArray(mod.balls) ? mod.balls : [];
    for (const ball of balls) {
      ball.x = ball.homeX;
      ball.y = floorY;
      ball.vy = 0;
      ball.isDragging = false;
      ball.group?.setAttribute?.("transform", `translate(${ball.x}, ${ball.y})`);
      ball.circle?.setAttribute?.("stroke-width", "1.6");
    }
  };

  const clearCustomOverride = () => {
    delete mod[CUSTOM_RGB_KEY];
  };

  const clearBalls = () => {
    clearCustomOverride();
    parkAllBalls();
    mod.sampleRgb?.(true);
    try {
      getBoard()?.updateSubscribers?.();
    } catch {
      // ignore
    }
  };

  const showColor = (color: ColorSensorTarget) => {
    const norm = color.toLowerCase() as ColorSensorTarget;
    if (norm === "none") {
      onLog?.("color.clear()");
      clearBalls();
      return;
    }

    clearCustomOverride();
    parkAllBalls();
    const balls = Array.isArray(mod.balls) ? mod.balls : [];
    const targetBall = balls.find((b: any) => b.id === norm);
    if (!targetBall) {
      throw new Error(`Unknown color sensor target "${color}"`);
    }

    onLog?.(`color.show(${norm})`);
    if (typeof mod.bringBallToCenter === "function") {
      mod.bringBallToCenter(targetBall);
    } else {
      targetBall.x = mod.sensorCenterX ?? 74;
      targetBall.y = mod.sensorCenterY ?? 72;
      targetBall.vy = 0;
      targetBall.isDragging = true;
      mod.sampleRgb?.(true);
    }
    try {
      getBoard()?.updateSubscribers?.();
    } catch {
      // ignore
    }
  };

  return {
    type: "color",
    pins,
    show: showColor,
    clear(): void {
      onLog?.("color.clear()");
      clearBalls();
    },
    async showFor(color: ColorSensorTarget, durationMs: number): Promise<void> {
      showColor(color);
      await wait(durationMs);
      this.clear();
    },
    showRgb(r: number, g: number, b: number): void {
      const cr = Math.max(0, Math.min(255, Math.round(r)));
      const cg = Math.max(0, Math.min(255, Math.round(g)));
      const cb = Math.max(0, Math.min(255, Math.round(b)));
      onLog?.(`color.showRgb(${cr}, ${cg}, ${cb})`);
      ensureSampleWrapper();
      parkAllBalls();
      mod[CUSTOM_RGB_KEY] = { r: cr, g: cg, b: cb };
      mod.sampleRgb?.(true);
      try {
        getBoard()?.updateSubscribers?.();
      } catch {
        // ignore
      }
    },
    rgb(): RgbColor {
      return {
        r: Number(mod.currentR ?? 0),
        g: Number(mod.currentG ?? 0),
        b: Number(mod.currentB ?? 0),
      };
    },
  };
}
