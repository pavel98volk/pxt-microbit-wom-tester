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
    await expect(page.locator("#suite-descr-btn")).toBeVisible();
    await expect(page.locator("#suite-descr-btn")).toBeDisabled();
    await expect(page.locator("#suite-download-btn")).toBeDisabled();

    // Check info button & popup for windshield_wipers.womts; Share & Download enable, Start test stays disabled
    await suiteSelect.selectOption("windshield_wipers.womts");
    await expect(page.locator("#share-btn")).toBeEnabled();
    await expect(page.locator("#suite-download-btn")).toBeEnabled();
    await expect(page.locator("#start-test-btn")).toBeDisabled();
    const descrBtn = page.locator("#suite-descr-btn");
    await expect(descrBtn).toBeVisible();
    await expect(descrBtn).toBeEnabled();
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
    await expect(descrBtn).toHaveText("info");
    await expect(page.locator("#app")).toHaveAttribute("data-run-state", "idle");

    const startBtn = page.locator("#start-test-btn");
    const stopBtn = page.locator("#stop-test-btn");
    const startBox = await startBtn.boundingBox();
    expect(startBox).not.toBeNull();

    await startBtn.click();

    await expect(startBtn).toBeHidden();
    await expect(stopBtn).toBeVisible();
    await expect(page.locator("#app")).toHaveAttribute("data-run-state", "running");
    const stopBox = await stopBtn.boundingBox();
    expect(stopBox).not.toBeNull();
    expect(Math.abs(stopBox!.width - startBox!.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(stopBox!.height - startBox!.height)).toBeLessThanOrEqual(1);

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
    await expect(page.locator("#app")).toHaveAttribute("data-run-state", "failed");
    await expect(stopBtn).toBeHidden();
    await expect(startBtn).toBeVisible();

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
    expect(jsonReport.projectUrl).toBeUndefined();
    expect(jsonReport.summary).toEqual({ total: 6, passed: 5, failed: 1, skipped: 0 });
    await expect(page.locator("#ai-advice-bar")).toBeHidden();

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
    await expect(suiteSelect).toHaveValue("custom:custom_upload.womts");
    await expect(suiteSelect.locator('option[value="custom:custom_upload.womts"]')).toHaveText(
      "Custom Uploaded Check ↑",
    );
    await expect(descrBtn).toBeVisible();
    await expect(descrBtn).toBeDisabled();

    await page.locator("#start-test-btn").click();
    await expect(reportDesc).toBeHidden();
    await expect(page.locator("#runner-status")).toHaveText(/^Done:\s+2\/2 passed/, {
      timeout: 55_000,
    });
    await expect(page.locator("#app")).toHaveAttribute("data-run-state", "passed");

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
    expect(page.locator("#runner-status")).toHaveText("Idle");
  });

  test("Download AI -> Downloading x% -> AI advice flow when downloadable, hidden when unavailable", async ({ page }) => {
    const projectUrl = readExampleLink();

    // Case 1: Model is unavailable -> button remains hidden and create() is never called
    await page.addInitScript(() => {
      (window as any).__nanoCreateCalled = false;
      (window as any).LanguageModel = {
        availability: async () => "unavailable",
        create: async () => {
          (window as any).__nanoCreateCalled = true;
          return { prompt: async () => "should not happen", destroy: () => {} };
        },
      };
    });

    await page.goto("./");
    await page.locator("#project-url-input").fill(projectUrl);
    await page.locator("#suite-select").selectOption("example_project.womts");
    await page.locator("#start-test-btn").click();
    await expect(page.locator("#runner-status")).toHaveText(/^Done:\s+5\/6 passed/, { timeout: 55_000 });
    await expect(page.locator("#ai-advice-bar")).toBeHidden();
    expect(await page.evaluate(() => (window as any).__nanoCreateCalled)).toBe(false);

    // Case 2: Model starts as "downloadable" -> shows "Download AI" without auto-downloading,
    // clicking it shows disabled "Downloading x%" then switches to "AI advice"
    await page.addInitScript(() => {
      let status = "downloadable";
      (window as any).__nanoCreateCount = 0;
      (window as any).__lastAiPrompt = "";
      (window as any).LanguageModel = {
        availability: async () => status,
        create: async (opts?: { monitor?: (m: any) => void }) => {
          (window as any).__nanoCreateCount += 1;
          if (status === "downloadable") {
            const listeners: Array<(e: { loaded: number; total?: number }) => void> = [];
            opts?.monitor?.({
              addEventListener: (type: string, fn: (e: { loaded: number; total?: number }) => void) => {
                if (type === "downloadprogress") listeners.push(fn);
              },
            });
            await new Promise((r) => setTimeout(r, 80));
            for (const fn of listeners) fn({ loaded: 0.35 });
            await new Promise((r) => setTimeout(r, 120));
            for (const fn of listeners) fn({ loaded: 0.8 });
            await new Promise((r) => setTimeout(r, 120));
            status = "available";
          }
          return {
            prompt: async (text: string) => {
              (window as any).__lastAiPrompt = text;
              return "**[FAIL] Setting 1st potentiometer to 512 plays melody (expected failure demo):**\nDid you add a potentiometer block to your project?";
            },
            destroy: () => {},
          };
        },
      };
    });

    await page.goto("./");
    await page.locator("#project-url-input").fill(projectUrl);
    await page.locator("#suite-select").selectOption("example_project.womts");
    await page.locator("#start-test-btn").click();
    await expect(page.locator("#runner-status")).toHaveText(/^Done:\s+5\/6 passed/, { timeout: 55_000 });

    const aiBtn = page.locator("#ai-advice-btn");
    await expect(aiBtn).toBeVisible();
    await expect(aiBtn).toBeEnabled();
    await expect(aiBtn).toHaveText("Download AI");
    expect(await page.evaluate(() => (window as any).__nanoCreateCount)).toBe(0);

    await aiBtn.click();
    await expect(aiBtn).toBeDisabled();
    await expect(aiBtn).toHaveText(/^Downloading \d+%$/);
    await expect(aiBtn).toHaveText("Downloading 80%", { timeout: 2000 });
    await expect(aiBtn).toHaveText("AI advice", { timeout: 3000 });
    await expect(aiBtn).toBeEnabled();

    await aiBtn.click();

    const aiModal = page.locator("#ai-modal");
    await expect(aiModal).toBeVisible();
    await expect(page.locator("#ai-modal-title")).toContainText("AI Advice (Gemini Nano)");
    await expect(page.locator("#ai-modal-title")).toContainText("expect hallucinations");
    await expect(page.locator("#ai-modal-body")).toContainText("Did you add a potentiometer block to your project?");
    await expect(page.locator("#ai-modal-body")).toContainText(
      "You might want to restart the test to exclude false negative errors.",
    );

    const capturedPrompt = await page.evaluate(() => (window as any).__lastAiPrompt as string);
    expect(capturedPrompt).toContain("Example Project");
    expect(capturedPrompt).toContain("External Button");
    expect(capturedPrompt).toContain('Module "potentiometer" #1 not found');
    expect(capturedPrompt).toContain("MakeCode");
    expect(capturedPrompt).toContain("**[FAIL]");
    expect(capturedPrompt).not.toContain("Project:");
    expect(capturedPrompt.toLowerCase()).not.toContain("false negative");
    expect(capturedPrompt.toLowerCase()).not.toContain("restart");
    expect(capturedPrompt.toLowerCase()).not.toContain("re-run");
    expect(capturedPrompt).not.toContain("at Object.");

    await page.locator("#ai-modal-close-btn").click();
    await expect(aiModal).toBeHidden();
  });

  test("mobile layout (375x667) stacks report above simulator with zero horizontal overflow", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto("./");

    const suiteSelect = page.locator("#suite-select");
    await expect(suiteSelect.locator('option[value="windshield_wipers.womts"]')).toHaveCount(1);
    await suiteSelect.selectOption("windshield_wipers.womts");

    await expect(page.locator("#suite-descr-btn")).toHaveText("info");
    await expect(page.locator(".start-row #share-btn")).toBeVisible();
    await expect(page.locator(".start-row #start-test-btn")).toBeVisible();

    const layoutMetrics = await page.evaluate(() => {
      const docEl = document.documentElement;
      const reportRect = document.querySelector(".report-pane")!.getBoundingClientRect();
      const simPaneRect = document.querySelector(".sim-pane")!.getBoundingClientRect();
      const simContainerRect = document.querySelector(".sim-container")!.getBoundingClientRect();
      const startRect = document.querySelector("#start-test-btn")!.getBoundingClientRect();
      const shareRect = document.querySelector("#share-btn")!.getBoundingClientRect();
      return {
        scrollWidth: docEl.scrollWidth,
        innerWidth: window.innerWidth,
        reportTop: reportRect.top,
        reportHeight: reportRect.height,
        simPaneTop: simPaneRect.top,
        simContainerHeight: simContainerRect.height,
        startHeight: startRect.height,
        shareHeight: shareRect.height,
      };
    });

    expect(layoutMetrics.scrollWidth).toBeLessThanOrEqual(layoutMetrics.innerWidth);
    expect(layoutMetrics.reportHeight).toBeGreaterThanOrEqual(120);
    expect(layoutMetrics.reportTop).toBeLessThan(layoutMetrics.simPaneTop);
    expect(layoutMetrics.simContainerHeight).toBeGreaterThanOrEqual(300);
    expect(Math.abs(layoutMetrics.shareHeight - layoutMetrics.startHeight)).toBeLessThanOrEqual(1);

    await page.locator("#share-btn").click();
    await expect(page.locator("#share-modal")).toBeVisible();
    const modalOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      cardRight: document.querySelector("#share-modal .modal-card")!.getBoundingClientRect().right,
    }));
    expect(modalOverflow.scrollWidth).toBeLessThanOrEqual(modalOverflow.innerWidth);
    expect(modalOverflow.cardRight).toBeLessThanOrEqual(375);
    await page.locator("#share-modal-close-btn").click();
    await expect(page.locator("#share-modal")).toBeHidden();
  });

  test("custom .womts dropdown extension, conflict modals, embedded DESCRIPTION download, and URL sharing", async ({ page }) => {
    const projectUrl = readExampleLink();
    await page.goto("./");

    const suiteSelect = page.locator("#suite-select");
    const descrBtn = page.locator("#suite-descr-btn");
    const downloadBtn = page.locator("#suite-download-btn");
    const fileInput = page.locator("#suite-file-input");

    await expect(suiteSelect.locator('option[value="windshield_wipers.womts"]')).toHaveCount(1);

    // 1. Download built-in suite -> embeds DESCRIPTION from tests/descriptions/*.md
    await suiteSelect.selectOption("windshield_wipers.womts");
    const [builtInDownload] = await Promise.all([
      page.waitForEvent("download"),
      downloadBtn.click(),
    ]);
    expect(builtInDownload.suggestedFilename()).toBe("windshield_wipers.womts");
    const downloadedBuiltInPath = await builtInDownload.path();
    const downloadedBuiltInText = fs.readFileSync(downloadedBuiltInPath!, "utf-8");
    expect(downloadedBuiltInText).toContain("const DESCRIPTION = `");
    expect(downloadedBuiltInText).toContain("Task 1 — Basic Wiping");

    // 2. Upload custom suite WITH inline DESCRIPTION -> appended & selected with ↑, info enabled
    const customV1 = `
const DESCRIPTION = \`# Custom Task\\nHold **A** to verify.\`;
suite({ title: "Custom With Info" });
test("Dummy", async () => {});
`;
    await fileInput.setInputFiles({
      name: "lab_custom.womts",
      mimeType: "text/plain",
      buffer: Buffer.from(customV1, "utf-8"),
    });
    await expect(suiteSelect).toHaveValue("custom:lab_custom.womts");
    await expect(suiteSelect.locator('option[value="custom:lab_custom.womts"]')).toHaveText(
      "Custom With Info ↑",
    );
    await expect(suiteSelect).toHaveClass(/is-custom-selected/);
    await expect(descrBtn).toBeEnabled();
    await descrBtn.click();
    await expect(page.locator("#descr-modal")).toBeVisible();
    await expect(page.locator("#descr-modal-body")).toContainText("Custom Task");
    await page.locator("#descr-modal-close-btn").click();

    // 3. Conflict with built-in filename -> shows error banner, keeps current selection
    await fileInput.setInputFiles({
      name: "example_project.womts",
      mimeType: "text/plain",
      buffer: Buffer.from(`suite({ title: "Hijack" });`, "utf-8"),
    });
    await expect(page.locator("#error-banner")).toBeVisible();
    await expect(page.locator("#error-banner")).toContainText("example_project.womts");
    await expect(suiteSelect).toHaveValue("custom:lab_custom.womts");

    // 4. Re-upload same custom filename -> conflict modal: Cancel keeps v1, Replace installs v2
    const customV2 = `
suite({ title: "Custom Replaced" });
test("Dummy", async () => {});
`;
    await fileInput.setInputFiles({
      name: "lab_custom.womts",
      mimeType: "text/plain",
      buffer: Buffer.from(customV2, "utf-8"),
    });
    const conflictModal = page.locator("#conflict-modal");
    await expect(conflictModal).toBeVisible();
    await expect(page.locator("#conflict-modal-message")).toHaveText(
      "Filename conflict. Replace Custom With Info or cancel the upload?",
    );
    await page.locator("#conflict-cancel-btn").click();
    await expect(conflictModal).toBeHidden();
    await expect(suiteSelect.locator('option[value="custom:lab_custom.womts"]')).toHaveText(
      "Custom With Info ↑",
    );

    await fileInput.setInputFiles({
      name: "lab_custom.womts",
      mimeType: "text/plain",
      buffer: Buffer.from(customV2, "utf-8"),
    });
    await expect(conflictModal).toBeVisible();
    await page.locator("#conflict-replace-btn").click();
    await expect(conflictModal).toBeHidden();
    await expect(suiteSelect.locator('option[value="custom:lab_custom.womts"]')).toHaveText(
      "Custom Replaced ↑",
    );
    await expect(descrBtn).toBeDisabled();

    // Re-upload a suite with description for share test
    await fileInput.setInputFiles({
      name: "shared_suite.womts",
      mimeType: "text/plain",
      buffer: Buffer.from(customV1, "utf-8"),
    });
    await page.locator("#project-url-input").fill(projectUrl);

    // 5. Share modal shows yellow "(encoded in URL)" badge and generates #suiteCode=z:...
    await page.locator("#share-btn").click();
    const shareModal = page.locator("#share-modal");
    await expect(shareModal).toBeVisible();
    await expect(page.locator("#share-suite-note")).toContainText("Custom With Info");
    await expect(page.locator("#share-suite-note .share-encoded-badge")).toHaveText("(encoded in URL)");
    await expect(page.locator("#share-url-output")).toHaveValue(/#suiteCode=z%3A/);
    const sharedUrl = await page.locator("#share-url-output").inputValue();
    await page.locator("#share-modal-close-btn").click();

    // 6. Visiting shared URL restores custom suite into dropdown with working info modal, no auto-start
    await page.goto(sharedUrl);
    await expect(suiteSelect).toHaveValue("custom:shared_suite.womts");
    await expect(suiteSelect.locator('option[value="custom:shared_suite.womts"]')).toHaveText(
      "Custom With Info ↑",
    );
    await expect(page.locator("#project-url-input")).toHaveValue(projectUrl);
    await expect(page.locator("#runner-status")).toHaveText("Idle");
    await expect(descrBtn).toBeEnabled();
    await descrBtn.click();
    await expect(page.locator("#descr-modal-body")).toContainText("Hold A to verify.");
    await page.locator("#descr-modal-close-btn").click();
  });

  test("wiki button navigates to /wiki/ with .womts tab, back link, reserved hover arrows, and mobile fit", async ({ page }) => {
    await page.goto("./");

    const mainFaviconHref = await page.locator('link[rel="icon"]').getAttribute("href");
    expect(mainFaviconHref).toContain("favicon.svg");
    const mainFaviconResp = await page.request.get(new URL(mainFaviconHref!, page.url()).toString());
    expect(mainFaviconResp.status()).toBe(200);
    expect(await mainFaviconResp.text()).toContain("<svg");

    const wikiLink = page.locator("#wiki-link-btn");
    await expect(wikiLink).toBeVisible();
    await expect(wikiLink).toHaveText("wiki");

    const beforeHover = await wikiLink.boundingBox();
    expect(beforeHover).not.toBeNull();
    await wikiLink.hover();
    const afterHover = await wikiLink.boundingBox();
    expect(afterHover).not.toBeNull();
    expect(Math.abs(afterHover!.width - beforeHover!.width)).toBeLessThanOrEqual(0.5);

    await wikiLink.click();
    await expect(page).toHaveURL(/\/wiki\/?$/);

    const wikiFaviconHref = await page.locator('link[rel="icon"]').getAttribute("href");
    expect(wikiFaviconHref).toContain("favicon.svg");
    const wikiFaviconResp = await page.request.get(new URL(wikiFaviconHref!, page.url()).toString());
    expect(wikiFaviconResp.status()).toBe(200);
    expect(await wikiFaviconResp.text()).toContain("<svg");

    const backLink = page.locator("#wiki-back-btn");
    await expect(backLink).toBeVisible();
    await expect(backLink).toHaveText("back");

    const activeTab = page.locator('.wiki-tab[data-tab-id="womts"]');
    await expect(activeTab).toBeVisible();
    await expect(activeTab).toHaveText(".womts");
    await expect(activeTab).toHaveAttribute("aria-selected", "true");

    await expect(page.locator("#wiki-content h1")).toContainText("Test File Syntax");
    await expect(page.locator("#wiki-content table").first()).toBeVisible();
    await expect(page.locator("#wiki-content h2[id]").first()).toBeVisible();

    await page.setViewportSize({ width: 375, height: 667 });
    const mobileOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(mobileOverflow.scrollWidth).toBeLessThanOrEqual(mobileOverflow.innerWidth);

    await backLink.click();
    await expect(page.locator("#start-test-btn")).toBeVisible();
  });
});
