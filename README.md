# MakeCode micro:bit WoM Automated Tester (`pxt-microbit-wom-tester`)

A purely client-side static web application hosted on GitHub Pages at **`https://pavel98volk.github.io/pxt-microbit-wom-tester/`** that automatically analyzes and tests student/user projects created in **`https://pavel98volk.github.io/pxt-microbit-wom-sim/`**—without requiring a backend server, Docker container, or any modifications to the `pxt-microbit-wom-sim` codebase.

> - For the `*.womts` JavaScript test file API specification, see **[TEST_SYNTAX.md](./TEST_SYNTAX.md)**.
> - For exact MakeCode & `pxsim` runtime internals used by the bridge and adapters, see **[SIM_INTERNALS.md](./SIM_INTERNALS.md)**.

---

## 1. User Workflow

1. Open `https://pavel98volk.github.io/pxt-microbit-wom-tester/` in a browser.
2. Provide two inputs:
   - **Project Link:** A share link pointing to `https://pavel98volk.github.io/pxt-microbit-wom-sim/` with an encoded or referenced project (`#project:<base64>`, `#pub:<id>`, `#import:<id>`, or `?import=<url>`).
   - **Test Suite (`*.womts`):** Choose **either**:
     - One of the **built-in test suites** served from `./tests/*.womts` via a dropdown selector, **or**
     - Upload/drop a local `*.womts` file from disk.
3. Click **`Start test`**.
4. The app loads the project inside an embedded MakeCode subwindow (`<iframe>`), runs all **Program Analysis** checks and **Simulator Tests** sequentially while showing live simulator execution, and renders a Pass/Fail report (including custom failure messages and optional JSON/text export).

---

## 2. Same-Origin Architecture (Zero Backend, Zero CORS)

Because both GitHub Pages sites are published under `https://pavel98volk.github.io`—and MakeCode mounts its simulator iframe with `sandbox="allow-same-origin allow-scripts"`—the tester page has direct synchronous JS/DOM/IndexedDB access across both frames:

```text
https://pavel98volk.github.io/pxt-microbit-wom-tester/  (Tester Web App)
 ├── IndexedDB: __pxt_idb_workspace_microbit_v9         (Imported headers & main.ts / main.blocks / pxt.json)
 └── <iframe id="editor-frame">  /pxt-microbit-wom-sim/?_run=<ts>#project:...
      ├── contentWindow.pxt                             (lzmaDecompressAsync, appTarget, storage)
      └── <iframe src*="simulator.html">
           └── contentWindow.pxsim                      (DalBoard, WomModuleManager, AudioContextManager)
```

---

## 3. Execution Lifecycle

When the user clicks **`Start test`**, the runner performs five phases:

### Phase 1 — Input Validation & Test Suite Loading
- Validates that the project URL targets `https://pavel98volk.github.io/pxt-microbit-wom-sim/` (or the local dev proxy `/pxt-microbit-wom-sim/`) and contains `#project:`, `#pub:`, `#import:`, or `?import=`.
- Loads the selected `*.womts` test suite as plain text—fetched from `./tests/<selected>.womts` (discovered via build-generated `./tests/index.json`) or read from a user-uploaded file—and collects its `suite(...)`, `analysis(...)`, and `test(...)` registrations.

### Phase 2 — Mounting the MakeCode Subwindow
- Snapshots existing project IDs in IndexedDB (`"headers"` store) so temporary imports can be safely removed afterward.
- Replaces any previous `#editor-frame` with a fresh visible `<iframe>` (non-zero dimensions—never `display: none`—so Chromium does not throttle `requestAnimationFrame`).
- Navigates to the project URL with a cache-busting query parameter (`?_run=<timestamp>`) before `#`.
- Polls until the project files (`main.ts`, `main.blocks`, `pxt.json`) are available in IndexedDB (or decoded from `#project:<base64>`) and the nested `simulator.html` iframe has initialized `simWin.pxsim.board()` and `WomModuleManager.getActive()`.

### Phase 3 — Program Analysis (Static Checks)
- Builds the `code` helper from `main.ts` (`@babel/parser` TypeScript AST), `main.blocks` (`DOMParser` XML), and `pxt.json`.
- Runs every `analysis(...)` check—such as verifying variables are `set` before `change by` and verifying `TM1650.on()` is called before display writes (`TM1650.showNumber`, `TM1650.showSring`, `TM1650.digit`, `TM1650.showHex`, `TM1650.showRunging`, `TM1650.showDpAt`).

### Phase 4 — Simulator Instrumentation & Dynamic Tests
- Installs runtime audio spies on `simWin.pxsim.AudioContextManager` and `pxsim.music.__playSoundExpression` (see [SIM_INTERNALS.md](./SIM_INTERNALS.md#22-sound--audio-simsound--critical-pxsim-trap)).
- Runs each `test(...)` block sequentially:
  - Restarts the simulator beforehand when `resetBeforeEach` or `{ reset: true }` is enabled (or mid-test via `await sim.reset()`).
  - Drives built-in micro:bit inputs and WoM sensors, evaluates waits/polling (`wait`, `wait.until`, `sim.waitForModule`, `sim.sound.playedDuring`), and runs assertions against LED matrix, sound, RGB, TM1650, servo, and pin state.

### Phase 5 — Reporting & Cleanup
- Updates the live report panel with:
  - Suite summary (passed / failed / skipped, total elapsed time).
  - Per-test step log (actions, waits, measured vs. expected values, and failure stack trace).
  - Prominent display of any custom `failMsg` passed as the trailing argument to a failed `expect(...)` matcher or `assert(...)`.
  - JSON / text report export for grading records.
- **Workspace cleanup:** Deletes only the newly imported project ID(s) (not present in the Phase 2 pre-run snapshot) from IndexedDB `"headers"` and `"texts"` so the user's `My Projects` in `pxt-microbit-wom-sim` stay clean.

---

## 4. UI Layout

```text
+-----------------------------------------------------------------------+
|  [ Project Link: https://pavel98volk.github.io/pxt-microbit-wom-sim/#...]
|  [ Suite: (v) Built-in ./tests/lesson1.womts  |  or Upload *.womts ]  |
|                                                        [ Start test ] |
+-----------------------------------+-----------------------------------+
|                                   |  Live Simulator Subwindow         |
|  Test Results & Step Log          |  +-----------------------------+  |
|  [PASS] Static: init before chg   |  |                             |  |
|  [PASS] Static: TM1650 turned on  |  |   MakeCode + WoM Simulator  |  |
|  [RUN ] Rocker Up -> RGB Red      |  |          <iframe>           |  |
|    - wait 300ms                   |  |                             |  |
|    - rocker #1 -> up              |  |                             |  |
|    - rgb #1 == red (255,0,0)      |  +-----------------------------+  |
+-----------------------------------+-----------------------------------+
```

---

## 5. Repository Structure

```text
pxt-microbit-wom-tester/
├── README.md                  # Architecture, UX & implementation overview
├── AGENTS.md                  # Agent workflow, commands & architectural rules
├── SIM_INTERNALS.md           # Verified MakeCode & pxsim/WoM runtime internals
├── TEST_SYNTAX.md             # *.womts test file syntax & API reference
├── index.html                 # Entry page (inputs, Start test, report panel + live iframe)
├── tests/                     # Built-in *.womts suites served statically (+ generated index.json)
├── src/
│   ├── main.ts                # App bootstrap & top-level wiring
│   ├── bridge/                # Editor/simulator iframe mounting, IndexedDB reader & cleanup, reset
│   ├── analyzer/              # AST & Blockly XML static analysis (`code` API)
│   ├── sim/                   # `sim` driver, `sim.microbit`, `sim.led`, `sim.sound`, `sim.pins`
│   │   └── adapters/          # Per-module WoM adapters (rgb, tm1650, servo, joystick, color, etc.)
│   ├── runtime/               # `.womts` runner (`suite`, `analysis`, `test`, `wait`, `expect`, `assert`)
│   ├── ui/                    # Input controls, live step report view, JSON/text export
│   └── utils/                 # URL parser, HSV color classifier, 7-segment decoder/matcher
├── unit-tests/                # Vitest + jsdom unit tests
├── e2e/                       # Playwright browser E2E tests
└── vite.config.ts             # Base path `/pxt-microbit-wom-tester/`, `/pxt-microbit-wom-sim` proxy & `tests/index.json` plugin
```

---

## 6. Local Development & Deployment

### Local Development (Same-Origin Proxy)
`vite.config.ts` serves the tester at `http://localhost:5173/pxt-microbit-wom-tester/` and reverse-proxies `/pxt-microbit-wom-sim` to `https://pavel98volk.github.io` by default (overridable via `WOM_SIM_ORIGIN` if serving a static `pxt-microbit-wom-sim` build under `/pxt-microbit-wom-sim/`). Both paths share `http://localhost:5173`, matching production same-origin behavior without browser flags.

### GitHub Pages Deployment
- Build static assets via `npm run build` (`base: "/pxt-microbit-wom-tester/"`, outputting `dist/` including `dist/tests/*.womts` and `dist/tests/index.json`).
- Publish `dist/` to GitHub Pages (`gh-pages` branch or `actions/deploy-pages`).
