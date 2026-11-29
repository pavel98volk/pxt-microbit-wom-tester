import fs from "node:fs";
import path from "node:path";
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

  it("runs all analysis steps before beforeSimTests() and before simulator tests", async () => {
    const order: string[] = [];
    const script = `
      suite({ title: "Order Check", startupWaitMs: 0 });
      analysis("A1", () => { orderMark("analysis:A1"); });
      test("T1", () => { orderMark("test:T1"); });
    `;
    const compiled = compileWomtsSuite(script);
    compiled.analyses[0].fn = () => { order.push("analysis:A1"); };
    compiled.tests[0].fn = () => { order.push("test:T1"); };

    const code = createCodeAnalyzer({ mainTs: "", blocksXml: "", pxtJson: {} });
    const fakeSession = {
      getSimWin: () => ({}) as Window,
      getBoard: () => ({}),
      getModuleManager: () => ({}),
      onReset: () => {},
    } as any;

    await executeCompiledSuite({
      compiled,
      projectUrl: "https://pavel98volk.github.io/pxt-microbit-wom-sim/#project:test",
      code,
      session: fakeSession,
      beforeSimTests: async () => {
        order.push("beforeSimTests");
      },
    });

    expect(order).toEqual(["analysis:A1", "beforeSimTests", "test:T1"]);
  });

  it("compiles built-in windshield_wipers.womts with title Склоочисники and Task tags", () => {
    const suitePath = path.resolve(process.cwd(), "tests/windshield_wipers.womts");
    const content = fs.readFileSync(suitePath, "utf-8");
    const compiled = compileWomtsSuite(content);
    expect(compiled.config.title).toBe("Склоочисники");
    expect(compiled.description).toBeUndefined();
    expect(compiled.analyses).toHaveLength(2);
    expect(compiled.analyses[0].tags).toEqual(["Code Quality"]);
    expect(compiled.analyses[1].tags).toEqual(["Task 4"]);
    expect(compiled.tests).toHaveLength(11);
    expect(compiled.tests[0].options.tags).toEqual(["Task 1"]);
    expect(compiled.tests[1].options.tags).toEqual(["Task 2"]);
    expect(compiled.tests[3].options.tags).toEqual(["Task 3"]);
    expect(compiled.tests[7].options.tags).toEqual(["Task 4"]);
  });

  it("extracts optional DESCRIPTION string variable into compiled.description", () => {
    const withDesc = `
      const DESCRIPTION = \`# Demo Task\\nCheck **LED**\`;
      suite({ title: "Described Suite" });
      test("T1", async () => {});
    `;
    const compiled = compileWomtsSuite(withDesc);
    expect(compiled.config.title).toBe("Described Suite");
    expect(compiled.description).toBe("# Demo Task\nCheck **LED**");

    const blankDesc = `
      const DESCRIPTION = "   ";
      suite({ title: "Blank Desc" });
    `;
    expect(compileWomtsSuite(blankDesc).description).toBeUndefined();
  });
});
