import type { SimBridgeSession } from "../bridge/editorBridge.ts";
import type { WaitHelper } from "../runtime/wait.ts";
import { attachAudioSpies, createSoundApi, type SoundApi } from "./audioSpy.ts";
import { createLedApi, type LedApi } from "./led.ts";
import { createMicrobitApi, type MicrobitApi } from "./microbit.ts";
import { createPinsApi, type PinsApi } from "./pins.ts";
import {
  describeAllModules,
  filterRawModules,
  getSpawnedRawModules,
  parseModuleSelector,
  selectModuleOrThrow,
  wrapRawModule,
  type ModuleDescriptor,
  type ModuleFilter,
} from "./adapters/registry.ts";

export interface WaitForModuleOptions {
  timeoutMs?: number;
  intervalMs?: number;
  message?: string;
}

export interface SimDriver {
  module(type: string, indexOrFilter?: number | ModuleFilter): any;
  tryModule(type: string, indexOrFilter?: number | ModuleFilter): any | null;
  modules(type: string, filter?: Omit<ModuleFilter, "index">): any[];
  hasModule(type: string, indexOrFilter?: number | ModuleFilter): boolean;
  countModules(type: string, filter?: Omit<ModuleFilter, "index">): number;
  listModules(): ModuleDescriptor[];
  waitForModule(
    type: string,
    indexOrFilter?: number | ModuleFilter | WaitForModuleOptions,
    options?: WaitForModuleOptions,
  ): Promise<any>;
  reset(startupWaitMs?: number): Promise<void>;
  readonly led: LedApi;
  readonly sound: SoundApi;
  readonly pins: PinsApi;
  readonly microbit: MicrobitApi;
}

export function createSimDriver(
  session: SimBridgeSession,
  wait: WaitHelper,
  defaultStartupWaitMs: number = 400,
  onLog?: (msg: string) => void,
): SimDriver {
  attachAudioSpies(session.getSimWin());
  session.onReset((simWin) => {
    attachAudioSpies(simWin);
  });

  const getSimWin = () => session.getSimWin();
  const getBoard = () => session.getBoard();
  const getMgr = () => session.getModuleManager();

  const tryModule = (type: string, indexOrFilter: number | ModuleFilter = 1): any | null => {
    const sel = parseModuleSelector(type, indexOrFilter);
    const matches = filterRawModules(getSpawnedRawModules(getMgr()), sel);
    const found = matches[sel.index - 1];
    if (!found) return null;
    return wrapRawModule(found, getBoard, wait, onLog);
  };

  return {
    module(type: string, indexOrFilter: number | ModuleFilter = 1) {
      return selectModuleOrThrow(getMgr(), type, indexOrFilter, getBoard, wait, onLog);
    },

    tryModule,

    modules(type: string, filter: Omit<ModuleFilter, "index"> = {}): any[] {
      const sel = parseModuleSelector(type, { ...filter, index: 1 });
      const matches = filterRawModules(getSpawnedRawModules(getMgr()), sel);
      return matches.map((m) => wrapRawModule(m, getBoard, wait, onLog));
    },

    hasModule(type: string, indexOrFilter: number | ModuleFilter = 1): boolean {
      return tryModule(type, indexOrFilter) !== null;
    },

    countModules(type: string, filter: Omit<ModuleFilter, "index"> = {}): number {
      const sel = parseModuleSelector(type, { ...filter, index: 1 });
      return filterRawModules(getSpawnedRawModules(getMgr()), sel).length;
    },

    listModules(): ModuleDescriptor[] {
      return describeAllModules(getMgr());
    },

    async waitForModule(
      type: string,
      indexOrFilter: number | ModuleFilter | WaitForModuleOptions = 1,
      options?: WaitForModuleOptions,
    ): Promise<any> {
      let selectorArg: number | ModuleFilter = 1;
      let waitOpts: WaitForModuleOptions = options ?? {};

      if (
        typeof indexOrFilter === "object" &&
        indexOrFilter !== null &&
        ("timeoutMs" in indexOrFilter || "intervalMs" in indexOrFilter || "message" in indexOrFilter)
      ) {
        waitOpts = indexOrFilter as WaitForModuleOptions;
      } else {
        selectorArg = indexOrFilter as number | ModuleFilter;
      }

      const sel = parseModuleSelector(type, selectorArg);
      return wait.until(
        () => tryModule(type, selectorArg),
        {
          timeoutMs: waitOpts.timeoutMs ?? 2000,
          intervalMs: waitOpts.intervalMs ?? 50,
          message:
            waitOpts.message ??
            `Timed out waiting for module "${type}" #${sel.index} to spawn`,
        },
      );
    },

    async reset(startupWaitMs: number = defaultStartupWaitMs): Promise<void> {
      onLog?.("sim.reset()");
      await session.reset(startupWaitMs);
    },

    led: createLedApi(getBoard),
    sound: createSoundApi(getSimWin, getBoard, wait),
    pins: createPinsApi(getBoard),
    microbit: createMicrobitApi(getBoard, wait, onLog),
  };
}
