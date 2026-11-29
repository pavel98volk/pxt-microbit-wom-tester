# MakeCode micro:bit WoM Automated Tester

A purely client-side web app hosted on GitHub Pages at **`https://pavel98volk.github.io/pxt-microbit-wom-tester/`** that analyzes and tests student/user projects created in **`https://pavel98volk.github.io/pxt-microbit-wom-sim/`**—with no backend server required.

- Writing test files: **[TEST_SYNTAX.md](./TEST_SYNTAX.md)**
- Developer architecture & simulator internals: **[AGENTS.md](./AGENTS.md)**, **[SIM_INTERNALS.md](./SIM_INTERNALS.md)**

---

## How to Use

1. Open `https://pavel98volk.github.io/pxt-microbit-wom-tester/`.
2. Paste a MakeCode WoM project share link (`#project:...`, `#pub:...`, `#import:...`, or `?import=...`).
3. Choose a built-in `*.womts` suite from the dropdown or upload a local `*.womts` file.
4. Click **`Start test`** to run static analysis checks and live simulator tests, then review or export the JSON/text report.

---

## Local Development & Testing

Run from `pxt-microbit-wom-tester/`:

```bash
npm install
npm run dev          # http://localhost:5173/pxt-microbit-wom-tester/ (proxies /pxt-microbit-wom-sim)
npm run typecheck    # TypeScript check
npm run test:unit    # Vitest unit tests
npm run test:e2e     # Playwright browser E2E tests
npm run build        # Production static build -> dist/
```

---

## Deploying to GitHub Pages

Always publish the compiled `dist/` directory (never the raw `main` source tree, or `/src/main.ts` will 404).

### Option 1: Push directly to the `gh-pages` branch

```bash
npm run deploy:gh-pages -- --push
```

This builds `dist/` and updates and pushes the `gh-pages` branch with only the static bundle (`.nojekyll`, `index.html`, `assets/`, and `tests/`).

### Option 2: Automatic deployment via GitHub Actions

Push to `main` and set **Settings → Pages → Source** to **GitHub Actions** (uses `.github/workflows/deploy.yml`).
