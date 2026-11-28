import type { WaitHelper } from "../runtime/wait.ts";

export type MicrobitButtonName = "A" | "B" | "AB";

export type MicrobitGestureName =
  | "shake"
  | "logoUp"
  | "logoDown"
  | "screenUp"
  | "screenDown"
  | "tiltLeft"
  | "tiltRight"
  | "freeFall"
  | "3g"
  | "6g"
  | "8g";

export interface PressableInput {
  press(): void;
  release(): void;
  click(holdMs?: number): Promise<void>;
}

export interface MicrobitApi {
  button(name: MicrobitButtonName): PressableInput;
  readonly logo: PressableInput;
  shake(): void;
  gesture(name: MicrobitGestureName): void;
  setAccelerometer(x: number, y: number, z: number): void;
  setTemperature(celsius: number): void;
  setLightLevel(level: number): void;
  setSoundLevel(level: number): void;
  setCompassHeading(degrees: number): void;
}

const GESTURE_CODES: Record<MicrobitGestureName, number> = {
  logoUp: 1,
  logoDown: 2,
  tiltLeft: 3,
  tiltRight: 4,
  screenUp: 5,
  screenDown: 6,
  freeFall: 7,
  "3g": 8,
  "6g": 9,
  "8g": 10,
  shake: 11,
};

const MICROBIT_ID_LOGO = 121;
const EVT_DOWN = 1;
const EVT_UP = 2;
const EVT_CLICK = 3;

export function createMicrobitApi(
  getBoard: () => any,
  wait: WaitHelper,
  onLog?: (msg: string) => void,
): MicrobitApi {
  const triggerDisplay = (board: any) => {
    try {
      board?.updateSubscribers?.();
    } catch {
      // ignore
    }
  };

  const button = (name: MicrobitButtonName): PressableInput => {
    const key = name.toUpperCase() as MicrobitButtonName;
    if (key !== "A" && key !== "B" && key !== "AB") {
      throw new Error(`Unknown micro:bit button "${name}". Expected "A", "B", or "AB".`);
    }

    const press = () => {
      const b = getBoard();
      const pair = b?.buttonPairState;
      if (!pair) throw new Error("micro:bit buttonPairState unavailable");
      onLog?.(`microbit.button(${key}).press()`);

      if (key === "AB") {
        b.usesButtonAB = true;
        if (pair.aBtn) pair.aBtn.pressed = true;
        if (pair.bBtn) pair.bBtn.pressed = true;
        if (pair.abBtn) pair.abBtn.pressed = true;
        b.bus?.queue(pair.abBtn?.id ?? 3, EVT_DOWN);
      } else {
        const btn = key === "A" ? pair.aBtn : pair.bBtn;
        const id = btn?.id ?? (key === "A" ? 1 : 2);
        if (btn) btn.pressed = true;
        b.bus?.queue(id, EVT_DOWN);
      }
      triggerDisplay(b);
    };

    const release = () => {
      const b = getBoard();
      const pair = b?.buttonPairState;
      if (!pair) throw new Error("micro:bit buttonPairState unavailable");
      onLog?.(`microbit.button(${key}).release()`);

      if (key === "AB") {
        if (pair.aBtn) pair.aBtn.pressed = false;
        if (pair.bBtn) pair.bBtn.pressed = false;
        if (pair.abBtn) pair.abBtn.pressed = false;
        const id = pair.abBtn?.id ?? 3;
        b.bus?.queue(id, EVT_UP);
        b.bus?.queue(id, EVT_CLICK);
      } else {
        const btn = key === "A" ? pair.aBtn : pair.bBtn;
        const id = btn?.id ?? (key === "A" ? 1 : 2);
        if (btn) btn.pressed = false;
        b.bus?.queue(id, EVT_UP);
        b.bus?.queue(id, EVT_CLICK);
      }
      triggerDisplay(b);
    };

    const click = async (holdMs: number = 100) => {
      press();
      await wait(holdMs);
      release();
    };

    return { press, release, click };
  };

  const logo: PressableInput = {
    press() {
      const b = getBoard();
      b.ensureHardwareVersion?.(2);
      onLog?.("microbit.logo.press()");
      if (b.logoTouch) {
        b.logoTouch.pressed = true;
      }
      b.bus?.queue(MICROBIT_ID_LOGO, EVT_DOWN);
      triggerDisplay(b);
    },

    release() {
      const b = getBoard();
      b.ensureHardwareVersion?.(2);
      onLog?.("microbit.logo.release()");
      if (b.logoTouch) {
        b.logoTouch.pressed = false;
      }
      b.bus?.queue(MICROBIT_ID_LOGO, EVT_UP);
      b.bus?.queue(MICROBIT_ID_LOGO, EVT_CLICK);
      triggerDisplay(b);
    },

    async click(holdMs: number = 100) {
      this.press();
      await wait(holdMs);
      this.release();
    },
  };

  const gesture = (name: MicrobitGestureName) => {
    const code = GESTURE_CODES[name];
    if (code === undefined) {
      throw new Error(`Unknown micro:bit gesture "${name}"`);
    }
    const b = getBoard();
    const acc = b?.accelerometerState?.accelerometer;
    if (!acc) throw new Error("micro:bit accelerometer unavailable");
    onLog?.(`microbit.gesture(${name})`);
    acc.activate?.();
    acc.forceGesture?.(code);
    triggerDisplay(b);
  };

  return {
    button,
    logo,
    shake() {
      gesture("shake");
    },
    gesture,
    setAccelerometer(x: number, y: number, z: number) {
      const b = getBoard();
      const acc = b?.accelerometerState?.accelerometer;
      if (!acc) throw new Error("micro:bit accelerometer unavailable");
      onLog?.(`microbit.setAccelerometer(${x}, ${y}, ${z})`);
      acc.activate?.();
      // SIMPLE_CARTESIAN negates sample.x and sample.y
      acc.update?.(-x, -y, z);
      triggerDisplay(b);
    },
    setTemperature(celsius: number) {
      const b = getBoard();
      if (!b?.thermometerState) throw new Error("micro:bit thermometerState unavailable");
      onLog?.(`microbit.setTemperature(${celsius})`);
      b.thermometerState.usesTemperature = true;
      b.thermometerState.temperature = Math.max(-5, Math.min(50, celsius));
      triggerDisplay(b);
    },
    setLightLevel(level: number) {
      const b = getBoard();
      if (!b?.lightSensorState) throw new Error("micro:bit lightSensorState unavailable");
      onLog?.(`microbit.setLightLevel(${level})`);
      b.lightSensorState.usesLightLevel = true;
      b.lightSensorState.lightLevel = Math.max(0, Math.min(255, Math.round(level)));
      triggerDisplay(b);
    },
    setSoundLevel(level: number) {
      const b = getBoard();
      b.ensureHardwareVersion?.(2);
      if (!b?.microphoneState) throw new Error("micro:bit microphoneState unavailable");
      onLog?.(`microbit.setSoundLevel(${level})`);
      b.microphoneState.setUsed?.();
      b.microphoneState.setLevel?.(Math.max(0, Math.min(255, Math.round(level))));
      triggerDisplay(b);
    },
    setCompassHeading(degrees: number) {
      const b = getBoard();
      if (!b?.compassState) throw new Error("micro:bit compassState unavailable");
      onLog?.(`microbit.setCompassHeading(${degrees})`);
      b.compassState.usesHeading = true;
      const norm = ((degrees % 360) + 360) % 360;
      b.compassState.heading = norm;
      triggerDisplay(b);
    },
  };
}
