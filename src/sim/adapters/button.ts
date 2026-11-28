import type { WaitHelper } from "../../runtime/wait.ts";

export interface ButtonModuleAdapter {
  readonly type: "button";
  readonly pins: string[];
  press(): void;
  release(): void;
  click(holdMs?: number): Promise<void>;
  isPressed(): boolean;
}

export function createButtonAdapter(
  mod: any,
  getBoard: () => any,
  wait: WaitHelper,
  onLog?: (msg: string) => void,
): ButtonModuleAdapter {
  const pins = Array.isArray(mod.pins) ? [...mod.pins] : [];

  const setPressed = (pressed: boolean) => {
    mod.isMousePressed = pressed;
    mod.refreshPressedState?.();
    try {
      getBoard()?.updateSubscribers?.();
    } catch {
      // ignore
    }
  };

  return {
    type: "button",
    pins,
    press(): void {
      onLog?.(`button(${pins[0] ?? "?"}).press()`);
      setPressed(true);
    },
    release(): void {
      onLog?.(`button(${pins[0] ?? "?"}).release()`);
      setPressed(false);
    },
    async click(holdMs: number = 100): Promise<void> {
      this.press();
      await wait(holdMs);
      this.release();
    },
    isPressed(): boolean {
      return Boolean(mod.isMousePressed);
    },
  };
}
