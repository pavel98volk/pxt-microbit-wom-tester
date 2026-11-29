import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

function readExampleLink(): string {
  const filePath = path.resolve(process.cwd(), "example_link.txt");
  const content = fs.readFileSync(filePath, "utf-8");
  const match = /https:\/\/pavel98volk\.github\.io\/pxt-microbit-wom-sim\/#\S+/.exec(content);
  if (!match) {
    throw new Error("Could not find project link in example_link.txt");
  }
  return match[0];
}

test.describe("pxt-microbit-wom-tester E2E", () => {
  test("runs built-in example_project.womts against real MakeCode WoM simulator and cleans IDB safely", async ({ page }) => {
    const projectUrl = readExampleLink();
    await page.goto("./");

    // Verify built-in suites loaded in dropdown with none selected by default
    const suiteSelect = page.locator("#suite-select");
    await expect(suiteSelect.locator('option[value="example_project.womts"]')).toHaveCount(1);
    await expect(suiteSelect.locator('option[value="windshield_wipers.womts"]')).toHaveCount(1);
    await expect(suiteSelect).toHaveValue("");
    await expect(page.locator("#start-test-btn")).toBeDisabled();
    await expect(page.locator("#share-btn")).toBeDisabled();
    await expect(page.locator("#suite-descr-btn")).toBeHidden();

    // Check descr. button & popup for windshield_wipers.womts; Share enables, Start test stays disabled
    await suiteSelect.selectOption("windshield_wipers.womts");
    await expect(page.locator("#share-btn")).toBeEnabled();
    await expect(page.locator("#start-test-btn")).toBeDisabled();
    const descrBtn = page.locator("#suite-descr-btn");
    await expect(descrBtn).toBeVisible();
    await descrBtn.click();

    const descrModal = page.locator("#descr-modal");
    await expect(descrModal).toBeVisible();
    await expect(page.locator("#descr-modal-body")).toContainText("Task 1 — Basic Wiping");
    await expect(page.locator("#descr-modal-close-btn")).toHaveText("x");
    await page.locator("#descr-modal-close-btn").click();
    await expect(descrModal).toBeHidden();

    // Fill project URL and select example_project.womts
    await page.locator("#project-url-input").fill(projectUrl);
    await suiteSelect.selectOption("example_project.womts");
    await expect(descrBtn).toBeVisible();

    await page.locator("#start-test-btn").click();

    // Description appears minimized above test results and can be maximized
    const reportDesc = page.locator("#report-description");
    await expect(reportDesc).toBeVisible();
    await expect(reportDesc).not.toHaveAttribute("open", "");
    await reportDesc.locator("summary").click();
    await expect(reportDesc).toHaveAttribute("open", "");
    await expect(page.locator("#report-description-body")).toContainText("External Button");

    // Wait for test run to finish (MakeCode + simulator boot + 5 tests)
    await expect(page.locator("#runner-status")).toHaveText(/^Done:\s+5\/6 passed/, {
      timeout: 55_000,
    });

    // Verify individual step outcomes
    await expect(page.locator('[data-step-id="analysis-0"] .badge')).toHaveText("PASS");
    await expect(page.locator('[data-step-id="test-0"] .badge')).toHaveText("PASS");
    await expect(page.locator('[data-step-id="test-1"] .badge')).toHaveText("PASS");
    await expect(page.locator('[data-step-id="test-2"] .badge')).toHaveText("PASS");
    await expect(page.locator('[data-step-id="test-3"] .badge')).toHaveText("PASS");

    const failingCard = page.locator('[data-step-id="test-4"]');
    await expect(failingCard.locator(".badge")).toHaveText("FAIL");
    await expect(failingCard).toContainText('Module "potentiometer" #1 not found');

    // Verify iframe stays visible with non-zero dimensions
    const frameBox = await page.locator("#editor-frame").boundingBox();
    expect(frameBox).not.toBeNull();
    expect(frameBox!.width).toBeGreaterThan(200);
    expect(frameBox!.height).toBeGreaterThan(200);

    // Verify JSON and text export downloads
    await expect(page.locator("#export-json-btn")).toBeEnabled();
    await expect(page.locator("#export-txt-btn")).toBeEnabled();

    const [jsonDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.locator("#export-json-btn").click(),
    ]);
    const jsonPath = await jsonDownload.path();
    const jsonReport = JSON.parse(fs.readFileSync(jsonPath!, "utf-8"));
    expect(jsonReport.summary).toEqual({ total: 6, passed: 5, failed: 1, skipped: 0 });

    // Seed a sentinel "My Projects" record in IndexedDB and re-run passing suite to prove cleanup preserves user projects
    await page.evaluate(async () => {
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open("__pxt_idb_workspace_microbit_v9");
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(["headers", "texts"], "readwrite");
          tx.objectStore("headers").put({ id: "sentinel-user-project", name: "Keep Me", isDeleted: false });
          tx.objectStore("texts").put({ id: "sentinel-user-project", files: { "main.ts": "// keep" } });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
        req.onerror = () => reject(req.error);
      });
    });

    // Upload a custom local .womts file and run it
    const customSuiteContent = `
      suite({ title: "Custom Uploaded Check", defaultTimeoutMs: 8000, startupWaitMs: 300 });
      analysis("Uses position variable", ({ code, expect }) => {
        expect(code.getVariables()).toContain("position", "Project should declare 'position' variable");
      });
      test("Logo click sets position & spawns 360 servo", async ({ sim, expect, wait }) => {
        await sim.microbit.logo.click();
        const servo = await sim.waitForModule("servo:360", 1, { timeoutMs: 2000 });
        await wait.until(() => Math.abs(servo.angle() - 25) <= 2, { timeoutMs: 2000 });
        expect(servo.angle()).toBeCloseTo(25, 2);
      });
    `;

    await page.locator("#suite-file-input").setInputFiles({
      name: "custom_upload.womts",
      mimeType: "text/plain",
      buffer: Buffer.from(customSuiteContent, "utf-8"),
    });
    await expect(page.locator("#uploaded-file-label")).toContainText("custom_upload.womts");
    await expect(descrBtn).toBeHidden();

    await page.locator("#start-test-btn").click();
    await expect(reportDesc).toBeHidden();
    await expect(page.locator("#runner-status")).toHaveText(/^Done:\s+2\/2 passed/, {
      timeout: 55_000,
    });

    // Confirm sentinel record survived and no extra temporary headers remain
    const remainingIds = await page.evaluate(async () => {
      return new Promise<string[]>((resolve, reject) => {
        const req = indexedDB.open("__pxt_idb_workspace_microbit_v9");
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction("headers", "readonly");
          const getAll = tx.objectStore("headers").getAll();
          getAll.onsuccess = () => {
            db.close();
            resolve((getAll.result as Array<{ id: string }>).map((r) => r.id));
          };
          getAll.onerror = () => reject(getAll.error);
        };
        req.onerror = () => reject(req.error);
      });
    });

    expect(remainingIds).toContain("sentinel-user-project");
    expect(remainingIds).toHaveLength(1);
  });

  test("runs analysis first, auto-switches to Simulator view on narrow viewport, and passes simulator tests", async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 680 });
    const projectUrl = readExampleLink();
    await page.goto("./");

    await page.locator("#project-url-input").fill(projectUrl);
    await page.locator("#suite-select").selectOption("example_project.womts");
    await page.locator("#start-test-btn").click();

    await expect(page.locator("#runner-status")).toHaveText(/^Done:\s+5\/6 passed/, {
      timeout: 55_000,
    });

    await expect(page.locator('[data-step-id="analysis-0"] .badge')).toHaveText("PASS");
    await expect(page.locator('[data-step-id="test-0"] .badge')).toHaveText("PASS");
    await expect(page.locator('[data-step-id="test-1"] .badge')).toHaveText("PASS");
    await expect(page.locator('[data-step-id="test-2"] .badge')).toHaveText("PASS");
    await expect(page.locator('[data-step-id="test-3"] .badge')).toHaveText("PASS");
    await expect(page.locator('[data-step-id="test-4"] .badge')).toHaveText("FAIL");

    // Verify editor switched into visible Simulator view inside the narrow iframe
    const innerState = await page.evaluate(() => {
      const editorFrame = document.querySelector<HTMLIFrameElement>("#editor-frame");
      const editorDoc = editorFrame?.contentDocument;
      const root = editorDoc?.querySelector("#root");
      const simFrame = editorDoc?.querySelector<HTMLIFrameElement>('iframe[src*="simulator.html"]');
      const rect = simFrame?.getBoundingClientRect();
      return {
        hasSimView: Boolean(root?.classList.contains("simView") || root?.classList.contains("fullscreensim")),
        simWidth: rect ? Math.round(rect.width) : 0,
        simHeight: rect ? Math.round(rect.height) : 0,
      };
    });

    expect(innerState.hasSimView).toBe(true);
    expect(innerState.simWidth).toBeGreaterThan(200);
    expect(innerState.simHeight).toBeGreaterThan(200);
  });

  test("Share modal embeds project link and/or suite and pre-fills fields on load without auto-start", async ({ page }) => {
    const projectUrl = readExampleLink();
    await page.goto("./");

    const suiteSelect = page.locator("#suite-select");
    await expect(suiteSelect.locator('option[value="windshield_wipers.womts"]')).toHaveCount(1);
    await suiteSelect.selectOption("windshield_wipers.womts");

    // 1. Suite-only share modal when project URL is empty
    await page.locator("#share-btn").click();
    const shareModal = page.locator("#share-modal");
    await expect(shareModal).toBeVisible();
    await expect(page.locator("#share-include-project")).toBeDisabled();
    await expect(page.locator("#share-include-project")).not.toBeChecked();
    await expect(page.locator("#share-include-suite")).toBeEnabled();
    await expect(page.locator("#share-include-suite")).toBeChecked();

    const suiteOnlyUrl = await page.locator("#share-url-output").inputValue();
    expect(suiteOnlyUrl).toContain("#suite=windshield_wipers.womts");
    expect(suiteOnlyUrl).not.toContain("project=");
    await page.locator("#share-modal-close-btn").click();
    await expect(shareModal).toBeHidden();

    // 2. Both selected after entering project URL
    await page.locator("#project-url-input").fill(projectUrl);
    await page.locator("#share-btn").click();
    await expect(page.locator("#share-include-project")).toBeEnabled();
    await expect(page.locator("#share-include-project")).toBeChecked();
    await expect(page.locator("#share-include-suite")).toBeChecked();

    const bothUrl = await page.locator("#share-url-output").inputValue();
    expect(bothUrl).toContain("suite=windshield_wipers.womts");
    expect(bothUrl).toContain("project=");

    // Toggling suite checkbox off updates URL to project-only
    await page.locator("#share-include-suite").uncheck();
    const projectOnlyUrl = await page.locator("#share-url-output").inputValue();
    expect(projectOnlyUrl).not.toContain("suite=");
    expect(projectOnlyUrl).toContain("project=");

    // Re-check suite and close
    await page.locator("#share-include-suite").check();
    await page.locator("#share-modal-close-btn").click();

    // 3. Navigating to combined share URL pre-fills both fields without auto-starting
    await page.goto(bothUrl);
    await expect(page.locator("#project-url-input")).toHaveValue(projectUrl);
    await expect(suiteSelect).toHaveValue("windshield_wipers.womts");
    await expect(page.locator("#suite-descr-btn")).toBeVisible();
    await expect(page.locator("#start-test-btn")).toBeEnabled();
    await expect(page.locator("#share-btn")).toBeEnabled();
    await expect(page.locator("#runner-status")).toHaveText("Idle");

    // 4. Navigating to suite-only share URL selects suite, leaves project input empty, and keeps Start test disabled
    await page.goto(suiteOnlyUrl);
    await expect(page.locator("#project-url-input")).toHaveValue("");
    await expect(suiteSelect).toHaveValue("windshield_wipers.womts");
    await expect(page.locator("#start-test-btn")).toBeDisabled();
    await expect(page.locator("#share-btn")).toBeEnabled();
    await expect(page.locator("#runner-status")).toHaveText("Idle");
  });
});
