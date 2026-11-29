import { createCodeAnalyzer } from "../analyzer/index.ts";
import { mountEditorAndLoadProject, type SimBridgeSession } from "../bridge/editorBridge.ts";
import {
  compileWomtsSuite,
  executeCompiledSuite,
  type StepResult,
  type SuiteRunReport,
} from "../runtime/runner.ts";
import { TestAbortedError } from "../runtime/wait.ts";
import { parseProjectUrl } from "../utils/url.ts";
import {
  formatReportAsJson,
  formatReportAsText,
  triggerDownload,
} from "./exporter.ts";

interface BuiltInSuiteEntry {
  file: string;
  name: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function statusBadgeText(status: StepResult["status"]): string {
  switch (status) {
    case "passed":
      return "PASS";
    case "failed":
      return "FAIL";
    case "running":
      return "RUN";
    case "skipped":
      return "SKIP";
    default:
      return "WAIT";
  }
}

function statusBadgeClass(status: StepResult["status"]): string {
  switch (status) {
    case "passed":
      return "badge-pass";
    case "failed":
      return "badge-fail";
    case "running":
      return "badge-run";
    case "skipped":
      return "badge-skip";
    default:
      return "badge-pending";
  }
}

export function mountTesterApp(root: HTMLElement): void {
  const baseUrl = import.meta.env.BASE_URL || "/pxt-microbit-wom-tester/";

  root.innerHTML = `
    <header class="topbar">
      <div class="topbar-title-row">
        <h1 class="topbar-title">MakeCode micro:bit WoM Automated Tester</h1>
        <span id="runner-status" class="topbar-status">Idle</span>
      </div>

      <div class="controls-grid">
        <div class="control-group">
          <label class="control-label" for="project-url-input">Project Link</label>
          <input
            id="project-url-input"
            class="text-input"
            type="url"
            placeholder="https://pavel98volk.github.io/pxt-microbit-wom-sim/#project:..."
            spellcheck="false"
          />
        </div>
        <div class="control-group">
          <button id="start-test-btn" class="btn btn-primary" type="button">Start test</button>
          <button id="stop-test-btn" class="btn btn-danger" type="button" hidden>Stop</button>
        </div>
      </div>

      <div class="controls-grid">
        <div class="control-group">
          <label class="control-label" for="suite-select">Test Suite</label>
          <select id="suite-select" class="select-input">
            <option value="">Loading built-in suites...</option>
          </select>
          <label id="suite-drop-zone" class="file-upload-label">
            <span id="uploaded-file-label">or Upload *.womts</span>
            <input id="suite-file-input" type="file" accept=".womts,.js,.txt" />
          </label>
          <button id="clear-upload-btn" class="btn btn-small" type="button" hidden>Use built-in</button>
        </div>
      </div>

      <div id="error-banner" class="error-banner" role="alert"></div>
    </header>

    <main class="workspace">
      <section class="report-pane" aria-label="Test Results">
        <div class="report-header">
          <div id="report-summary" class="summary-badges">
            <span>No test run yet</span>
          </div>
          <div class="control-group">
            <button id="export-json-btn" class="btn btn-small" type="button" disabled>Export JSON</button>
            <button id="export-txt-btn" class="btn btn-small" type="button" disabled>Export Text</button>
          </div>
        </div>
        <div id="report-list" class="report-list">
          <div class="empty-state">
            Paste a MakeCode WoM share link (<code>#project:</code>, <code>#pub:</code>, <code>#import:</code>, or <code>?import=</code>), choose a built-in <code>*.womts</code> suite or upload your own, and click <strong>Start test</strong>.
          </div>
        </div>
      </section>

      <section class="sim-pane" aria-label="Live Simulator Subwindow">
        <div class="sim-header">
          <span>Live MakeCode + WoM Simulator</span>
          <span id="sim-substatus">Waiting to launch</span>
        </div>
        <div id="sim-container" class="sim-container">
          <div class="sim-placeholder">
            The embedded MakeCode editor and live simulator will appear here during testing.
          </div>
        </div>
      </section>
    </main>
  `;

  const urlInput = root.querySelector<HTMLInputElement>("#project-url-input")!;
  const suiteSelect = root.querySelector<HTMLSelectElement>("#suite-select")!;
  const suiteFileInput = root.querySelector<HTMLInputElement>("#suite-file-input")!;
  const suiteDropZone = root.querySelector<HTMLLabelElement>("#suite-drop-zone")!;
  const uploadedFileLabel = root.querySelector<HTMLSpanElement>("#uploaded-file-label")!;
  const clearUploadBtn = root.querySelector<HTMLButtonElement>("#clear-upload-btn")!;
  const startBtn = root.querySelector<HTMLButtonElement>("#start-test-btn")!;
  const stopBtn = root.querySelector<HTMLButtonElement>("#stop-test-btn")!;
  const runnerStatus = root.querySelector<HTMLSpanElement>("#runner-status")!;
  const simSubstatus = root.querySelector<HTMLSpanElement>("#sim-substatus")!;
  const errorBanner = root.querySelector<HTMLDivElement>("#error-banner")!;
  const reportSummary = root.querySelector<HTMLDivElement>("#report-summary")!;
  const reportList = root.querySelector<HTMLDivElement>("#report-list")!;
  const exportJsonBtn = root.querySelector<HTMLButtonElement>("#export-json-btn")!;
  const exportTxtBtn = root.querySelector<HTMLButtonElement>("#export-txt-btn")!;
  const simContainer = root.querySelector<HTMLDivElement>("#sim-container")!;

  let uploadedSuite: { name: string; content: string } | null = null;
  let lastReport: SuiteRunReport | null = null;
  let activeAbort: AbortController | null = null;

  const setError = (msg: string | null) => {
    if (!msg) {
      errorBanner.textContent = "";
      errorBanner.classList.remove("visible");
    } else {
      errorBanner.textContent = msg;
      errorBanner.classList.add("visible");
    }
  };

  const renderSteps = (steps: StepResult[], suiteTitle?: string) => {
    const passed = steps.filter((s) => s.status === "passed").length;
    const failed = steps.filter((s) => s.status === "failed").length;
    const running = steps.filter((s) => s.status === "running").length;
    const skipped = steps.filter((s) => s.status === "skipped").length;

    reportSummary.innerHTML = `
      ${suiteTitle ? `<span>${escapeHtml(suiteTitle)}</span>` : ""}
      <span class="badge badge-pass">${passed} Passed</span>
      <span class="badge badge-fail">${failed} Failed</span>
      ${running ? `<span class="badge badge-run">${running} Running</span>` : ""}
      ${skipped ? `<span class="badge badge-skip">${skipped} Skipped</span>` : ""}
    `;

    reportList.innerHTML = steps
      .map((step) => {
        const logsHtml = step.logs.length
          ? `<ul class="step-logs">${step.logs.map((l) => `<li>${escapeHtml(l)}</li>`).join("")}</ul>`
          : "";

        let failHtml = "";
        if (step.status === "failed" && (step.customFailMsg || step.errorMessage)) {
          const reasonBlock = step.customFailMsg
            ? `<div class="step-fail-reason">${escapeHtml(step.customFailMsg)}</div>`
            : "";
          const errBlock = step.errorMessage
            ? `<div>${escapeHtml(step.errorMessage)}</div>`
            : "";
          const stackBlock = step.stack
            ? `<details class="step-stack-details"><summary>Stack trace</summary><pre>${escapeHtml(step.stack)}</pre></details>`
            : "";
          failHtml = `<div class="step-fail-callout">${reasonBlock}${errBlock}${stackBlock}</div>`;
        }

        const tagsHtml = (step.tags ?? [])
          .map((tag) => `<span class="step-tag">${escapeHtml(tag)}</span>`)
          .join("");

        return `
          <article class="step-card status-${step.status}" data-step-id="${escapeHtml(step.id)}">
            <div class="step-card-header">
              <div class="step-title-wrap">
                <span class="badge ${statusBadgeClass(step.status)}">${statusBadgeText(step.status)}</span>
                <span class="step-kind">${step.kind === "analysis" ? "Static" : "Sim"}</span>
                ${tagsHtml}
                <span class="step-name">${escapeHtml(step.name)}</span>
              </div>
              <span class="step-duration">${step.durationMs}ms</span>
            </div>
            ${logsHtml}
            ${failHtml}
          </article>
        `;
      })
      .join("");
  };

  const loadBuiltInSuites = async () => {
    try {
      const resp = await fetch(`${baseUrl}tests/index.json`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = (await resp.json()) as { suites?: BuiltInSuiteEntry[] };
      const suites = data.suites ?? [];
      if (suites.length === 0) {
        suiteSelect.innerHTML = `<option value="">No built-in suites found</option>`;
        return;
      }
      suiteSelect.innerHTML = suites
        .map((s) => `<option value="${escapeHtml(s.file)}">${escapeHtml(s.name)}</option>`)
        .join("");
    } catch (err) {
      suiteSelect.innerHTML = `<option value="">Failed to load suites</option>`;
      setError(`Could not load built-in suite index: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleUploadedFile = async (file: File) => {
    const content = await file.text();
    uploadedSuite = { name: file.name, content };
    uploadedFileLabel.textContent = `Uploaded: ${file.name}`;
    clearUploadBtn.hidden = false;
    setError(null);
  };

  suiteFileInput.addEventListener("change", () => {
    const file = suiteFileInput.files?.[0];
    if (file) {
      void handleUploadedFile(file);
    }
  });

  suiteDropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    suiteDropZone.classList.add("dragover");
  });
  suiteDropZone.addEventListener("dragleave", () => {
    suiteDropZone.classList.remove("dragover");
  });
  suiteDropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    suiteDropZone.classList.remove("dragover");
    const file = e.dataTransfer?.files?.[0];
    if (file) {
      void handleUploadedFile(file);
    }
  });

  clearUploadBtn.addEventListener("click", () => {
    uploadedSuite = null;
    suiteFileInput.value = "";
    uploadedFileLabel.textContent = "or Upload *.womts";
    clearUploadBtn.hidden = true;
  });

  exportJsonBtn.addEventListener("click", () => {
    if (!lastReport) return;
    triggerDownload("wom-test-report.json", formatReportAsJson(lastReport), "application/json");
  });

  exportTxtBtn.addEventListener("click", () => {
    if (!lastReport) return;
    triggerDownload("wom-test-report.txt", formatReportAsText(lastReport), "text/plain");
  });

  stopBtn.addEventListener("click", () => {
    activeAbort?.abort();
  });

  startBtn.addEventListener("click", async () => {
    setError(null);
    lastReport = null;
    exportJsonBtn.disabled = true;
    exportTxtBtn.disabled = true;

    let parsedUrl;
    try {
      parsedUrl = parseProjectUrl(urlInput.value);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return;
    }

    let suiteSource = "";
    let suiteName = "";
    try {
      if (uploadedSuite) {
        suiteSource = uploadedSuite.content;
        suiteName = uploadedSuite.name;
      } else {
        const selectedFile = suiteSelect.value;
        if (!selectedFile) {
          throw new Error("Please choose a built-in test suite or upload a *.womts file.");
        }
        const resp = await fetch(`${baseUrl}tests/${encodeURIComponent(selectedFile)}`);
        if (!resp.ok) {
          throw new Error(`Failed to fetch test suite "${selectedFile}" (HTTP ${resp.status})`);
        }
        suiteSource = await resp.text();
        suiteName = selectedFile;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return;
    }

    let compiled;
    try {
      compiled = compileWomtsSuite(suiteSource, suiteName.replace(/\.womts$/i, ""));
    } catch (err) {
      setError(`Test suite syntax error: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }

    const abortController = new AbortController();
    activeAbort = abortController;
    startBtn.disabled = true;
    stopBtn.hidden = false;
    runnerStatus.textContent = "Booting simulator...";
    simSubstatus.textContent = "Loading project...";

    const initialSteps: StepResult[] = [
      ...compiled.analyses.map((a, idx) => ({
        id: `analysis-${idx}`,
        kind: "analysis" as const,
        name: a.name,
        tags: a.tags,
        status: "pending" as const,
        durationMs: 0,
        logs: [],
      })),
      ...compiled.tests.map((t, idx) => ({
        id: `test-${idx}`,
        kind: "test" as const,
        name: t.name,
        tags: t.options.tags ?? [],
        status: "pending" as const,
        durationMs: 0,
        logs: [],
      })),
    ];
    renderSteps(initialSteps, compiled.config.title);

    let session: SimBridgeSession | null = null;
    try {
      session = await mountEditorAndLoadProject({
        container: simContainer,
        parsedUrl,
        signal: abortController.signal,
        onStatus: (msg) => {
          runnerStatus.textContent = msg;
          simSubstatus.textContent = msg;
        },
      });

      runnerStatus.textContent = "Running static program analysis...";

      const code = createCodeAnalyzer(session.projectFiles);
      const report = await executeCompiledSuite({
        compiled,
        projectUrl: parsedUrl.originalUrl,
        code,
        session,
        signal: abortController.signal,
        beforeSimTests: async () => {
          runnerStatus.textContent = "Switching to simulator view...";
          await session!.ensureSimViewAndReady({
            onStatus: (msg) => {
              runnerStatus.textContent = msg;
              simSubstatus.textContent = msg;
            },
          });
          simSubstatus.textContent = "Simulator running";
          runnerStatus.textContent = "Running simulator tests...";
        },
        callbacks: {
          onStepStart: (_step, all) => renderSteps(all, compiled.config.title),
          onStepLog: (_step, _msg) => {},
          onStepFinish: (_step, all) => renderSteps(all, compiled.config.title),
        },
      });

      lastReport = report;
      exportJsonBtn.disabled = false;
      exportTxtBtn.disabled = false;
      renderSteps(report.results, compiled.config.title);
      runnerStatus.textContent = `Done: ${report.summary.passed}/${report.summary.total} passed (${report.totalDurationMs}ms)`;
    } catch (err) {
      if (err instanceof TestAbortedError || abortController.signal.aborted) {
        runnerStatus.textContent = "Aborted";
      } else {
        setError(err instanceof Error ? err.message : String(err));
        runnerStatus.textContent = "Error";
      }
    } finally {
      if (session) {
        try {
          const removed = await session.cleanup();
          if (removed.length > 0) {
            simSubstatus.textContent = `Cleaned ${removed.length} temporary IDB project(s)`;
          }
        } catch {
          // ignore cleanup errors
        }
      }
      activeAbort = null;
      startBtn.disabled = false;
      stopBtn.hidden = true;
    }
  });

  void loadBuiltInSuites();
}
