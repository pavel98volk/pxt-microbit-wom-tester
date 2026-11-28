import { describe, expect, it } from "vitest";
import { parseProjectUrl } from "../src/utils/url.ts";

describe("parseProjectUrl", () => {
  it("accepts production #project: share URL and rewrites to same-origin proxy path", () => {
    const parsed = parseProjectUrl(
      "https://pavel98volk.github.io/pxt-microbit-wom-sim/#project:XQAAgAA",
      "http://localhost:5173",
      12345,
    );
    expect(parsed.kind).toBe("project");
    expect(parsed.projectHashPayload).toBe("XQAAgAA");
    expect(parsed.iframePath).toBe("/pxt-microbit-wom-sim/?_run=12345#project:XQAAgAA");
  });

  it("accepts #pub:, #import:, and ?import= links", () => {
    expect(
      parseProjectUrl("https://pavel98volk.github.io/pxt-microbit-wom-sim/#pub:S12345", "https://pavel98volk.github.io", 1).kind,
    ).toBe("pub");
    expect(
      parseProjectUrl("https://pavel98volk.github.io/pxt-microbit-wom-sim/#import:abc123", "https://pavel98volk.github.io", 1).kind,
    ).toBe("import_hash");
    const q = parseProjectUrl(
      "http://localhost:5173/pxt-microbit-wom-sim/?import=https%3A%2F%2Fexample.com",
      "http://localhost:5173",
      99,
    );
    expect(q.kind).toBe("import_query");
    expect(q.iframePath).toContain("_run=99");
  });

  it("rejects non-WoM origins or missing project hash/query", () => {
    expect(() => parseProjectUrl("https://evil.example.com/pxt-microbit-wom-sim/#project:abc")).toThrow();
    expect(() => parseProjectUrl("https://pavel98volk.github.io/other-app/#project:abc")).toThrow();
    expect(() => parseProjectUrl("https://pavel98volk.github.io/pxt-microbit-wom-sim/")).toThrow();
  });
});
