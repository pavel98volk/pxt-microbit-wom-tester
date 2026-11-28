# Agent Guide: pxt-microbit-wom-tester

Standalone client-side web app published to `https://pavel98volk.github.io/pxt-microbit-wom-tester/`. It analyzes and tests projects hosted on `https://pavel98volk.github.io/pxt-microbit-wom-sim/` **without modifying the `pxt-microbit-wom-sim` codebase**.

## Reference Docs (Read Before Implementing)

- **[README.md](./README.md)** — App UX, execution lifecycle, UI layout, and repository structure.
- **[TEST_SYNTAX.md](./TEST_SYNTAX.md)** — Complete `*.womts` test file DSL & API specification.
- **[SIM_INTERNALS.md](./SIM_INTERNALS.md)** — **Mandatory** runtime reference for `editorWin` (IndexedDB workspace), `simWin.pxsim.board()`, audio spies, and private fields/methods on `WomModuleManager` and all 12 `Wom*Module` classes.

---

## Commands

Run from `pxt-microbit-wom-tester/`:

- `npm run dev` — Vite dev server on `http://localhost:5173/pxt-microbit-wom-tester/` (proxies `/pxt-microbit-wom-sim` → `https://pavel98volk.github.io` by default; override with `WOM_SIM_ORIGIN`).
- `npm run typecheck` — Strict TypeScript check (`tsc --noEmit`).
- `npm run build` — Typecheck + static GitHub Pages build (`dist/`).
- `npm run test:unit` — Fast Vitest unit tests (`unit-tests/`, `jsdom` env).
- `npm run test:e2e` — Playwright browser E2E tests (`e2e/`). Note: requires network access to `WOM_SIM_ORIGIN` (`pavel98volk.github.io` by default) and uses `channel: "chrome"` unless `CI` is set.

---

## Codebase Layout

- `index.html` *(to create)* — App shell (project link input, suite dropdown/upload, `Start test`, report + live iframe).
- `src/bridge/` — Same-origin editor/simulator iframe mounting, IndexedDB source extraction & cleanup, simulator reset.
- `src/analyzer/` — `@babel/parser` (`plugins: ["typescript"]`) AST checks on `main.ts` + `DOMParser` XML checks on `main.blocks`.
- `src/sim/` & `src/sim/adapters/` — `sim` driver, audio spies, `sim.microbit` inputs, `sim.led`, and per-module WoM adapters.
- `src/runtime/` — `.womts` script runner (`suite`, `analysis`, `test`, `wait`, `expect`, `assert`, `log`).
- `src/ui/` — Controls, live step-by-step test report rendering, and JSON/text export.
- `src/utils/` — URL validator/parser, HSV color classifier, 7-segment decoder/matcher.
- `tests/*.womts` — Built-in test suites served statically; add a Vite plugin in `vite.config.ts` to serve `./tests/` in dev and copy `./tests/*.womts` + generate `tests/index.json` during build.

---

## Critical Architectural Rules & Traps

- **Same-origin dev proxy (no CORS hacks):** `vite.config.ts` already reverse-proxies `/pxt-microbit-wom-sim` on `localhost:5173`. Never use `--disable-web-security`.
- **No global `window.pxt.workspace`:** Read `main.ts` / `main.blocks` / `pxt.json` from IndexedDB `__pxt_idb_workspace_microbit_v9` (`headers` and `texts` stores), with `editorWin.pxt.lzmaDecompressAsync` available as a fast-path only for `#project:<base64>` links (`#pub:`, `#import:`, and `?import=` populate IndexedDB asynchronously).
- **Safe IndexedDB cleanup:** Snapshot all IDs in `"headers"` **before** mounting `#editor-frame`; on cleanup, delete only newly added header/text IDs so the user's real `My Projects` are never touched.
- **Keep editor iframe visible:** Always render `#editor-frame` with non-zero dimensions (never `display: none`) so Chromium does not throttle `requestAnimationFrame` or break pointer bounding boxes.
- **Do NOT trust `pxsim.music.isSoundPlaying()` directly:** In `pxtsim.js`, `AudioToneSource.isActive()` stays `true` forever after the first tone ends. Spy on `AudioContextManager` (`tone`, `stop`, `muteAllChannels`, `setCurrentToneGain`, `playInstructionsAsync`) as documented in [SIM_INTERNALS.md](./SIM_INTERNALS.md).
- **Verify `TM1650.on()` statically only:** `libs/tm1650/tm1650.ts` auto-calls `on()` inside `dat()` and `showSring()`, emitting I2C `0x24` (`0x31`) automatically on first write. Only static analysis (`code.isCalledBefore` / `code.hasCall`) can detect explicit `TM1650.on()`.
- **Assertions (`expect`):** Every matcher takes an optional trailing `failMsg` string and throws synchronously on failure. Note that `toBeCloseTo(expected, tolerance, failMsg)` takes an **absolute `±tolerance` delta** (default `0.01`), **not** Jest's decimal-digit count.

---

## Testing Strategy

1. **Unit tests (`unit-tests/`, Vitest + jsdom):** Cover pure logic—AST/XML static analyzers (`findChangeBeforeSet`, `isCalledBefore`, `device_forever` / `pxt-on-start`), HSV RGB color classifier, 7-segment TM1650 matcher, URL parser, and `expect` matchers/custom failure messages.
2. **E2E tests (`e2e/`, Playwright):** Load the tester app via Vite `webServer` with real `#project:...` links and `*.womts` suites against the proxied simulator, verifying DOM/runtime state, sound polling, IndexedDB cleanup, and UI reports.
