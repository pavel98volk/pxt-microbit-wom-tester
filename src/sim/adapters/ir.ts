import type { WaitHelper } from "../../runtime/wait.ts";

export interface IrModuleAdapter {
  readonly type: "ir";
  readonly pins: string[];
  setObstacle(detected: boolean): void;
  triggerFor(durationMs: number): Promise<void>;
  hasObstacle(): boolean;
}

export function createIrAdapter(
  mod: any,
  getBoard: () => any,
  wait: WaitHelper,
  onLog?: (msg: string) => void,
): IrModuleAdapter {
  const pins = Array.isArray(mod.pins) ? [...mod.pins] : [];

  const setDetected = (detected: boolean) => {
    mod.isHovering = Boolean(detected);
    mod.refreshDetectionState?.();
    try {
      getBoard()?.updateSubscribers?.();
    } catch {
      // ignore
    }
  };

  return {
    type: "ir",
    pins,
    setObstacle(detected: boolean): void {
      onLog?.(`ir.setObstacle(${detected})`);
      setDetected(detected);
    },
    async triggerFor(durationMs: number): Promise<void> {
      this.setObstacle(true);
      await wait(durationMs);
      this.setObstacle(false);
    },
    hasObstacle(): boolean {
      return Boolean(mod.isHovering);
    },
  };
}
