import type { SuiteRunReport } from "../runtime/runner.ts";

export function formatReportAsJson(report: SuiteRunReport): string {
  return JSON.stringify(report, null, 2);
}

export function formatReportAsText(report: SuiteRunReport): string {
  const lines: string[] = [];
  lines.push(`Suite: ${report.suiteTitle}`);
  lines.push(`Project: ${report.projectUrl}`);
  lines.push(`Started: ${report.startedAt}`);
  lines.push(`Finished: ${report.finishedAt}`);
  lines.push(
    `Summary: ${report.summary.passed} passed, ${report.summary.failed} failed, ${report.summary.skipped} skipped (${report.summary.total} total) in ${report.totalDurationMs}ms`,
  );
  lines.push("");

  for (const r of report.results) {
    const tag = r.status.toUpperCase().padEnd(6, " ");
    const kindTag = r.kind === "analysis" ? "Static" : "Sim";
    const taskTags = (r.tags ?? []).map((t) => `[${t}]`).join(" ");
    const tagsPart = taskTags ? `${taskTags} ` : "";
    lines.push(`[${tag}] [${kindTag}] ${tagsPart}${r.name} (${r.durationMs}ms)`);
    for (const log of r.logs) {
      lines.push(`    - ${log}`);
    }
    if (r.customFailMsg) {
      lines.push(`    ! Reason: ${r.customFailMsg}`);
    }
    if (r.errorMessage) {
      lines.push(`    ! Error: ${r.errorMessage}`);
    }
    if (r.stack) {
      const stackLines = r.stack.split("\n").slice(0, 6);
      for (const sl of stackLines) {
        lines.push(`      ${sl}`);
      }
    }
  }

  return lines.join("\n");
}

export function triggerDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
