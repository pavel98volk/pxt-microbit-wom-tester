import type { ProjectFiles } from "../analyzer/types.ts";
import { sleep, TestAbortedError } from "../runtime/wait.ts";
import type { ParsedProjectUrl } from "../utils/url.ts";
import {
  cleanupNewProjects,
  DEFAULT_IDB_NAME,
  readProjectFromIdb,
  resolveWorkspaceDbName,
  snapshotHeaderIds,
} from "./idb.ts";
import { decodeProjectHash } from "./lzma.ts";

export interface SimBridgeSession {
  editorFrame: HTMLIFrameElement;
  editorWin: Window;
  getSimWin(): Window;
  getBoard(): any;
  getModuleManager(): any;
  projectFiles: ProjectFiles;
  reset(startupWaitMs?: number): Promise<void>;
  cleanup(): Promise<string[]>;
  onReset(listener: (simWin: Window) => void): void;
}

export interface MountEditorOptions {
  container: HTMLElement;
  parsedUrl: ParsedProjectUrl;
  bootTimeoutMs?: number;
  signal?: AbortSignal;
  onStatus?: (msg: string) => void;
}

function findSimIframe(editorWin: Window): HTMLIFrameElement | null {
  try {
    return editorWin.document.querySelector<HTMLIFrameElement>('iframe[src*="simulator.html"]');
  } catch {
    return null;
  }
}

function getReadySimWindow(editorWin: Window): { simWin: Window; board: any; mgr: any } | null {
  const simFrame = findSimIframe(editorWin);
  const simWin = simFrame?.contentWindow;
  if (!simWin) return null;

  try {
    const pxsim = (simWin as unknown as { pxsim?: any }).pxsim;
    if (!pxsim?.runtime?.running) return null;
    const board = typeof pxsim.board === "function" ? pxsim.board() : null;
    if (!board) return null;
    const mgr = pxsim.visuals?.WomModuleManager?.getActive?.();
    if (!mgr) return null;
    return { simWin, board, mgr };
  } catch {
    return null;
  }
}

export async function mountEditorAndBootSim(
  options: MountEditorOptions,
): Promise<SimBridgeSession> {
  const { container, parsedUrl, bootTimeoutMs = 45_000, signal, onStatus } = options;

  onStatus?.("Snapshotting IndexedDB workspace headers...");
  const preExistingIds = await snapshotHeaderIds(DEFAULT_IDB_NAME);
  let resolvedDbName = DEFAULT_IDB_NAME;

  // Replace any previous #editor-frame cleanly
  container.innerHTML = "";

  const iframe = document.createElement("iframe");
  iframe.id = "editor-frame";
  iframe.title = "MakeCode micro:bit WoM Simulator";
  iframe.allow = "autoplay; microphone; camera";
  // Keep visible with non-zero dimensions so Chromium never throttles rAF
  iframe.style.width = "100%";
  iframe.style.height = "100%";
  iframe.style.border = "0";
  iframe.style.display = "block";

  onStatus?.("Mounting MakeCode editor & simulator...");
  container.appendChild(iframe);
  iframe.src = parsedUrl.iframePath;

  const deadline = Date.now() + bootTimeoutMs;
  let projectFiles: ProjectFiles | null = null;
  let currentSimWin: Window | null = null;
  let currentBoard: any = null;
  let currentMgr: any = null;
  let fastPathAttempted = false;

  while (Date.now() < deadline) {
    if (signal?.aborted) {
      await cleanupNewProjects(resolvedDbName, preExistingIds);
      throw new TestAbortedError();
    }

    const editorWin = iframe.contentWindow;
    if (editorWin) {
      resolvedDbName = resolveWorkspaceDbName(editorWin);

      if (!projectFiles) {
        if (parsedUrl.kind === "project" && parsedUrl.projectHashPayload && !fastPathAttempted) {
          const hasLzma = Boolean((editorWin as unknown as { pxt?: { lzmaDecompressAsync?: unknown } }).pxt?.lzmaDecompressAsync);
          if (hasLzma) {
            fastPathAttempted = true;
            projectFiles = await decodeProjectHash(editorWin, parsedUrl.projectHashPayload);
            if (projectFiles) {
              onStatus?.("Decoded project sources via LZMA fast-path.");
            }
          }
        }

        if (!projectFiles) {
          const fromIdb = await readProjectFromIdb(resolvedDbName, preExistingIds);
          if (fromIdb) {
            projectFiles = fromIdb.files;
            onStatus?.("Extracted project sources from IndexedDB.");
          }
        }
      }

      const ready = getReadySimWindow(editorWin);
      if (ready) {
        currentSimWin = ready.simWin;
        currentBoard = ready.board;
        currentMgr = ready.mgr;
      }

      if (projectFiles && currentSimWin && currentBoard && currentMgr) {
        break;
      }
    }

    await sleep(150, signal);
  }

  if (!projectFiles || !currentSimWin || !currentBoard || !currentMgr || !iframe.contentWindow) {
    await cleanupNewProjects(resolvedDbName, preExistingIds);
    const missing: string[] = [];
    if (!projectFiles) missing.push("project sources (IndexedDB/LZMA)");
    if (!currentSimWin || !currentBoard) missing.push("simulator runtime / DalBoard");
    if (!currentMgr) missing.push("WomModuleManager");
    throw new Error(
      `Timed out after ${bootTimeoutMs}ms waiting for MakeCode to boot (missing: ${missing.join(", ")}).`,
    );
  }

  const editorWin = iframe.contentWindow;
  const resetListeners: Array<(simWin: Window) => void> = [];

  const session: SimBridgeSession = {
    editorFrame: iframe,
    editorWin,
    projectFiles,

    getSimWin() {
      const ready = getReadySimWindow(editorWin);
      if (ready) {
        currentSimWin = ready.simWin;
        currentBoard = ready.board;
        currentMgr = ready.mgr;
      }
      return currentSimWin!;
    },

    getBoard() {
      const simWin = this.getSimWin();
      return (simWin as unknown as { pxsim?: any }).pxsim?.board?.() ?? currentBoard;
    },

    getModuleManager() {
      const simWin = this.getSimWin();
      return (simWin as unknown as { pxsim?: any }).pxsim?.visuals?.WomModuleManager?.getActive?.() ?? currentMgr;
    },

    onReset(listener: (simWin: Window) => void) {
      resetListeners.push(listener);
    },

    async reset(startupWaitMs: number = 400): Promise<void> {
      const prevBoard = this.getBoard();
      onStatus?.("Restarting simulator runtime...");

      editorWin.postMessage({ type: "simulator", command: "restart" }, "*");

      // Fallback: if postMessage doesn't trigger restart within 500ms, click restart button
      let clickedFallback = false;
      const restartDeadline = Date.now() + 15_000;
      const startTs = Date.now();

      while (Date.now() < restartDeadline) {
        if (signal?.aborted) {
          throw new TestAbortedError();
        }
        const ready = getReadySimWindow(editorWin);
        if (ready && ready.board !== prevBoard) {
          currentSimWin = ready.simWin;
          currentBoard = ready.board;
          currentMgr = ready.mgr;
          for (const listener of resetListeners) {
            listener(ready.simWin);
          }
          if (startupWaitMs > 0) {
            await sleep(startupWaitMs, signal);
          }
          return;
        }

        if (!clickedFallback && Date.now() - startTs > 600) {
          clickedFallback = true;
          const btn = editorWin.document.querySelector<HTMLElement>(".sim-toolbar .restart-button");
          btn?.click();
        }

        await sleep(50, signal);
      }

      throw new Error("Timed out waiting for simulator restart to create a new DalBoard instance.");
    },

    async cleanup(): Promise<string[]> {
      return cleanupNewProjects(resolvedDbName, preExistingIds);
    },
  };

  return session;
}
