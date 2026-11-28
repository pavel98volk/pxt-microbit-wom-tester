import type { WaitHelper } from "../../runtime/wait.ts";

export interface PirModuleAdapter {
  readonly type: "pir";
  readonly pins: string[];
  triggerMotion(): void;
  waveHand(durationMs: number): Promise<void>;
  setMotion(active: boolean): void;
  isMotionDetected(): boolean;
}

export function createPirAdapter(
  mod: any,
  getBoard: () => any,
  wait: WaitHelper,
  onLog?: (msg: string) => void,
): PirModuleAdapter {
  const pins = Array.isArray(mod.pins) ? [...mod.pins] : [];

  const trigger = () => {
    mod.internalEnergy = 1023;
    mod.updateMotionVisuals?.();
    mod.ensureDecayLoop?.();
    try {
      getBoard()?.updateSubscribers?.();
    } catch {
      // ignore
    }
  };

  const clear = () => {
    if (mod.decayAnimId !== null && mod.decayAnimId !== undefined) {
      try {
        cancelAnimationFrame(mod.decayAnimId);
      } catch {
        // ignore
      }
      mod.decayAnimId = null;
    }
    mod.internalEnergy = 0;
    mod.updateMotionVisuals?.();
    try {
      getBoard()?.updateSubscribers?.();
    } catch {
      // ignore
    }
  };

  return {
    type: "pir",
    pins,
    triggerMotion(): void {
      onLog?.("pir.triggerMotion()");
      trigger();
    },
    async waveHand(durationMs: number): Promise<void> {
      onLog?.(`pir.waveHand(${durationMs}ms)`);
      const stepMs = 50;
      const endAt = Date.now() + Math.max(0, durationMs);
      while (Date.now() < endAt) {
        if (typeof mod.rotateHandAroundCenter === "function") {
          mod.rotateHandAroundCenter(0.35);
        } else {
          trigger();
        }
        const remaining = endAt - Date.now();
        if (remaining <= 0) break;
        await wait(Math.min(stepMs, remaining));
      }
    },
    setMotion(active: boolean): void {
      onLog?.(`pir.setMotion(${active})`);
      if (active) {
        trigger();
      } else {
        clear();
      }
    },
    isMotionDetected(): boolean {
      return Boolean(mod.motionDetected);
    },
  };
}
