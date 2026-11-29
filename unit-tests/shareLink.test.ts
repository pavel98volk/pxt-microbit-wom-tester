import { describe, expect, it } from "vitest";
import { buildShareUrl, parseShareParams } from "../src/utils/shareLink.ts";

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
});
