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

export interface EnsureSimViewOptions {
  timeoutMs?: number;
  onStatus?: (msg: string) => void;
}

export interface SimBridgeSession {
  editorFrame: HTMLIFrameElement;
  editorWin: Window;
  getSimWin(): Window;
  getBoard(): any;
  getModuleManager(): any;
  projectFiles: ProjectFiles;
  ensureSimViewAndReady(options?: EnsureSimViewOptions): Promise<void>;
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

function isSimIframeVisible(editorWin: Window): boolean {
  const simFrame = findSimIframe(editorWin);
  if (!simFrame) return false;
  try {
    const rect = simFrame.getBoundingClientRect();
    const style = editorWin.getComputedStyle(simFrame);
    return (
      style.display !== "none" &&
      style.visibility !== "hidden" &&
      rect.width >= 180 &&
      rect.height >= 150
    );
  } catch {
    return false;
  }
}

function isElementVisible(win: Window, el: Element | null): el is HTMLElement {
  if (!el || typeof el.getBoundingClientRect !== "function") {
    return false;
  }
  try {
    const rect = el.getBoundingClientRect();
    const style = win.getComputedStyle(el);
    return (
      style.display !== "none" &&
      style.visibility !== "hidden" &&
      rect.width > 0 &&
      rect.height > 0
    );
  } catch {
    return false;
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

/**
 * Attempts to switch MakeCode into an expanded/visible simulator view when
 * mounted in sandbox or narrow-viewport mode. Carefully avoids double-clicking
 * `.sim-menuitem` once `simView` / `active` is set, since a second click pauses
 * the simulator.
 */
function tryActivateSimView(editorWin: Window, onStatus?: (msg: string) => void): boolean {
  try {
    const doc = editorWin.document;
    const root = doc.querySelector("#root");
    const activeDimmer = doc.querySelector(".ui.dimmer.active");
    if (activeDimmer && isElementVisible(editorWin, activeDimmer)) {
      return false;
    }

    // 1. Sandbox mode top-bar Simulator tab (`.sim-menuitem`)
    const simMenuItem = doc.querySelector<HTMLElement>(".sim-menuitem");
    if (simMenuItem && isElementVisible(editorWin, simMenuItem)) {
      const alreadySimView =
        Boolean(root?.classList.contains("simView")) ||
        simMenuItem.classList.contains("active") ||
        simMenuItem.classList.contains("selected");

      if (!alreadySimView) {
        onStatus?.("Switching MakeCode to Simulator view...");
        simMenuItem.click();
        return true;
      }
    }

    // 2. Narrow IDE mini-simulator overlay (`#miniSimOverlay` -> fullscreensim)
    const miniOverlay = doc.querySelector<HTMLElement>("#miniSimOverlay");
    if (miniOverlay && isElementVisible(editorWin, miniOverlay)) {
      const alreadyFullscreen = Boolean(root?.classList.contains("fullscreensim"));
      if (!alreadyFullscreen) {
        onStatus?.("Expanding mini-simulator to full view...");
        miniOverlay.click();
        return true;
      }
    }

    // 3. Collapsed simulator sidebar toggle button
    const showBtn =
      doc.querySelector<HTMLElement>('#computertogglesim[title*="Show" i]') ??
      doc.querySelector<HTMLElement>('.expand-button[title*="Show" i]');
    if (showBtn && isElementVisible(editorWin, showBtn)) {
      onStatus?.("Expanding simulator sidebar...");
      showBtn.click();
      return true;
    }
  } catch {
    // ignore transient DOM errors while MakeCode hydrates
  }
  return false;
}

/**
 * Phase 2A: Mounts the visible MakeCode editor iframe and waits until project
 * sources (`main.ts`, `main.blocks`, `pxt.json`) are extracted for static analysis.
 */
export async function mountEditorAndLoadProject(
  options: MountEditorOptions,
): Promise<SimBridgeSession> {
  const { container, parsedUrl, bootTimeoutMs = 45_000, signal, onStatus } = options;

  onStatus?.("Snapshotting IndexedDB workspace headers...");
  const preExistingIds = await snapshotHeaderIds(DEFAULT_IDB_NAME);
  let resolvedDbName = DEFAULT_IDB_NAME;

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

  onStatus?.("Mounting MakeCode editor...");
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
          const hasLzma = Boolean(
            (editorWin as unknown as { pxt?: { lzmaDecompressAsync?: unknown } }).pxt?.lzmaDecompressAsync,
          );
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

      if (projectFiles) {
        break;
      }
    }

    await sleep(120, signal);
  }

  if (!projectFiles || !iframe.contentWindow) {
    await cleanupNewProjects(resolvedDbName, preExistingIds);
    throw new Error(
      `Timed out after ${bootTimeoutMs}ms waiting for MakeCode project sources (IndexedDB/LZMA).`,
    );
  }

  const editorWin = iframe.contentWindow;
  const resetListeners: Array<(simWin: Window) => void> = [];

  const ensureSimViewAndReady = async (opts: EnsureSimViewOptions = {}): Promise<void> => {
    const simTimeoutMs = opts.timeoutMs ?? bootTimeoutMs;
    const statusCb = opts.onStatus ?? onStatus;
    const simDeadline = Date.now() + simTimeoutMs;
    let lastSwitchAttemptAt = 0;

    statusCb?.("Checking simulator view & runtime...");

    while (Date.now() < simDeadline) {
      if (signal?.aborted) {
        throw new TestAbortedError();
      }

      const visible = isSimIframeVisible(editorWin);
      const ready = getReadySimWindow(editorWin);

      if (visible && ready) {
        currentSimWin = ready.simWin;
        currentBoard = ready.board;
        currentMgr = ready.mgr;
        return;
      }

      // If simulator isn't visible yet (e.g., sandbox mode or narrow viewport), switch to sim view
      if (!visible && Date.now() - lastSwitchAttemptAt >= 1200) {
        const clicked = tryActivateSimView(editorWin, statusCb);
        if (clicked) {
          lastSwitchAttemptAt = Date.now();
        }
      }

      await sleep(120, signal);
    }

    const visible = isSimIframeVisible(editorWin);
    const ready = getReadySimWindow(editorWin);
    const missing: string[] = [];
    if (!visible) missing.push("visible simulator view");
    if (!ready) missing.push("simulator runtime / DalBoard / WomModuleManager");
    throw new Error(
      `Timed out after ${simTimeoutMs}ms waiting for simulator (${missing.join(", ")}).`,
    );
  };

  const session: SimBridgeSession = {
    editorFrame: iframe,
    editorWin,
    projectFiles,
    ensureSimViewAndReady,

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
      await ensureSimViewAndReady();
      const prevBoard = this.getBoard();
      onStatus?.("Restarting simulator runtime...");

      editorWin.postMessage({ type: "simulator", command: "restart" }, "*");

      let clickedFallback = false;
      const restartDeadline = Date.now() + 15_000;
      const startTs = Date.now();

      while (Date.now() < restartDeadline) {
        if (signal?.aborted) {
          throw new TestAbortedError();
        }
        const ready = getReadySimWindow(editorWin);
        if (ready && ready.board !== prevBoard && isSimIframeVisible(editorWin)) {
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

/**
 * Convenience helper that mounts MakeCode, loads project sources, switches to
 * visible simulator view if needed, and waits until the simulator is ready.
 */
export async function mountEditorAndBootSim(
  options: MountEditorOptions,
): Promise<SimBridgeSession> {
  const session = await mountEditorAndLoadProject(options);
  await session.ensureSimViewAndReady({
    timeoutMs: options.bootTimeoutMs,
    onStatus: options.onStatus,
  });
  return session;
}
