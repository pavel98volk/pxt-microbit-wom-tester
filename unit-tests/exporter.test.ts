import { describe, expect, it } from "vitest";
import type { SuiteRunReport } from "../src/runtime/runner.ts";
import { formatReportAsJson, formatReportAsText, formatReportForAi } from "../src/ui/exporter.ts";

describe("exporter", () => {
  const sampleReport: SuiteRunReport = {
    suiteTitle: "Склоочисники",
    projectUrl: "https://pavel98volk.github.io/pxt-microbit-wom-sim/#project:VERYLONGHASH",
    startedAt: "2026-11-29T00:00:00.000Z",
    finishedAt: "2026-11-29T00:00:05.000Z",
    totalDurationMs: 5000,
    summary: { total: 1, passed: 1, failed: 0, skipped: 0 },
    results: [
      {
        id: "test-0",
        kind: "test",
        name: "Wipers sweep",
        tags: ["Task 1"],
        status: "passed",
        durationMs: 2500,
        logs: [],
      },
    ],
  };

  it("omits projectUrl / Project from JSON and text exports", () => {
    const jsonStr = formatReportAsJson(sampleReport);
    const parsed = JSON.parse(jsonStr);
    expect(parsed.projectUrl).toBeUndefined();
    expect(jsonStr).not.toContain("VERYLONGHASH");

    const textStr = formatReportAsText(sampleReport);
    expect(textStr).not.toContain("Project:");
    expect(textStr).not.toContain("VERYLONGHASH");
    expect(textStr).toContain("Suite: Склоочисники");
    expect(textStr).toContain("[Task 1]");
  });

  it("formats compact AI report with names-only passed tests, failure details, and no stacks", () => {
    const reportWithLogs: SuiteRunReport = {
      ...sampleReport,
      summary: { total: 3, passed: 1, failed: 2, skipped: 0 },
      results: [
        {
          id: "test-0",
          kind: "test",
          name: "Passed step",
          tags: ["Task 1"],
          status: "passed",
          durationMs: 2500,
          logs: ["passed step detail log that should be omitted"],
        },
        {
          id: "test-1",
          kind: "test",
          name: "Failed step",
          tags: ["Task 2"],
          status: "failed",
          durationMs: 1200,
          customFailMsg: "Wipers did not stop",
          errorMessage: "Expected 90, got 12",
          stack: "Error: Expected 90\n    at Object.check (/app/runner.ts:10:2)",
          logs: ["log 1", "log 2", "log 3"],
        },
        {
          id: "test-2",
          kind: "test",
          name: "Fallback log step",
          tags: ["Task 3"],
          status: "failed",
          durationMs: 900,
          logs: ["early log", "mid log", "last log"],
        },
      ],
    };

    const aiStr = formatReportForAi(reportWithLogs);
    expect(aiStr).toContain("Suite: Склоочисники (1/3 passed, 2 failed)");
    expect(aiStr).toContain("Passed tests:\n- [Task 1] Passed step");
    expect(aiStr).not.toContain("passed step detail log");
    expect(aiStr).toContain("Failed tests:\n[FAIL] Failed step");
    expect(aiStr).toContain("  Type: Sim, Task 2");
    expect(aiStr).toContain("  Reason: Wipers did not stop");
    expect(aiStr).toContain("  Error: Expected 90, got 12");
    expect(aiStr).not.toContain("log 1");
    expect(aiStr).toContain("[FAIL] Fallback log step");
    expect(aiStr).not.toContain("early log");
    expect(aiStr).toContain("  - mid log");
    expect(aiStr).toContain("  - last log");
    expect(aiStr).not.toContain("2026-11-29T00:00:00.000Z");
    expect(aiStr).not.toContain("at Object.check");
    expect(aiStr).not.toContain("Project:");
  });
});
