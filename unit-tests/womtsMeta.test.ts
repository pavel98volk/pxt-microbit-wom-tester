import { describe, expect, it } from "vitest";
import { compileWomtsSuite } from "../src/runtime/runner.ts";
import { embedDescriptionInWomts, extractWomtsMetadata } from "../src/utils/womtsMeta.ts";

describe("womtsMeta", () => {
  it("extracts suite title and template-literal DESCRIPTION without executing code", () => {
    const src = `
const DESCRIPTION = \`
# Task 1
Press button **A** and check \\\`rgb\\\`.
Value: \\\${notInterpolated}
\`;
suite({ title: "My Custom Suite" });
throw new Error("Should never execute during static extraction");
`;
    const meta = extractWomtsMetadata(src, "fallback");
    expect(meta.title).toBe("My Custom Suite");
    expect(meta.description).toContain("# Task 1");
    expect(meta.description).toContain("`rgb`");
    expect(meta.description).toContain("${notInterpolated}");
  });

  it("supports single/double-quoted DESCRIPTION and falls back when missing", () => {
    const single = `const DESCRIPTION = 'Line 1\\nLine 2';\nsuite({ title: 'Single' });`;
    expect(extractWomtsMetadata(single, "fb")).toEqual({
      title: "Single",
      description: "Line 1\nLine 2",
    });

    const none = `suite({ title: "No Desc" });`;
    expect(extractWomtsMetadata(none, "fb")).toEqual({
      title: "No Desc",
      description: undefined,
    });
  });

  it("embeds DESCRIPTION safely with backticks, code fences, backslashes, and \${} and avoids duplicates", () => {
    const rawSuite = `suite({ title: "Built-in" });\ntest("T1", async () => {});\n`;
    const md = "# Heading\nUse `TM1650`:\n```ts\nconst x = `hi ${name}\\n`;\n```\n";

    const embedded = embedDescriptionInWomts(rawSuite, md);
    expect(embedded).toContain("const DESCRIPTION = `");

    const extracted = extractWomtsMetadata(embedded, "fb");
    expect(extracted.title).toBe("Built-in");
    expect(extracted.description).toBe(md);

    const compiled = compileWomtsSuite(embedded, "fb");
    expect(compiled.description).toBe(md);
    expect(compiled.tests).toHaveLength(1);

    // Calling embed again leaves source unchanged because DESCRIPTION is already present
    expect(embedDescriptionInWomts(embedded, "Different")).toBe(embedded);
  });
});
