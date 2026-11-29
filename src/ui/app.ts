import { mountEditorAndLoadProject, type SimBridgeSession } from "../bridge/editorBridge.ts";
import {
  compileWomtsSuite,
  executeCompiledSuite,
  type StepResult,
  type SuiteRunReport,
} from "../runtime/runner.ts";
import { TestAbortedError } from "../runtime/wait.ts";
import {
  downloadGeminiNano,
  getGeminiNanoAvailability,
  requestGeminiNanoAdvice,
} from "../utils/geminiNano.ts";
import { renderMarkdownToHtml } from "../utils/markdown.ts";
import {
  buildShareUrl,
  decodeCustomSuitePayload,
  encodeCustomSuitePayload,
  parseShareParams,
} from "../utils/shareLink.ts";
import { parseProjectUrl } from "../utils/url.ts";
import { embedDescriptionInWomts, extractWomtsMetadata } from "../utils/womtsMeta.ts";
import {
  formatReportAsJson,
  formatReportAsText,
  formatReportForAi,
  triggerDownload,
} from "./exporter.ts";

interface BuiltInSuiteEntry {
  file: string;
  name: string;
  descriptionFile?: string;
}

interface CustomSuiteEntry {
  id: string;
  fileName: string;
  name: string;
  content: string;
  description?: string;
}

type SelectedSuite =
  | { kind: "builtin"; entry: BuiltInSuiteEntry }
  | { kind: "custom"; entry: CustomSuiteEntry };

type RunUiState = "idle" | "running" | "passed" | "failed";

const PLAY_ICON = `<svg class="btn-icon" width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4.25 2.5a.75.75 0 0 1 .78.04l8.25 5a.75.75 0 0 1 0 1.28l-8.25 5A.75.75 0 0 1 3.85 13.2V3.14a.75.75 0 0 1 .4-.64Z"/></svg>`;
const STOP_ICON = `<svg class="btn-icon" width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="3" y="3" width="10" height="10" rx="1.5"/></svg>`;
const SHARE_ICON = `<svg class="btn-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="3.5" r="1.75"/><circle cx="4" cy="8" r="1.75"/><circle cx="12" cy="12.5" r="1.75"/><path d="M5.55 7.1 10.45 4.4M5.55 8.9l4.9 2.7"/></svg>`;
const UPLOAD_ICON = `<svg class="btn-icon" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 13V3.5M3.5 7.5 8 3l4.5 4.5"/></svg>`;
const DOWNLOAD_ICON = `<svg class="btn-icon" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3v9.5M3.5 8.5 8 13l4.5-4.5"/></svg>`;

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
        <div class="topbar-brand">
          <h1 class="topbar-title">MakeCode micro:bit WoM Tester</h1>
          <a id="wiki-link-btn" class="btn btn-small nav-pill-link nav-pill-forward" href="${baseUrl}wiki/">wiki</a>
        </div>
        <span id="runner-status" class="topbar-status">Idle</span>
      </div>

      <div id="suite-drop-zone" class="control-group suite-control-group">
        <label class="control-label" for="suite-select">Test Suite</label>
        <div class="suite-select-group">
          <select id="suite-select" class="select-input">
            <option value="">Loading built-in suites...</option>
          </select>
          <button id="suite-descr-btn" class="btn btn-glued-info" type="button" disabled>info</button>
        </div>
        <label id="suite-upload-btn" class="btn btn-icon-only file-upload-btn" title="Upload *.womts" aria-label="Upload *.womts">
          ${UPLOAD_ICON}
          <input id="suite-file-input" type="file" accept=".womts,.js,.txt" />
        </label>
        <button id="suite-download-btn" class="btn btn-icon-only" type="button" title="Download *.womts" aria-label="Download *.womts" disabled>
          ${DOWNLOAD_ICON}
        </button>
      </div>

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

      <div class="start-row">
        <button id="start-test-btn" class="btn btn-primary btn-run-toggle" type="button" disabled>${PLAY_ICON}<span>Start test</span></button>
        <button id="stop-test-btn" class="btn btn-danger btn-run-toggle" type="button" hidden>${STOP_ICON}<span>Stop</span></button>
        <button id="share-btn" class="btn btn-action" type="button" disabled>${SHARE_ICON}<span>Share</span></button>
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
          <details id="report-description" class="report-description" hidden>
            <summary>Task Description</summary>
            <div id="report-description-body" class="markdown-body"></div>
          </details>
          <div id="report-steps" class="report-steps">
            <div class="empty-state">
              Paste a MakeCode WoM share link (<code>#project:</code>, <code>#pub:</code>, <code>#import:</code>, or <code>?import=</code>), choose a built-in <code>*.womts</code> suite or upload your own, and click <strong>Start test</strong>.
            </div>
          </div>
          <div id="ai-advice-bar" class="ai-advice-bar" hidden>
            <button id="ai-advice-btn" class="btn btn-primary" type="button">AI advice</button>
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

    <div id="descr-modal" class="modal-backdrop" hidden role="dialog" aria-modal="true" aria-labelledby="descr-modal-title">
      <div class="modal-card">
        <div class="modal-header">
          <h2 id="descr-modal-title" class="modal-title">Task Description</h2>
        </div>
        <div id="descr-modal-body" class="modal-body markdown-body"></div>
        <div class="modal-footer">
          <button id="descr-modal-close-btn" class="btn modal-close-btn" type="button" aria-label="Close description">x</button>
        </div>
      </div>
    </div>

    <div id="share-modal" class="modal-backdrop" hidden role="dialog" aria-modal="true" aria-labelledby="share-modal-title">
      <div class="modal-card">
        <div class="modal-header">
          <h2 id="share-modal-title" class="modal-title">Share Link</h2>
        </div>
        <div class="modal-body share-modal-body">
          <p class="share-hint">Choose what to embed in the shareable link (recipients will see fields pre-filled and can click <strong>Start test</strong>):</p>
          <label class="share-check-row">
            <input id="share-include-project" type="checkbox" />
            <span>Include project link</span>
            <span id="share-project-note" class="share-note"></span>
          </label>
          <label class="share-check-row">
            <input id="share-include-suite" type="checkbox" />
            <span>Include test suite</span>
            <span id="share-suite-note" class="share-note"></span>
          </label>
          <div class="share-output-row">
            <input id="share-url-output" class="text-input" type="text" readonly spellcheck="false" aria-label="Generated share URL" />
            <button id="share-copy-btn" class="btn btn-primary" type="button">Copy link</button>
          </div>
        </div>
        <div class="modal-footer">
          <button id="share-modal-close-btn" class="btn modal-close-btn" type="button" aria-label="Close share dialog">x</button>
        </div>
      </div>
    </div>

    <div id="ai-modal" class="modal-backdrop" hidden role="dialog" aria-modal="true" aria-labelledby="ai-modal-title">
      <div class="modal-card">
        <div class="modal-header">
          <h2 id="ai-modal-title" class="modal-title">AI Advice (Gemini Nano) <span class="ai-hallucination-warn">expect hallucinations</span></h2>
        </div>
        <div id="ai-modal-body" class="modal-body markdown-body"></div>
        <div class="modal-footer">
          <button id="ai-modal-close-btn" class="btn modal-close-btn" type="button" aria-label="Close AI advice">x</button>
        </div>
      </div>
    </div>

    <div id="conflict-modal" class="modal-backdrop" hidden role="dialog" aria-modal="true" aria-labelledby="conflict-modal-title">
      <div class="modal-card">
        <div class="modal-header">
          <h2 id="conflict-modal-title" class="modal-title">Filename Conflict</h2>
        </div>
        <div class="modal-body">
          <p id="conflict-modal-message"></p>
        </div>
        <div class="modal-footer conflict-modal-footer">
          <button id="conflict-replace-btn" class="btn btn-primary" type="button">Replace</button>
          <button id="conflict-cancel-btn" class="btn" type="button">Cancel</button>
        </div>
      </div>
    </div>
  `;

  const urlInput = root.querySelector<HTMLInputElement>("#project-url-input")!;
  const suiteSelect = root.querySelector<HTMLSelectElement>("#suite-select")!;
  const suiteDescrBtn = root.querySelector<HTMLButtonElement>("#suite-descr-btn")!;
  const suiteFileInput = root.querySelector<HTMLInputElement>("#suite-file-input")!;
  const suiteDropZone = root.querySelector<HTMLDivElement>("#suite-drop-zone")!;
  const suiteDownloadBtn = root.querySelector<HTMLButtonElement>("#suite-download-btn")!;
  const shareBtn = root.querySelector<HTMLButtonElement>("#share-btn")!;
  const startBtn = root.querySelector<HTMLButtonElement>("#start-test-btn")!;
  const stopBtn = root.querySelector<HTMLButtonElement>("#stop-test-btn")!;
  const runnerStatus = root.querySelector<HTMLSpanElement>("#runner-status")!;
  const simSubstatus = root.querySelector<HTMLSpanElement>("#sim-substatus")!;
  const errorBanner = root.querySelector<HTMLDivElement>("#error-banner")!;
  const reportSummary = root.querySelector<HTMLDivElement>("#report-summary")!;
  const reportDescription = root.querySelector<HTMLDetailsElement>("#report-description")!;
  const reportDescriptionBody = root.querySelector<HTMLDivElement>("#report-description-body")!;
  const reportSteps = root.querySelector<HTMLDivElement>("#report-steps")!;
  const aiAdviceBar = root.querySelector<HTMLDivElement>("#ai-advice-bar")!;
  const aiAdviceBtn = root.querySelector<HTMLButtonElement>("#ai-advice-btn")!;
  const exportJsonBtn = root.querySelector<HTMLButtonElement>("#export-json-btn")!;
  const exportTxtBtn = root.querySelector<HTMLButtonElement>("#export-txt-btn")!;
  const simContainer = root.querySelector<HTMLDivElement>("#sim-container")!;
  const descrModal = root.querySelector<HTMLDivElement>("#descr-modal")!;
  const descrModalTitle = root.querySelector<HTMLHeadingElement>("#descr-modal-title")!;
  const descrModalBody = root.querySelector<HTMLDivElement>("#descr-modal-body")!;
  const descrModalCloseBtn = root.querySelector<HTMLButtonElement>("#descr-modal-close-btn")!;
  const shareModal = root.querySelector<HTMLDivElement>("#share-modal")!;
  const shareIncludeProject = root.querySelector<HTMLInputElement>("#share-include-project")!;
  const shareIncludeSuite = root.querySelector<HTMLInputElement>("#share-include-suite")!;
  const shareProjectNote = root.querySelector<HTMLSpanElement>("#share-project-note")!;
  const shareSuiteNote = root.querySelector<HTMLSpanElement>("#share-suite-note")!;
  const shareUrlOutput = root.querySelector<HTMLInputElement>("#share-url-output")!;
  const shareCopyBtn = root.querySelector<HTMLButtonElement>("#share-copy-btn")!;
  const shareModalCloseBtn = root.querySelector<HTMLButtonElement>("#share-modal-close-btn")!;
  const aiModal = root.querySelector<HTMLDivElement>("#ai-modal")!;
  const aiModalBody = root.querySelector<HTMLDivElement>("#ai-modal-body")!;
  const aiModalCloseBtn = root.querySelector<HTMLButtonElement>("#ai-modal-close-btn")!;
  const conflictModal = root.querySelector<HTMLDivElement>("#conflict-modal")!;
  const conflictModalMessage = root.querySelector<HTMLParagraphElement>("#conflict-modal-message")!;
  const conflictReplaceBtn = root.querySelector<HTMLButtonElement>("#conflict-replace-btn")!;
  const conflictCancelBtn = root.querySelector<HTMLButtonElement>("#conflict-cancel-btn")!;

  let builtInSuites = new Map<string, BuiltInSuiteEntry>();
  let builtInsLoaded = false;
  const customSuites = new Map<string, CustomSuiteEntry>();
  const descriptionCache = new Map<string, { md: string; html: string }>();
  let lastReport: SuiteRunReport | null = null;
  let lastRunDescriptionMd: string | null = null;
  let activeAbort: AbortController | null = null;
  let pendingSuiteFromUrl: string | undefined;
  let shareUpdateSeq = 0;
  let activeConflictCancel: (() => void) | null = null;
  let aiBtnMode: "hidden" | "download" | "downloading" | "advice" = "hidden";
  let aiPollTimer: number | null = null;
  const stepCardMap = new Map<string, HTMLElement>();

  const setRunState = (state: RunUiState) => {
    document.documentElement.dataset.runState = state;
    root.dataset.runState = state;
  };
  setRunState("idle");

  const stopAiPoll = () => {
    if (aiPollTimer !== null) {
      window.clearInterval(aiPollTimer);
      aiPollTimer = null;
    }
  };

  const setAiButtonState = (
    mode: "hidden" | "download" | "downloading" | "advice",
    progressPct?: number,
  ) => {
    aiBtnMode = mode;
    if (mode === "hidden") {
      aiAdviceBar.hidden = true;
      aiAdviceBtn.disabled = false;
      aiAdviceBtn.textContent = "AI advice";
      return;
    }
    aiAdviceBar.hidden = false;
    if (mode === "download") {
      aiAdviceBtn.disabled = false;
      aiAdviceBtn.textContent = "Download AI";
    } else if (mode === "downloading") {
      aiAdviceBtn.disabled = true;
      aiAdviceBtn.textContent =
        progressPct !== undefined ? `Downloading ${progressPct}%` : "Downloading...";
    } else {
      aiAdviceBtn.disabled = false;
      aiAdviceBtn.textContent = "AI advice";
    }
  };

  const getSelectedSuite = (): SelectedSuite | null => {
    const val = suiteSelect.value;
    if (!val) return null;
    if (val.startsWith("custom:")) {
      const entry = customSuites.get(val);
      return entry ? { kind: "custom", entry } : null;
    }
    const builtIn = builtInSuites.get(val);
    return builtIn ? { kind: "builtin", entry: builtIn } : null;
  };

  const updateControlStates = () => {
    const selected = getSelectedSuite();
    const hasProject = urlInput.value.trim().length > 0;
    const hasDescription =
      selected?.kind === "builtin"
        ? Boolean(selected.entry.descriptionFile)
        : selected?.kind === "custom"
          ? Boolean(selected.entry.description)
          : false;

    suiteSelect.classList.toggle("is-custom-selected", selected?.kind === "custom");
    suiteDescrBtn.disabled = !hasDescription;
    suiteDownloadBtn.disabled = !selected;
    shareBtn.disabled = !hasProject && !selected;
    startBtn.disabled = Boolean(activeAbort) || !hasProject || !selected;
  };

  const rebuildSuiteSelectOptions = (selectedValue?: string) => {
    const targetValue = selectedValue !== undefined ? selectedValue : suiteSelect.value;
    const hasBuiltIns = builtInSuites.size > 0;
    const hasCustoms = customSuites.size > 0;

    if (!builtInsLoaded && !hasCustoms) {
      suiteSelect.innerHTML = `<option value="">Loading built-in suites...</option>`;
      updateControlStates();
      return;
    }

    const optionsHtml: string[] = [];
    if (!hasBuiltIns && !hasCustoms) {
      optionsHtml.push(`<option value="">No built-in suites found</option>`);
    } else {
      optionsHtml.push(`<option value="">— Select a test suite —</option>`);
    }

    for (const s of builtInSuites.values()) {
      optionsHtml.push(`<option value="${escapeHtml(s.file)}">${escapeHtml(s.name)}</option>`);
    }
    for (const c of customSuites.values()) {
      optionsHtml.push(
        `<option value="${escapeHtml(c.id)}" class="custom-suite-option">${escapeHtml(c.name)} ↑</option>`,
      );
    }

    suiteSelect.innerHTML = optionsHtml.join("");
    if (targetValue && (builtInSuites.has(targetValue) || customSuites.has(targetValue))) {
      suiteSelect.value = targetValue;
    } else {
      suiteSelect.value = "";
    }
    updateControlStates();
  };

  const fetchDescription = async (
    descriptionFile: string,
  ): Promise<{ md: string; html: string }> => {
    const cached = descriptionCache.get(descriptionFile);
    if (cached !== undefined) return cached;
    const resp = await fetch(`${baseUrl}tests/${descriptionFile}`);
    if (!resp.ok) {
      throw new Error(`Failed to fetch description (${resp.status})`);
    }
    const md = await resp.text();
    const entry = { md, html: renderMarkdownToHtml(md) };
    descriptionCache.set(descriptionFile, entry);
    return entry;
  };

  const closeDescrModal = () => {
    descrModal.hidden = true;
  };

  const closeShareModal = () => {
    shareModal.hidden = true;
  };

  const closeAiModal = () => {
    aiModal.hidden = true;
  };

  const updateShareUrlOutput = async () => {
    const seq = ++shareUpdateSeq;
    const projectUrl = shareIncludeProject.checked ? urlInput.value.trim() : undefined;
    const selected = getSelectedSuite();
    const includeSuite = shareIncludeSuite.checked && Boolean(selected);

    let suiteFile: string | undefined;
    let customSuitePayload: string | undefined;

    if (includeSuite && selected?.kind === "builtin") {
      suiteFile = selected.entry.file;
    } else if (includeSuite && selected?.kind === "custom") {
      shareCopyBtn.disabled = true;
      shareUrlOutput.value = "Encoding suite...";
      customSuitePayload = await encodeCustomSuitePayload({
        fileName: selected.entry.fileName,
        content: selected.entry.content,
      });
      if (seq !== shareUpdateSeq) return;
    }

    const generated = buildShareUrl({
      baseHref: window.location.href,
      projectUrl,
      suiteFile,
      customSuitePayload,
    });
    if (seq !== shareUpdateSeq) return;
    shareUrlOutput.value = generated;
    shareCopyBtn.disabled = !projectUrl && !suiteFile && !customSuitePayload;
    shareCopyBtn.textContent = "Copy link";
  };

  const openShareModal = () => {
    const hasProject = urlInput.value.trim().length > 0;
    const selected = getSelectedSuite();
    const hasSuite = Boolean(selected);

    shareIncludeProject.disabled = !hasProject;
    shareIncludeProject.checked = hasProject;
    shareProjectNote.textContent = hasProject ? "" : "(no project link entered)";

    shareIncludeSuite.disabled = !hasSuite;
    shareIncludeSuite.checked = hasSuite;
    if (selected?.kind === "builtin") {
      shareSuiteNote.textContent = `(${selected.entry.name})`;
    } else if (selected?.kind === "custom") {
      shareSuiteNote.innerHTML = `(${escapeHtml(selected.entry.name)}) <strong class="share-encoded-badge">(encoded in URL)</strong>`;
    } else {
      shareSuiteNote.textContent = "(no test suite selected)";
    }

    void updateShareUrlOutput();
    shareModal.hidden = false;
    shareModalCloseBtn.focus();
  };

  const selectBuiltInSuiteByParam = (target: string | undefined): void => {
    if (!target || builtInSuites.size === 0) return;
    const exact = builtInSuites.get(target);
    const withExt = target.endsWith(".womts") ? undefined : builtInSuites.get(`${target}.womts`);
    const match = exact ?? withExt;
    if (match) {
      suiteSelect.value = match.file;
      updateControlStates();
    }
  };

  const applyShareParamsFromLocation = async (clearMissing: boolean = false) => {
    const parsed = parseShareParams(window.location);
    if (parsed.projectUrl) {
      urlInput.value = parsed.projectUrl;
    } else if (clearMissing) {
      urlInput.value = "";
    }

    if (parsed.customSuitePayload) {
      pendingSuiteFromUrl = undefined;
      const decoded = await decodeCustomSuitePayload(parsed.customSuitePayload);
      if (!decoded) {
        setError("Could not decode custom test suite from URL.");
        updateControlStates();
        return;
      }
      const fallbackTitle = decoded.fileName.replace(/\.womts$/i, "");
      const meta = extractWomtsMetadata(decoded.content, fallbackTitle);
      const id = `custom:${decoded.fileName}`;
      customSuites.set(id, {
        id,
        fileName: decoded.fileName,
        name: meta.title,
        content: decoded.content,
        description: meta.description,
      });
      rebuildSuiteSelectOptions(id);
      return;
    }

    if (parsed.suiteFile) {
      pendingSuiteFromUrl = parsed.suiteFile;
      selectBuiltInSuiteByParam(parsed.suiteFile);
    }
    updateControlStates();
  };

  const setError = (msg: string | null) => {
    if (!msg) {
      errorBanner.textContent = "";
      errorBanner.classList.remove("visible");
    } else {
      errorBanner.textContent = msg;
      errorBanner.classList.add("visible");
    }
  };

  const renderSummary = (steps: StepResult[], suiteTitle?: string) => {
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
  };

  const renderStepCardInnerHtml = (step: StepResult): string => {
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
    const durationText =
      step.status === "pending" || step.status === "running" ? "" : `${step.durationMs}ms`;

    return `
      <div class="step-card-header">
        <div class="step-title-wrap">
          <span class="badge ${statusBadgeClass(step.status)}">${statusBadgeText(step.status)}</span>
          <span class="step-kind">${step.kind === "analysis" ? "Static" : "Sim"}</span>
          ${tagsHtml}
          <span class="step-name">${escapeHtml(step.name)}</span>
        </div>
        ${durationText ? `<span class="step-duration">${durationText}</span>` : ""}
      </div>
      ${logsHtml}
      ${failHtml}
    `;
  };

  const initStepCards = (steps: StepResult[], suiteTitle?: string) => {
    renderSummary(steps, suiteTitle);
    stepCardMap.clear();
    const fragment = document.createDocumentFragment();
    for (const step of steps) {
      const card = document.createElement("article");
      card.className = `step-card status-${step.status}`;
      card.dataset.stepId = step.id;
      card.innerHTML = renderStepCardInnerHtml(step);
      stepCardMap.set(step.id, card);
      fragment.appendChild(card);
    }
    reportSteps.replaceChildren(fragment);
  };

  const patchStepCard = (step: StepResult) => {
    const card = stepCardMap.get(step.id);
    if (!card) return;
    card.className = `step-card status-${step.status}`;
    card.innerHTML = renderStepCardInnerHtml(step);
  };

  const syncStepCards = (steps: StepResult[], suiteTitle?: string) => {
    renderSummary(steps, suiteTitle);
    if (steps.length !== stepCardMap.size || steps.some((s) => !stepCardMap.has(s.id))) {
      initStepCards(steps, suiteTitle);
      return;
    }
    for (const step of steps) {
      patchStepCard(step);
    }
  };

  const loadBuiltInSuites = async () => {
    try {
      const resp = await fetch(`${baseUrl}tests/index.json`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = (await resp.json()) as { suites?: BuiltInSuiteEntry[] };
      const suites = data.suites ?? [];
      builtInSuites = new Map(suites.map((s) => [s.file, s]));
      builtInsLoaded = true;

      const selectedBefore = suiteSelect.value;
      const keepCustomId = selectedBefore.startsWith("custom:") ? selectedBefore : undefined;
      rebuildSuiteSelectOptions(keepCustomId);

      if (!keepCustomId && pendingSuiteFromUrl) {
        selectBuiltInSuiteByParam(pendingSuiteFromUrl);
      }
      updateControlStates();
    } catch (err) {
      builtInsLoaded = true;
      const selectedBefore = suiteSelect.value;
      const keepCustomId = selectedBefore.startsWith("custom:") ? selectedBefore : undefined;
      if (keepCustomId) {
        rebuildSuiteSelectOptions(keepCustomId);
      } else {
        suiteSelect.innerHTML = `<option value="">Failed to load suites</option>`;
        updateControlStates();
      }
      setError(`Could not load built-in suite index: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  urlInput.addEventListener("input", updateControlStates);
  urlInput.addEventListener("change", updateControlStates);

  suiteSelect.addEventListener("change", () => {
    updateControlStates();
  });

  suiteDescrBtn.addEventListener("click", async () => {
    const selected = getSelectedSuite();
    if (!selected) return;
    setError(null);

    if (selected.kind === "builtin") {
      if (!selected.entry.descriptionFile) return;
      try {
        const { html } = await fetchDescription(selected.entry.descriptionFile);
        descrModalTitle.textContent = `${selected.entry.name} — Task Description`;
        descrModalBody.innerHTML = html;
        descrModal.hidden = false;
        descrModalCloseBtn.focus();
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
      return;
    }

    if (!selected.entry.description) return;
    descrModalTitle.textContent = `${selected.entry.name} — Task Description`;
    descrModalBody.innerHTML = renderMarkdownToHtml(selected.entry.description);
    descrModal.hidden = false;
    descrModalCloseBtn.focus();
  });

  descrModalCloseBtn.addEventListener("click", closeDescrModal);
  descrModal.addEventListener("click", (e) => {
    if (e.target === descrModal) {
      closeDescrModal();
    }
  });

  shareBtn.addEventListener("click", openShareModal);
  shareIncludeProject.addEventListener("change", () => {
    void updateShareUrlOutput();
  });
  shareIncludeSuite.addEventListener("change", () => {
    void updateShareUrlOutput();
  });
  shareCopyBtn.addEventListener("click", async () => {
    const text = shareUrlOutput.value;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      shareUrlOutput.select();
      document.execCommand("copy");
    }
    shareCopyBtn.textContent = "Copied!";
    setTimeout(() => {
      if (!shareModal.hidden) {
        shareCopyBtn.textContent = "Copy link";
      }
    }, 1500);
  });
  shareModalCloseBtn.addEventListener("click", closeShareModal);
  shareModal.addEventListener("click", (e) => {
    if (e.target === shareModal) {
      closeShareModal();
    }
  });

  aiAdviceBtn.addEventListener("click", async () => {
    if (aiBtnMode === "download") {
      stopAiPoll();
      setAiButtonState("downloading", 0);
      setError(null);
      try {
        await downloadGeminiNano((pct) => {
          if (aiBtnMode === "downloading") {
            setAiButtonState("downloading", pct);
          }
        });
        if (lastReport) {
          setAiButtonState("advice");
        } else {
          setAiButtonState("hidden");
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        setAiButtonState("download");
      }
      return;
    }

    if (aiBtnMode !== "advice" || !lastReport) return;
    aiModalBody.innerHTML = `<p class="ai-loading">Analyzing results with Gemini Nano...</p>`;
    aiModal.hidden = false;
    aiAdviceBtn.disabled = true;
    aiModalCloseBtn.focus();

    let pendingAiPartial: string | null = null;
    let aiRafId: number | null = null;
    const cancelPendingAiRender = () => {
      if (aiRafId !== null) {
        window.cancelAnimationFrame(aiRafId);
        aiRafId = null;
      }
      pendingAiPartial = null;
    };

    try {
      const allPassed = lastReport.summary.failed === 0 && lastReport.summary.total > 0;
      const reply = await requestGeminiNanoAdvice(
        {
          taskDescriptionMd: lastRunDescriptionMd,
          reportText: formatReportForAi(lastReport),
          allPassed,
        },
        undefined,
        (partial) => {
          pendingAiPartial = partial;
          if (aiRafId === null) {
            aiRafId = window.requestAnimationFrame(() => {
              aiRafId = null;
              if (pendingAiPartial !== null) {
                aiModalBody.innerHTML = renderMarkdownToHtml(pendingAiPartial);
                pendingAiPartial = null;
              }
            });
          }
        },
      );
      cancelPendingAiRender();
      const renderedReply = renderMarkdownToHtml(reply);
      aiModalBody.innerHTML = allPassed
        ? renderedReply
        : `${renderedReply}<p class="ai-restart-note">You might want to restart the test to exclude false negative errors.</p>`;
    } catch (err) {
      cancelPendingAiRender();
      aiModalBody.innerHTML = `<p class="ai-error">${escapeHtml(err instanceof Error ? err.message : String(err))}</p>`;
    } finally {
      if (aiBtnMode === "advice") {
        aiAdviceBtn.disabled = false;
      }
    }
  });
  aiModalCloseBtn.addEventListener("click", closeAiModal);
  aiModal.addEventListener("click", (e) => {
    if (e.target === aiModal) {
      closeAiModal();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!descrModal.hidden) closeDescrModal();
      if (!shareModal.hidden) closeShareModal();
      if (!aiModal.hidden) closeAiModal();
      if (!conflictModal.hidden) activeConflictCancel?.();
    }
  });

  const resolveConflictPrompt = (existingName: string): Promise<boolean> => {
    return new Promise((resolve) => {
      let settled = false;
      const cleanup = () => {
        conflictModal.hidden = true;
        conflictReplaceBtn.removeEventListener("click", onReplace);
        conflictCancelBtn.removeEventListener("click", onCancel);
        conflictModal.removeEventListener("click", onBackdropClick);
        activeConflictCancel = null;
      };
      const finish = (shouldReplace: boolean) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(shouldReplace);
      };
      const onReplace = () => finish(true);
      const onCancel = () => finish(false);
      const onBackdropClick = (e: MouseEvent) => {
        if (e.target === conflictModal) finish(false);
      };

      activeConflictCancel = onCancel;
      conflictModalMessage.textContent = `Filename conflict. Replace ${existingName} or cancel the upload?`;
      conflictReplaceBtn.addEventListener("click", onReplace);
      conflictCancelBtn.addEventListener("click", onCancel);
      conflictModal.addEventListener("click", onBackdropClick);
      conflictModal.hidden = false;
      conflictCancelBtn.focus();
    });
  };

  const handleUploadedFile = async (file: File) => {
    const content = await file.text();
    suiteFileInput.value = "";
    const lowerName = file.name.toLowerCase();

    for (const builtIn of builtInSuites.values()) {
      if (builtIn.file.toLowerCase() === lowerName) {
        setError(`Filename conflict: "${file.name}" matches a default test suite.`);
        return;
      }
    }

    let conflictingKey: string | null = null;
    let conflictingEntry: CustomSuiteEntry | null = null;
    for (const [key, entry] of customSuites.entries()) {
      if (entry.fileName.toLowerCase() === lowerName) {
        conflictingKey = key;
        conflictingEntry = entry;
        break;
      }
    }

    if (conflictingEntry) {
      const shouldReplace = await resolveConflictPrompt(conflictingEntry.name);
      if (!shouldReplace) {
        return;
      }
      if (conflictingKey) {
        customSuites.delete(conflictingKey);
      }
    }

    const fallbackTitle = file.name.replace(/\.womts$/i, "");
    const meta = extractWomtsMetadata(content, fallbackTitle);
    const id = `custom:${file.name}`;
    customSuites.set(id, {
      id,
      fileName: file.name,
      name: meta.title,
      content,
      description: meta.description,
    });
    rebuildSuiteSelectOptions(id);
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

  suiteDownloadBtn.addEventListener("click", async () => {
    const selected = getSelectedSuite();
    if (!selected) return;
    setError(null);

    if (selected.kind === "custom") {
      triggerDownload(selected.entry.fileName, selected.entry.content, "text/plain");
      return;
    }

    try {
      const resp = await fetch(`${baseUrl}tests/${encodeURIComponent(selected.entry.file)}`);
      if (!resp.ok) {
        throw new Error(`Failed to fetch test suite "${selected.entry.file}" (HTTP ${resp.status})`);
      }
      let source = await resp.text();
      if (
        extractWomtsMetadata(source, "").description === undefined &&
        selected.entry.descriptionFile
      ) {
        try {
          const { md } = await fetchDescription(selected.entry.descriptionFile);
          source = embedDescriptionInWomts(source, md);
        } catch {
          // download suite even if description file failed to load
        }
      }
      triggerDownload(selected.entry.file, source, "text/plain");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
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
    stopAiPoll();
    lastReport = null;
    lastRunDescriptionMd = null;
    setAiButtonState("hidden");
    exportJsonBtn.disabled = true;
    exportTxtBtn.disabled = true;

    let parsedUrl;
    try {
      parsedUrl = parseProjectUrl(urlInput.value);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return;
    }

    const selected = getSelectedSuite();
    let suiteSource = "";
    let suiteName = "";
    try {
      if (!selected) {
        throw new Error("Please choose a built-in test suite or upload a *.womts file.");
      }
      if (selected.kind === "custom") {
        suiteSource = selected.entry.content;
        suiteName = selected.entry.fileName;
      } else {
        const resp = await fetch(`${baseUrl}tests/${encodeURIComponent(selected.entry.file)}`);
        if (!resp.ok) {
          throw new Error(`Failed to fetch test suite "${selected.entry.file}" (HTTP ${resp.status})`);
        }
        suiteSource = await resp.text();
        suiteName = selected.entry.file;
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

    if (compiled.description) {
      lastRunDescriptionMd = compiled.description;
      reportDescriptionBody.innerHTML = renderMarkdownToHtml(compiled.description);
      reportDescription.open = false;
      reportDescription.hidden = false;
    } else if (selected.kind === "builtin" && selected.entry.descriptionFile) {
      try {
        const { md, html } = await fetchDescription(selected.entry.descriptionFile);
        lastRunDescriptionMd = md;
        reportDescriptionBody.innerHTML = html;
        reportDescription.open = false;
        reportDescription.hidden = false;
      } catch {
        lastRunDescriptionMd = null;
        reportDescription.hidden = true;
        reportDescriptionBody.innerHTML = "";
      }
    } else {
      lastRunDescriptionMd = null;
      reportDescription.hidden = true;
      reportDescriptionBody.innerHTML = "";
    }

    const abortController = new AbortController();
    activeAbort = abortController;
    const hadStartFocus = document.activeElement === startBtn;
    startBtn.disabled = true;
    startBtn.hidden = true;
    stopBtn.hidden = false;
    if (hadStartFocus) {
      stopBtn.focus();
    }
    setRunState("running");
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
    initStepCards(initialSteps, compiled.config.title);

    let session: SimBridgeSession | null = null;
    try {
      session = await mountEditorAndLoadProject({
        container: simContainer,
        parsedUrl,
        signal: abortController.signal,
        onStatus: (msg) => {
          runnerStatus.textContent = msg;
        },
      });

      runnerStatus.textContent = "Running static program analysis...";

      const { createCodeAnalyzer } = await import("../analyzer/index.ts");
      const code = createCodeAnalyzer(session.projectFiles);
      const report = await executeCompiledSuite({
        compiled,
        projectUrl: parsedUrl.originalUrl,
        code,
        session,
        signal: abortController.signal,
        beforeSimTests: async () => {
          runnerStatus.textContent = "Switching to simulator view...";
          simSubstatus.textContent = "Switching to simulator...";
          await session!.ensureSimViewAndReady({
            onStatus: (msg) => {
              runnerStatus.textContent = msg;
            },
          });
          simSubstatus.textContent = "Simulator running";
          runnerStatus.textContent = "Running simulator tests...";
        },
        callbacks: {
          onStepStart: (step, all) => {
            renderSummary(all, compiled.config.title);
            patchStepCard(step);
          },
          onStepLog: (_step, _msg) => {},
          onStepFinish: (step, all) => {
            renderSummary(all, compiled.config.title);
            patchStepCard(step);
          },
        },
      });

      lastReport = report;
      exportJsonBtn.disabled = false;
      exportTxtBtn.disabled = false;
      syncStepCards(report.results, compiled.config.title);
      setRunState(report.summary.failed === 0 && report.summary.total > 0 ? "passed" : "failed");
      runnerStatus.textContent = `Done: ${report.summary.passed}/${report.summary.total} passed (${report.totalDurationMs}ms)`;

      const availability = await getGeminiNanoAvailability();
      if (lastReport === report) {
        if (availability === "available") {
          setAiButtonState("advice");
        } else if (availability === "downloadable") {
          setAiButtonState("download");
        } else if (availability === "downloading") {
          setAiButtonState("downloading");
          aiPollTimer = window.setInterval(async () => {
            const nextStatus = await getGeminiNanoAvailability();
            if (lastReport !== report) {
              stopAiPoll();
              return;
            }
            if (nextStatus === "available") {
              stopAiPoll();
              setAiButtonState("advice");
            } else if (nextStatus === "unavailable") {
              stopAiPoll();
              setAiButtonState("hidden");
            }
          }, 1500);
        } else {
          setAiButtonState("hidden");
        }
      }
    } catch (err) {
      if (err instanceof TestAbortedError || abortController.signal.aborted) {
        setRunState("idle");
        runnerStatus.textContent = "Aborted";
      } else {
        setRunState("failed");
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
      const hadStopFocus = document.activeElement === stopBtn;
      activeAbort = null;
      stopBtn.hidden = true;
      startBtn.hidden = false;
      updateControlStates();
      if (hadStopFocus && !startBtn.disabled) {
        startBtn.focus();
      }
    }
  });

  void applyShareParamsFromLocation(false);
  window.addEventListener("hashchange", () => {
    void applyShareParamsFromLocation(true);
  });
  void loadBuiltInSuites();
}
