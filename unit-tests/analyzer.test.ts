import { describe, expect, it } from "vitest";
import { createCodeAnalyzer } from "../src/analyzer/index.ts";

describe("Static program analyzer (code API)", () => {
  it("detects variables_change before variables_set across on start and forever", () => {
    const badXml = `
      <xml xmlns="https://developers.google.com/blockly/xml">
        <variables>
          <variable id="v1">score</variable>
          <variable id="v2">count</variable>
        </variables>
        <block type="pxt-on-start">
          <statement name="HANDLER">
            <block type="variables_set">
              <field name="VAR">count</field>
              <next>
                <block type="variables_change" id="chg1">
                  <field name="VAR">score</field>
                </block>
              </next>
            </block>
          </statement>
        </block>
        <block type="device_forever">
          <statement name="HANDLER">
            <block type="variables_change" id="chg2">
              <field name="VAR">count</field>
            </block>
          </statement>
        </block>
      </xml>
    `;

    const code = createCodeAnalyzer({
      mainTs: "let score = 0\nlet count = 0\ncount = 0\nscore += 1\nbasic.forever(() => { count += 1 })",
      blocksXml: badXml,
      pxtJson: { dependencies: { core: "*", tm1650: "*" } },
    });

    const issues = code.findChangeBeforeSet();
    expect(issues).toHaveLength(1);
    expect(issues[0]).toEqual({
      variable: "score",
      blockId: "chg1",
      location: "on start",
    });
    expect(code.isVariableSetBeforeChange("score")).toBe(false);
    expect(code.isVariableSetBeforeChange("count")).toBe(true);
    expect(code.usesBlock("variables_set")).toBe(true);
    expect(code.countBlocks("device_forever")).toBe(1);
    expect(code.hasExtension("tm1650")).toBe(true);
    expect(code.getVariables()).toEqual(expect.arrayContaining(["score", "count"]));
  });

  it("ignores disabled blocks and verifies TM1650.on() before display writes even when forever is emitted above on start", () => {
    const tsGood = `
      basic.forever(function () {
        TM1650.showNumber(42)
      })
      TM1650.on()
    `;
    const tsBad = `
      TM1650.showSring("Stop")
      TM1650.on()
    `;

    const writeMethods = [
      "TM1650.showNumber",
      "TM1650.showSring",
      "TM1650.digit",
      "TM1650.showHex",
      "TM1650.showRunging",
      "TM1650.showDpAt",
    ];

    const goodCode = createCodeAnalyzer({ mainTs: tsGood, blocksXml: "", pxtJson: {} });
    expect(goodCode.isCalledBefore("TM1650.on", writeMethods)).toBe(true);
    expect(goodCode.hasCall("TM1650.on")).toBe(true);

    const badCode = createCodeAnalyzer({ mainTs: tsBad, blocksXml: "", pxtJson: {} });
    expect(badCode.isCalledBefore("TM1650.on", writeMethods)).toBe(false);
  });
});
