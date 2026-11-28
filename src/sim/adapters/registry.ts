import { AssertionError } from "../../runtime/expect.ts";
import type { WaitHelper } from "../../runtime/wait.ts";
import { createButtonAdapter } from "./button.ts";
import { createColorAdapter } from "./color.ts";
import { createDht11Adapter } from "./dht11.ts";
import { createIrAdapter } from "./ir.ts";
import { createJoystickAdapter } from "./joystick.ts";
import { createLightAdapter } from "./light.ts";
import { createPirAdapter } from "./pir.ts";
import { createPotentiometerAdapter } from "./potentiometer.ts";
import { createRgbAdapter } from "./rgb.ts";
import { createServoAdapter, type ServoMode } from "./servo.ts";
import { createTm1650Adapter } from "./tm1650.ts";
import { createUltrasonicAdapter } from "./ultrasonic.ts";

export interface ModuleFilter {
  index?: number;
  servoType?: ServoMode;
  pin?: string;
}

export interface ModuleDescriptor {
  type: string;
  index: number;
  pins: string[];
  servoType?: ServoMode;
}

export type CanonicalModuleType =
  | "rgb"
  | "tm1650"
  | "servo"
  | "joystick"
  | "button"
  | "color"
  | "ir"
  | "pir"
  | "potentiometer"
  | "light"
  | "ultrasonic"
  | "dht11";

const MODULE_ALIASES: Record<string, CanonicalModuleType> = {
  rgb: "rgb",
  rgbled: "rgb",
  tm1650: "tm1650",
  segment: "tm1650",
  display: "tm1650",
  servo: "servo",
  joystick: "joystick",
  rocker: "joystick",
  button: "button",
  wombutton: "button",
  color: "color",
  colorsensor: "color",
  colorrecognition: "color",
  ir: "ir",
  obstacle: "ir",
  pir: "pir",
  motion: "pir",
  potentiometer: "potentiometer",
  pot: "potentiometer",
  light: "light",
  photoresistor: "light",
  ultrasonic: "ultrasonic",
  distance: "ultrasonic",
  dht11: "dht11",
  temphumidity: "dht11",
};

export interface ParsedModuleSelector {
  canonicalType: CanonicalModuleType;
  servoType?: ServoMode;
  pin?: string;
  index: number;
}

export function parseModuleSelector(
  typeStr: string,
  indexOrFilter: number | ModuleFilter = 1,
): ParsedModuleSelector {
  const raw = typeStr.trim().toLowerCase();
  let baseType = raw;
  let selectorServoType: ServoMode | undefined;

  if (raw.startsWith("servo:")) {
    const sub = raw.slice("servo:".length);
    if (sub === "360" || sub === "270" || sub === "continuous") {
      baseType = "servo";
      selectorServoType = sub;
    } else {
      throw new Error(`Unknown servo sub-type "${typeStr}". Expected servo:360, servo:270, or servo:continuous.`);
    }
  }

  const canonicalType = MODULE_ALIASES[baseType];
  if (!canonicalType) {
    throw new Error(`Unknown WoM module type "${typeStr}".`);
  }

  let index = 1;
  let pin: string | undefined;

  if (typeof indexOrFilter === "number") {
    index = indexOrFilter;
  } else if (indexOrFilter && typeof indexOrFilter === "object") {
    if (indexOrFilter.index !== undefined) index = indexOrFilter.index;
    if (indexOrFilter.servoType !== undefined) selectorServoType = indexOrFilter.servoType;
    if (indexOrFilter.pin !== undefined) pin = indexOrFilter.pin.trim().toUpperCase();
  }

  if (!Number.isInteger(index) || index < 1) {
    throw new Error(`Module index must be a 1-based positive integer (got ${index})`);
  }

  return {
    canonicalType,
    servoType: selectorServoType,
    pin,
    index,
  };
}

export function getSpawnedRawModules(mgr: any): any[] {
  const map = mgr?.modulesByPinKey;
  if (!map || typeof map !== "object") return [];
  return Object.values(map);
}

export function filterRawModules(rawModules: any[], sel: ParsedModuleSelector): any[] {
  return rawModules.filter((mod) => {
    if (!mod || mod.moduleType !== sel.canonicalType) return false;
    if (sel.servoType !== undefined && mod.mode !== sel.servoType) return false;
    if (sel.pin !== undefined) {
      const pins: string[] = Array.isArray(mod.pins)
        ? mod.pins.map((p: string) => String(p).toUpperCase())
        : [];
      if (!pins.includes(sel.pin)) return false;
    }
    return true;
  });
}

export function wrapRawModule(
  mod: any,
  getBoard: () => any,
  wait: WaitHelper,
  onLog?: (msg: string) => void,
): any {
  switch (mod.moduleType as CanonicalModuleType) {
    case "rgb":
      return createRgbAdapter(mod, getBoard);
    case "tm1650":
      return createTm1650Adapter(mod);
    case "servo":
      return createServoAdapter(mod, getBoard);
    case "joystick":
      return createJoystickAdapter(mod, getBoard, wait, onLog);
    case "button":
      return createButtonAdapter(mod, getBoard, wait, onLog);
    case "color":
      return createColorAdapter(mod, getBoard, wait, onLog);
    case "ir":
      return createIrAdapter(mod, getBoard, wait, onLog);
    case "pir":
      return createPirAdapter(mod, getBoard, wait, onLog);
    case "potentiometer":
      return createPotentiometerAdapter(mod, getBoard, onLog);
    case "light":
      return createLightAdapter(mod, getBoard, onLog);
    case "ultrasonic":
      return createUltrasonicAdapter(mod, getBoard, onLog);
    case "dht11":
      return createDht11Adapter(mod, getBoard, onLog);
    default:
      throw new Error(`Unsupported moduleType "${String(mod.moduleType)}"`);
  }
}

export function describeAllModules(mgr: any): ModuleDescriptor[] {
  const raw = getSpawnedRawModules(mgr);
  const counters = new Map<string, number>();

  return raw.map((mod) => {
    const type = String(mod.moduleType ?? "unknown");
    const nextIdx = (counters.get(type) ?? 0) + 1;
    counters.set(type, nextIdx);

    const desc: ModuleDescriptor = {
      type,
      index: nextIdx,
      pins: Array.isArray(mod.pins) ? [...mod.pins] : [],
    };
    if (type === "servo") {
      desc.servoType = (mod.mode as ServoMode) ?? "360";
    }
    return desc;
  });
}

export function selectModuleOrThrow(
  mgr: any,
  typeStr: string,
  indexOrFilter: number | ModuleFilter,
  getBoard: () => any,
  wait: WaitHelper,
  onLog?: (msg: string) => void,
): any {
  const sel = parseModuleSelector(typeStr, indexOrFilter);
  const matches = filterRawModules(getSpawnedRawModules(mgr), sel);
  const found = matches[sel.index - 1];
  if (!found) {
    throw new AssertionError({
      matcher: "sim.module",
      detail: `Module "${typeStr}" #${sel.index} not found (spawned: ${matches.length})`,
      expected: true,
      actual: false,
    });
  }
  return wrapRawModule(found, getBoard, wait, onLog);
}
