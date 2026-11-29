import type { CodeAnalyzer } from "../analyzer/types.ts";
import type { SimBridgeSession } from "../bridge/editorBridge.ts";
import { createSimDriver, type SimDriver } from "../sim/driver.ts";
import { AssertionError, assert, expect, type ExpectMatchers } from "./expect.ts";
import { createWait, sleep, TestAbortedError, type WaitHelper } from "./wait.ts";

export interface SuiteConfig {
  title: string;
  defaultTimeoutMs: number;
  startupWaitMs: number;
  resetBeforeEach: boolean;
}

export interface AnalysisOptions {
  tags?: string[];
}

export interface TestOptions {
  reset?: boolean;
  timeoutMs?: number;
  tags?: string[];
}

export interface AnalysisContext {
  code: CodeAnalyzer;
  expect: (actual: unknown) => ExpectMatchers;
  assert: typeof assert;
  log: (msg: string) => void;
}

export interface TestContext {
  sim: SimDriver;
  code: CodeAnalyzer;
  expect: (actual: unknown) => ExpectMatchers;
  assert: typeof assert;
  wait: WaitHelper;
  log: (msg: string) => void;
}

export type AnalysisFn = (ctx: AnalysisContext) => void | Promise<void>;
export type TestFn = (ctx: TestContext) => void | Promise<void>;

export interface CompiledTestSuite {
  config: SuiteConfig;
  description?: string;
  analyses: Array<{ name: string; tags: string[]; fn: AnalysisFn }>;
  tests: Array<{ name: string; options: TestOptions; fn: TestFn }>;
  setActiveHooks(logFn: (msg: string) => void, waitHelper: WaitHelper): void;
}

export type TestStatus = "pending" | "running" | "passed" | "failed" | "skipped";

export interface StepResult {
  id: string;
  kind: "analysis" | "test";
  name: string;
  tags: string[];
  status: TestStatus;
  durationMs: number;
  logs: string[];
  errorMessage?: string;
  customFailMsg?: string;
  stack?: string;
}

export interface SuiteRunReport {
  suiteTitle: string;
  projectUrl: string;
  startedAt: string;
  finishedAt: string;
  totalDurationMs: number;
  summary: {
    total: number;
    passed: number;
    failed: number;
    skipped: number;
  };
  results: StepResult[];
}

export interface RunSuiteCallbacks {
  onStepStart?: (step: StepResult, allSteps: StepResult[]) => void;
  onStepLog?: (step: StepResult, message: string) => void;
  onStepFinish?: (step: StepResult, allSteps: StepResult[]) => void;
}

/**
 * Parses a plain JavaScript `.womts` suite file and collects its `suite()`, `analysis()`,
 * and `test()` declarations.
 */
export function compileWomtsSuite(
  source: string,
  fallbackTitle: string = "Untitled Test Suite",
): CompiledTestSuite {
  const config: SuiteConfig = {
    title: fallbackTitle,
    defaultTimeoutMs: 10_000,
    startupWaitMs: 400,
    resetBeforeEach: false,
  };

  const analyses: Array<{ name: string; tags: string[]; fn: AnalysisFn }> = [];
  const tests: Array<{ name: string; options: TestOptions; fn: TestFn }> = [];

  // Active step log callback dynamically bound while executing a step
  let activeLog: (msg: string) => void = () => {};
  let activeWait: WaitHelper = createWait((m) => activeLog(m));

  const normalizeTags = (raw: unknown): string[] =>
    Array.isArray(raw) ? raw.map((t) => String(t).trim()).filter(Boolean) : [];

  const suite = (opts: Partial<SuiteConfig> = {}) => {
    if (opts.title !== undefined) config.title = String(opts.title);
    if (opts.defaultTimeoutMs !== undefined) config.defaultTimeoutMs = Number(opts.defaultTimeoutMs);
    if (opts.startupWaitMs !== undefined) config.startupWaitMs = Number(opts.startupWaitMs);
    if (opts.resetBeforeEach !== undefined) config.resetBeforeEach = Boolean(opts.resetBeforeEach);
  };

  const analysis = (
    name: string,
    optionsOrFn: AnalysisOptions | AnalysisFn,
    maybeFn?: AnalysisFn,
  ) => {
    let options: AnalysisOptions = {};
    let fn: AnalysisFn | undefined;
    if (typeof optionsOrFn === "function") {
      fn = optionsOrFn;
    } else {
      options = optionsOrFn ?? {};
      fn = maybeFn;
    }
    if (typeof fn !== "function") {
      throw new Error(`analysis("${name}", ...) requires a function`);
    }
    analyses.push({ name: String(name), tags: normalizeTags(options.tags), fn });
  };

  const test = (
    name: string,
    optionsOrFn: TestOptions | TestFn,
    maybeFn?: TestFn,
  ) => {
    let options: TestOptions = {};
    let fn: TestFn | undefined;
    if (typeof optionsOrFn === "function") {
      fn = optionsOrFn;
    } else {
      options = optionsOrFn ?? {};
      fn = maybeFn;
    }
    if (typeof fn !== "function") {
      throw new Error(`test("${name}", ...) requires a test function`);
    }
    tests.push({
      name: String(name),
      options: { ...options, tags: normalizeTags(options.tags) },
      fn,
    });
  };

  const log = (msg: string) => {
    activeLog(String(msg));
  };

  // Wrapper wait function that delegates to whichever step is currently running
  const waitProxy = ((ms: number) => activeWait(ms)) as WaitHelper;
  waitProxy.until = (predicate, opts) => activeWait.until(predicate, opts);

  const factory = new Function(
    "suite",
    "analysis",
    "test",
    "wait",
    "expect",
    "assert",
    "log",
    `"use strict";\n${source}\nreturn typeof DESCRIPTION === "string" ? DESCRIPTION : undefined;`,
  );

  const rawDescription = factory(suite, analysis, test, waitProxy, expect, assert, log);
  const description =
    typeof rawDescription === "string" && rawDescription.trim().length > 0
      ? rawDescription
      : undefined;

  return {
    config,
    description,
    analyses,
    tests,
    setActiveHooks(logFn: (msg: string) => void, waitHelper: WaitHelper) {
      activeLog = logFn;
      activeWait = waitHelper;
    },
  };
}

function runWithTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string,
): Promise<T> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return promise;
  }
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Test "${label}" timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export async function executeCompiledSuite(params: {
  compiled: CompiledTestSuite;
  projectUrl: string;
  code: CodeAnalyzer;
  session: SimBridgeSession | null;
  signal?: AbortSignal;
  beforeSimTests?: () => Promise<void>;
  callbacks?: RunSuiteCallbacks;
}): Promise<SuiteRunReport> {
  const { compiled, projectUrl, code, session, signal, beforeSimTests, callbacks } = params;
  const startedAt = new Date();
  const runStartMs = performance.now();

  const steps: StepResult[] = [
    ...compiled.analyses.map((a, idx) => ({
      id: `analysis-${idx}`,
      kind: "analysis" as const,
      name: a.name,
      tags: a.tags,
      status: "pending" as TestStatus,
      durationMs: 0,
      logs: [],
    })),
    ...compiled.tests.map((t, idx) => ({
      id: `test-${idx}`,
      kind: "test" as const,
      name: t.name,
      tags: t.options.tags ?? [],
      status: "pending" as TestStatus,
      durationMs: 0,
      logs: [],
    })),
  ];

  let stepIdx = 0;

  // Phase 3: Static Program Analysis checks
  for (const a of compiled.analyses) {
    const step = steps[stepIdx++];
    if (signal?.aborted) {
      step.status = "skipped";
      callbacks?.onStepFinish?.(step, steps);
      continue;
    }

    step.status = "running";
    callbacks?.onStepStart?.(step, steps);
    const t0 = performance.now();

    const logFn = (msg: string) => {
      const text = String(msg);
      step.logs.push(text);
      callbacks?.onStepLog?.(step, text);
    };
    compiled.setActiveHooks(logFn, createWait(logFn, signal));

    try {
      await a.fn({
        code,
        expect,
        assert,
        log: logFn,
      });
      step.status = "passed";
    } catch (err) {
      step.status = "failed";
      if (err instanceof AssertionError) {
        step.errorMessage = err.message;
        step.customFailMsg = err.customMessage;
        step.stack = err.stack;
      } else if (err instanceof Error) {
        step.errorMessage = err.message;
        step.stack = err.stack;
      } else {
        step.errorMessage = String(err);
      }
    } finally {
      step.durationMs = Math.round(performance.now() - t0);
      callbacks?.onStepFinish?.(step, steps);
    }
  }

  // Switch to visible simulator view if needed and wait for initial settle before dynamic tests
  if (compiled.tests.length > 0 && !signal?.aborted) {
    if (beforeSimTests) {
      await beforeSimTests();
    }
    if (compiled.config.startupWaitMs > 0 && session) {
      await sleep(compiled.config.startupWaitMs, signal);
    }
  }

  // Phase 4: Dynamic Simulator tests
  for (let i = 0; i < compiled.tests.length; i++) {
    const t = compiled.tests[i];
    const step = steps[stepIdx++];

    if (signal?.aborted) {
      step.status = "skipped";
      callbacks?.onStepFinish?.(step, steps);
      continue;
    }

    step.status = "running";
    callbacks?.onStepStart?.(step, steps);
    const t0 = performance.now();

    const stepAbort = new AbortController();
    const onParentAbort = () => stepAbort.abort();
    signal?.addEventListener("abort", onParentAbort, { once: true });

    const logFn = (msg: string) => {
      const text = String(msg);
      step.logs.push(text);
      callbacks?.onStepLog?.(step, text);
    };

    const wait = createWait(logFn, stepAbort.signal);
    compiled.setActiveHooks(logFn, wait);

    try {
      if (!session) {
        throw new Error("Simulator session is not initialized.");
      }

      const sim = createSimDriver(
        session,
        wait,
        compiled.config.startupWaitMs,
        logFn,
      );

      const shouldReset =
        t.options.reset !== undefined
          ? t.options.reset
          : i > 0 && compiled.config.resetBeforeEach;

      if (shouldReset) {
        await sim.reset(compiled.config.startupWaitMs);
      }

      const timeoutMs = t.options.timeoutMs ?? compiled.config.defaultTimeoutMs;
      await runWithTimeout(
        Promise.resolve(
          t.fn({
            sim,
            code,
            expect,
            assert,
            wait,
            log: logFn,
          }),
        ),
        timeoutMs,
        t.name,
      );

      step.status = "passed";
    } catch (err) {
      stepAbort.abort();
      if (err instanceof TestAbortedError && signal?.aborted) {
        step.status = "skipped";
      } else {
        step.status = "failed";
        if (err instanceof AssertionError) {
          step.errorMessage = err.message;
          step.customFailMsg = err.customMessage;
          step.stack = err.stack;
        } else if (err instanceof Error) {
          step.errorMessage = err.message;
          step.stack = err.stack;
        } else {
          step.errorMessage = String(err);
        }
      }
    } finally {
      signal?.removeEventListener("abort", onParentAbort);
      step.durationMs = Math.round(performance.now() - t0);
      callbacks?.onStepFinish?.(step, steps);
    }
  }

  const finishedAt = new Date();
  const passed = steps.filter((s) => s.status === "passed").length;
  const failed = steps.filter((s) => s.status === "failed").length;
  const skipped = steps.filter((s) => s.status === "skipped").length;

  return {
    suiteTitle: compiled.config.title,
    projectUrl,
    startedAt: startedAt.toISOString(),
    finishedAt: finishedAt.toISOString(),
    totalDurationMs: Math.round(performance.now() - runStartMs),
    summary: {
      total: steps.length,
      passed,
      failed,
      skipped,
    },
    results: steps,
  };
}
