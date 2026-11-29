# Agent Guide: pxt-microbit-wom-tester

Standalone client-side web app published to `https://pavel98volk.github.io/pxt-microbit-wom-tester/`. It analyzes and tests projects hosted on `https://pavel98volk.github.io/pxt-microbit-wom-sim/` **without modifying the `pxt-microbit-wom-sim` codebase**.

## Reference Docs (Read Before Implementing)

- **[README.md](./README.md)** — User guide, quick-start commands, and GitHub Pages deployment.
- **[TEST_SYNTAX.md](./TEST_SYNTAX.md)** — Complete `*.womts` test file DSL & API specification.
- **[SIM_INTERNALS.md](./SIM_INTERNALS.md)** — **Mandatory** runtime reference for `editorWin` (IndexedDB workspace), `simWin.pxsim.board()`, audio spies, and private fields/methods on `WomModuleManager` and all 12 `Wom*Module` classes.

---

## Commands

Run from `pxt-microbit-wom-tester/`:

- `npm run dev` — Vite dev server on `http://localhost:5173/pxt-microbit-wom-tester/` (proxies `/pxt-microbit-wom-sim` → `https://pavel98volk.github.io` by default; override with `WOM_SIM_ORIGIN`).
- `npm run typecheck` — Strict TypeScript check (`tsc --noEmit`).
- `npm run build` — Typecheck + static GitHub Pages build (`dist/`, including `.nojekyll` and `dist/tests/`).
- `npm run test:unit` — Fast Vitest unit tests (`unit-tests/`, `jsdom` env).
- `npm run test:e2e` — Playwright browser E2E tests (`e2e/`). Note: requires network access to `WOM_SIM_ORIGIN` (`pavel98volk.github.io` by default) and uses `channel: "chrome"` unless `CI` is set.
- `npm run deploy:gh-pages -- --push` — Builds `dist/` and updates + pushes the `gh-pages` branch with only the built static assets.

---

## Same-Origin Architecture (Zero Backend, Zero CORS)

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

## Execution Lifecycle (Phases 1–5)

When the user clicks **`Start test`**:

1. **Phase 1 — Input Validation & Test Suite Loading**
   - Validates that the project URL targets `https://pavel98volk.github.io/pxt-microbit-wom-sim/` (or same-origin `/pxt-microbit-wom-sim/`) and contains `#project:`, `#pub:`, `#import:`, or `?import=`.
   - Loads the selected `*.womts` suite (fetched from `./tests/<selected>.womts` via build/dev-generated `./tests/index.json` or read from a user-uploaded file) and compiles its `suite(...)`, `analysis(...)`, and `test(...)` declarations.
2. **Phase 2 — Mounting the MakeCode Subwindow**
   - Snapshots existing project IDs in IndexedDB (`"headers"` store) before mounting `#editor-frame`.
   - Replaces any previous `#editor-frame` with a fresh visible `<iframe>` (non-zero dimensions—never `display: none`—so Chromium does not throttle `requestAnimationFrame`) navigated to `/pxt-microbit-wom-sim/?_run=<ts>#...`.
   - Polls until project files (`main.ts`, `main.blocks`, `pxt.json`) are decoded (LZMA fast-path or IndexedDB) and the nested `simulator.html` iframe has initialized `simWin.pxsim.board()` and `WomModuleManager.getActive()`.
3. **Phase 3 — Program Analysis (Static Checks)**
   - Builds the `code` helper from `main.ts` (`@babel/parser`), `main.blocks` (`DOMParser`), and `pxt.json`, then runs all `analysis(...)` blocks.
4. **Phase 4 — Simulator Instrumentation & Dynamic Tests**
   - Installs runtime audio spies on `simWin.pxsim.AudioContextManager` and `pxsim.music.__playSoundExpression`.
   - Runs each `test(...)` sequentially (with optional `sim.reset()` when `resetBeforeEach` or `{ reset: true }` is set), driving micro:bit & WoM inputs and asserting LED, sound, pin, and module outputs.
5. **Phase 5 — Reporting & Cleanup**
   - Renders live Pass/Fail step cards, step logs, prominent custom `failMsg` callouts, and JSON/text export.
   - Deletes **only** newly imported project ID(s) not present in the Phase 2 pre-run snapshot from IndexedDB `"headers"` and `"texts"`.

---

## UI Layout & Codebase Structure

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
+-----------------------------------+-----------------------------------+
```

```text
pxt-microbit-wom-tester/
├── AGENTS.md                        # Agent workflow, architecture, lifecycle & rules
├── README.md                        # User quick-start & deployment guide
├── SIM_INTERNALS.md                 # Verified MakeCode & pxsim/WoM runtime internals
├── TEST_SYNTAX.md                   # *.womts test file syntax & API reference
├── index.html                       # App shell (inputs, Start test, report panel + live iframe)
├── vite.config.ts                   # Base `/pxt-microbit-wom-tester/`, sim proxy, `.nojekyll` & `tests/` plugin
├── .github/workflows/deploy.yml     # GitHub Actions Pages build & deploy workflow
├── scripts/deploy-gh-pages.mjs      # Builds dist/ and updates/pushes the gh-pages branch
├── tests/                           # Built-in *.womts suites served statically (+ generated index.json)
├── src/
│   ├── main.ts                      # App bootstrap
│   ├── bridge/                      # Editor/simulator iframe mounting, LZMA/IDB reader & safe cleanup
│   ├── analyzer/                    # AST & Blockly XML static analysis (`code` API)
│   ├── sim/                         # `sim` driver, `sim.microbit`, `sim.led`, `sim.sound`, `sim.pins`
│   │   └── adapters/                # Per-module WoM adapters (rgb, tm1650, servo, joystick, color, etc.)
│   ├── runtime/                     # `.womts` runner (`suite`, `analysis`, `test`, `wait`, `expect`, `assert`)
│   ├── ui/                          # Controls, live step report view, JSON/text export
│   └── utils/                       # URL parser, HSV color classifier, 7-segment decoder/matcher
├── unit-tests/                      # Vitest + jsdom unit tests
└── e2e/                             # Playwright browser E2E tests
```

---

## Critical Architectural Rules & Traps

- **Same-origin dev proxy (no CORS hacks):** `vite.config.ts` reverse-proxies `/pxt-microbit-wom-sim` on `localhost:5173`. Never use `--disable-web-security`.
- **No global `window.pxt.workspace`:** Read `main.ts` / `main.blocks` / `pxt.json` from IndexedDB `__pxt_idb_workspace_microbit_v9` (`headers` and `texts` stores), with `editorWin.pxt.lzmaDecompressAsync` as a fast-path for `#project:<base64>` links.
- **Safe IndexedDB cleanup:** Snapshot all IDs in `"headers"` **before** mounting `#editor-frame`; on cleanup, delete only newly added header/text IDs so the user's real `My Projects` are never touched.
- **Keep editor iframe visible:** Always render `#editor-frame` with non-zero dimensions (never `display: none`) so Chromium does not throttle `requestAnimationFrame` or break pointer bounding boxes.
- **Do NOT trust `pxsim.music.isSoundPlaying()` directly:** In `pxtsim.js`, `AudioToneSource.isActive()` stays `true` forever after the first tone ends. Spy on `AudioContextManager` (`tone`, `stop`, `muteAllChannels`, `setCurrentToneGain`, `playInstructionsAsync`) as documented in [SIM_INTERNALS.md](./SIM_INTERNALS.md).
- **Verify `TM1650.on()` statically only:** `libs/tm1650/tm1650.ts` auto-calls `on()` inside `dat()` and `showSring()`, emitting I2C `0x24` (`0x31`) automatically on first write. Only static analysis (`code.isCalledBefore` / `code.hasCall`) can detect explicit `TM1650.on()`.
- **Assertions (`expect`):** Every matcher takes an optional trailing `failMsg` string and throws synchronously on failure. `toBeCloseTo(expected, tolerance, failMsg)` takes an **absolute `±tolerance` delta** (default `0.01`), **not** Jest's decimal-digit count.
- **RGB & Servo tolerances:** `ModuleWorld_PWM.RGB(255, 0, 0)` writes `1020` (`255 * 1024 / 256`), which scales to `254` under `Math.round((raw / 1023) * 255)`; prefer `rgb.isRgb(255, 0, 0)` (±5 tolerance) over strict `toEqual({ r: 255, ... })`. Positional servo `targetAngle()` may have IEEE-754 drift (e.g. `25.000000000000007`); use `toBeCloseTo(...)`.

---

## Testing Strategy

1. **Unit tests (`unit-tests/`, Vitest + jsdom):** Cover pure logic—AST/XML static analyzers (`findChangeBeforeSet`, `isCalledBefore`, `device_forever` / `pxt-on-start`), HSV RGB color classifier, 7-segment TM1650 matcher, URL parser, `expect` matchers, and `.womts` runner.
2. **E2E tests (`e2e/`, Playwright):** Load the tester app via Vite `webServer` with real `#project:...` links and `*.womts` suites against the proxied simulator, verifying DOM/runtime state, IndexedDB cleanup, custom `.womts` upload, and JSON/text export.
