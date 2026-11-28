import {
  decodeDigitMasks,
  formatTm1650Text,
  parseTm1650Number,
  tm1650Shows,
  type Tm1650Digit,
  type Tm1650ShowsOptions,
  type Tm1650TextOptions,
} from "../../utils/tm1650.ts";

export interface Tm1650ModuleAdapter {
  readonly type: "tm1650";
  readonly pins: string[];
  text(options?: Tm1650TextOptions): string;
  shows(expected: string | number, options?: Tm1650ShowsOptions): boolean;
  number(): number | null;
  isOn(): boolean;
  intensity(): number;
  digits(): Tm1650Digit[];
}

export function createTm1650Adapter(mod: any): Tm1650ModuleAdapter {
  const pins = Array.isArray(mod.pins) ? [...mod.pins] : ["P19", "P20"];

  const readDigits = (): Tm1650Digit[] => {
    const masks = Array.isArray(mod.digitMasks) ? mod.digitMasks : [0, 0, 0, 0];
    return decodeDigitMasks(masks);
  };

  const readDisplayOn = (): boolean => {
    return mod.displayOn !== false;
  };

  return {
    type: "tm1650",
    pins,
    text(options: Tm1650TextOptions = {}): string {
      return formatTm1650Text(readDigits(), readDisplayOn(), options);
    },
    shows(expected: string | number, options: Tm1650ShowsOptions = {}): boolean {
      return tm1650Shows(readDigits(), readDisplayOn(), expected, options);
    },
    number(): number | null {
      return parseTm1650Number(readDigits(), readDisplayOn());
    },
    isOn(): boolean {
      return readDisplayOn();
    },
    intensity(): number {
      return Number(mod.intensity ?? 3);
    },
    digits: readDigits,
  };
}
