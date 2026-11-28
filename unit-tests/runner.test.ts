import { describe, expect, it } from "vitest";
import { createCodeAnalyzer } from "../src/analyzer/index.ts";
import { compileWomtsSuite, executeCompiledSuite } from "../src/runtime/runner.ts";

describe(".womts suite compiler & runner", () => {
  it("parses suite config, analysis, and tests, and isolates failures with custom failMsg", async () => {
    const script = `
      suite({ title: "Unit Runner Check", defaultTimeoutMs: 2000 });
      analysis("Static check passes", ({ code, expect }) => {
        expect(code.hasCall("basic.showIcon")).toBe(true);
      });
      analysis("Static check fails with custom msg", ({ expect }) => {
        expect(false).toBe(true, "Must be true in static check");
      });
    `;

    const compiled = compileWomtsSuite(script);
    expect(compiled.config.title).toBe("Unit Runner Check");
    expect(compiled.analyses).toHaveLength(2);

    const code = createCodeAnalyzer({
      mainTs: "basic.showIcon(IconNames.Heart)",
      blocksXml: "",
      pxtJson: {},
    });

    const report = await executeCompiledSuite({
      compiled,
      projectUrl: "https://pavel98volk.github.io/pxt-microbit-wom-sim/#project:test",
      code,
      session: null,
    });

    expect(report.summary).toEqual({ total: 2, passed: 1, failed: 1, skipped: 0 });
    expect(report.results[0].status).toBe("passed");
    expect(report.results[1].status).toBe("failed");
    expect(report.results[1].customFailMsg).toBe("Must be true in static check");
  });
});
