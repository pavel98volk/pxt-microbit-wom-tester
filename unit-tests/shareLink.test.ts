import { describe, expect, it } from "vitest";
import {
  buildShareUrl,
  decodeCustomSuitePayload,
  encodeCustomSuitePayload,
  parseShareParams,
} from "../src/utils/shareLink.ts";

describe("shareLink", () => {
  const BASE = "https://pavel98volk.github.io/pxt-microbit-wom-tester/";
  const SAMPLE_PROJECT =
    "https://pavel98volk.github.io/pxt-microbit-wom-sim/#project:XQAAgAA+abc/123==";

  it("round-trips project only, suite only, and both with #project: base64 chars", () => {
    const suiteOnly = buildShareUrl({
      baseHref: `${BASE}?foo=bar#old`,
      suiteFile: "windshield_wipers.womts",
    });
    expect(suiteOnly).toBe(`${BASE}#suite=windshield_wipers.womts`);
    expect(parseShareParams(new URL(suiteOnly))).toEqual({
      suiteFile: "windshield_wipers.womts",
    });

    const projectOnly = buildShareUrl({
      baseHref: BASE,
      projectUrl: SAMPLE_PROJECT,
    });
    expect(parseShareParams(new URL(projectOnly))).toEqual({
      projectUrl: SAMPLE_PROJECT,
    });

    const both = buildShareUrl({
      baseHref: BASE,
      projectUrl: SAMPLE_PROJECT,
      suiteFile: "windshield_wipers.womts",
    });
    expect(parseShareParams(new URL(both))).toEqual({
      projectUrl: SAMPLE_PROJECT,
      suiteFile: "windshield_wipers.womts",
    });
  });

  it("returns clean base URL when neither option is given", () => {
    expect(buildShareUrl({ baseHref: `${BASE}?x=1#y=2` })).toBe(BASE);
  });

  it("supports query-string fallback and prefers hash over search", () => {
    expect(
      parseShareParams({
        search: "?suite=example_project.womts&project=https%3A%2F%2Fpavel98volk.github.io%2Fpxt-microbit-wom-sim%2F%23pub%3AS1",
        hash: "#suite=windshield_wipers.womts",
      }),
    ).toEqual({
      projectUrl: "https://pavel98volk.github.io/pxt-microbit-wom-sim/#pub:S1",
      suiteFile: "windshield_wipers.womts",
    });

    expect(parseShareParams({ search: "", hash: "#some-anchor" })).toEqual({});
  });

  it("compresses and round-trips custom .womts suites via suiteCode (including UTF-8)", async () => {
    const custom = {
      fileName: "my_custom.womts",
      content: `
        const DESCRIPTION = \`# Завдання 1 — Тест\nПеревірте світлодіод\`;
        suite({ title: "Світлодіод та кнопка" });
        test("Press A", async ({ sim, expect, wait }) => {
          await sim.microbit.button("A").click();
          await wait(200);
          expect(sim.led.isLit(2, 2)).toBe(true, "Center LED must be lit");
        });
      `.repeat(3),
    };

    const payload = await encodeCustomSuitePayload(custom);
    expect(payload.startsWith("z:")).toBe(true);
    expect(payload.length).toBeLessThan(custom.content.length);

    const decoded = await decodeCustomSuitePayload(payload);
    expect(decoded).toEqual(custom);

    const url = buildShareUrl({
      baseHref: BASE,
      projectUrl: SAMPLE_PROJECT,
      customSuitePayload: payload,
    });
    expect(url).toContain("suiteCode=z%3A");
    expect(url).not.toContain("suite=");

    const parsed = parseShareParams(new URL(url));
    expect(parsed).toEqual({
      projectUrl: SAMPLE_PROJECT,
      customSuitePayload: payload,
    });

    expect(await decodeCustomSuitePayload("z:not-valid-base64!!!")).toBeNull();
    expect(await decodeCustomSuitePayload("invalid-prefix")).toBeNull();
  });
});
