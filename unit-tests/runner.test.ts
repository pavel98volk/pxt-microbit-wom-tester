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

  it("compiles built-in piggy_bank.womts with title Скарбничка and expected tags", () => {
    const suitePath = path.resolve(process.cwd(), "tests/piggy_bank.womts");
    const content = fs.readFileSync(suitePath, "utf-8");
    const compiled = compileWomtsSuite(content);

    expect(compiled.config.title).toBe("Скарбничка");
    expect(compiled.description).toBeUndefined();
    expect(compiled.config.resetBeforeEach).toBe(true);
    expect(compiled.analyses).toHaveLength(3);
    expect(compiled.analyses.map((a) => a.tags)).toEqual([["Task 2"], ["Task 2"], ["Task 2"]]);
    expect(compiled.tests).toHaveLength(6);
    expect(compiled.tests.map((t) => t.options.tags)).toEqual([
      ["Task 2"],
      ["Task 2"],
      ["Task 2"],
      ["Task 3"],
      ["Task 4"],
      ["Task 4"],
    ]);
  });

  it("passes all 3 piggy_bank.womts static analyses on the perfect project from example_link.txt", async () => {
    const suitePath = path.resolve(process.cwd(), "tests/piggy_bank.womts");
    const content = fs.readFileSync(suitePath, "utf-8");
    const compiled = compileWomtsSuite(content);
    compiled.tests = [];

    const mainTs = `
      ModuleWorld_PWM.simInitServo(ModuleWorld_PWM.mwServoNum.P2, ModuleWorld_PWM.enServoType.Servo360, 90)
      let рахунок = 0
      let монетка_навпроти = -1
      TM1650.on()
      TM1650.showNumber(0)
      basic.forever(function () {
          if (ModuleWorld_Digital.IR(ModuleWorld_Digital.mwDigitalNum.P0P1, ModuleWorld_Digital.enObstacle.Obstacle)) {
              if (монетка_навпроти < 0) {
                  монетка_навпроти = input.runningTime()
              }
          } else {
              if (монетка_навпроти > 0 && input.runningTime() - монетка_навпроти < 500) {
                  рахунок += 1
                  TM1650.showNumber(рахунок)
              }
              монетка_навпроти = -1
          }
      })
      basic.forever(function () {
          if (рахунок >= 5) {
              рахунок += -5
              TM1650.showNumber(рахунок)
              ModuleWorld_PWM.Servo(ModuleWorld_PWM.mwServoNum.P2, 180)
              basic.pause(2000)
              ModuleWorld_PWM.Servo(ModuleWorld_PWM.mwServoNum.P2, 90)
          }
      })
    `;

    const blocksXml = `<xml xmlns="https://developers.google.com/blockly/xml"><variables><variable id="1">рахунок</variable><variable id="2">монетка_навпроти</variable></variables><block type="pxt-on-start"><statement name="HANDLER"><block type="variables_set"><field name="VAR" id="1">рахунок</field><value name="VALUE"><shadow type="math_number"><field name="NUM">0</field></shadow></value><next><block type="variables_set"><field name="VAR" id="2">монетка_навпроти</field><value name="VALUE"><shadow type="math_number"><field name="NUM">-1</field></shadow></value></block></next></block></statement></block><block type="device_forever"><statement name="HANDLER"><block type="variables_change"><field name="VAR" id="1">рахунок</field><value name="VALUE"><shadow type="math_number"><field name="NUM">1</field></shadow></value></block></statement></block></xml>`;

    const code = createCodeAnalyzer({ mainTs, blocksXml, pxtJson: {} });
    const report = await executeCompiledSuite({
      compiled,
      projectUrl: "https://pavel98volk.github.io/pxt-microbit-wom-sim/#project:test",
      code,
      session: null,
    });

    expect(report.summary).toEqual({ total: 3, passed: 3, failed: 0, skipped: 0 });
  });

  it("pin-conflict analysis in piggy_bank.womts catches module/pin/LED conflicts and respects led.enable(false)", async () => {
    const suitePath = path.resolve(process.cwd(), "tests/piggy_bank.womts");
    const content = fs.readFileSync(suitePath, "utf-8");

    const runPinCheck = async (mainTs: string) => {
      const compiled = compileWomtsSuite(content);
      compiled.analyses = [compiled.analyses[2]];
      compiled.tests = [];
      const code = createCodeAnalyzer({ mainTs, blocksXml: "", pxtJson: {} });
      return executeCompiledSuite({
        compiled,
        projectUrl: "https://pavel98volk.github.io/pxt-microbit-wom-sim/#project:test",
        code,
        session: null,
      });
    };

    // 1. Different module types on identical pins: IR(P0P1) + Button(P0P1)
    const diffSamePins = await runPinCheck(`
      TM1650.on()
      ModuleWorld_Digital.IR(ModuleWorld_Digital.mwDigitalNum.P0P1, ModuleWorld_Digital.enObstacle.Obstacle)
      ModuleWorld_Digital.Button(ModuleWorld_Digital.mwDigitalNum.P0P1, ModuleWorld_Digital.enButton.Press)
    `);
    expect(diffSamePins.results[0].status).toBe("failed");

    // 2. Different module types on overlapping pins: IR(P0P1) + Servo(P1)
    const diffOverlapPins = await runPinCheck(`
      TM1650.on()
      ModuleWorld_Digital.IR(ModuleWorld_Digital.mwDigitalNum.P0P1, ModuleWorld_Digital.enObstacle.Obstacle)
      ModuleWorld_PWM.Servo(ModuleWorld_PWM.mwServoNum.P1, 90)
    `);
    expect(diffOverlapPins.results[0].status).toBe("failed");

    // 3. Same module type on non-identical overlapping pins: IR(P0P1) + IR(P1P10)
    const sameOverlapPins = await runPinCheck(`
      TM1650.on()
      ModuleWorld_Digital.IR(ModuleWorld_Digital.mwDigitalNum.P0P1, ModuleWorld_Digital.enObstacle.Obstacle)
      ModuleWorld_Digital.IR(ModuleWorld_Digital.mwDigitalNum.P1P10, ModuleWorld_Digital.enObstacle.Obstacle)
    `);
    expect(sameOverlapPins.results[0].status).toBe("failed");

    // 4. LED shared pin without led.enable(false): Servo(P4)
    const ledConflictServo = await runPinCheck(`
      TM1650.on()
      ModuleWorld_PWM.Servo(ModuleWorld_PWM.mwServoNum.P4, 90)
    `);
    expect(ledConflictServo.results[0].status).toBe("failed");

    // 5. LED shared pin without led.enable(false): IR(P2P3)
    const ledConflictIr = await runPinCheck(`
      TM1650.on()
      ModuleWorld_Digital.IR(ModuleWorld_Digital.mwDigitalNum.P2P3, ModuleWorld_Digital.enObstacle.Obstacle)
    `);
    expect(ledConflictIr.results[0].status).toBe("failed");

    // 6. Passes when led.enable(false) is called with Servo(P4) and non-conflicting IR(P2P3) (Wait: P2,P3 + P4 don't overlap)
    const ledDisabledValid = await runPinCheck(`
      led.enable(false)
      TM1650.on()
      ModuleWorld_Digital.IR(ModuleWorld_Digital.mwDigitalNum.P2P3, ModuleWorld_Digital.enObstacle.Obstacle)
      ModuleWorld_PWM.Servo(ModuleWorld_PWM.mwServoNum.P4, 90)
    `);
    expect(ledDisabledValid.results[0].status).toBe("passed");
  });
});
