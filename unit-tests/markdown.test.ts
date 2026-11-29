import { describe, expect, it } from "vitest";
import { renderMarkdownToHtml } from "../src/utils/markdown.ts";

describe("renderMarkdownToHtml", () => {
  it("renders headings, lists, inline code, bold, italic, and paragraphs", () => {
    const md = `# Title\n\nIntro with **bold**, *italic*, and \`TM1650.on()\`. \n\n## Task 1\n- First item\n  - Nested item\n- Second item\n\n1. Step one\n2. Step two`;
    const html = renderMarkdownToHtml(md);

    expect(html).toContain("<h1>Title</h1>");
    expect(html).toContain("<h2>Task 1</h2>");
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain("<em>italic</em>");
    expect(html).toContain("<code>TM1650.on()</code>");
    expect(html).toContain("<ul><li>First item<ul><li>Nested item</li></ul></li><li>Second item</li></ul>");
    expect(html).toContain("<ol><li>Step one</li><li>Step two</li></ol>");
  });

  it("escapes raw HTML tags to prevent XSS", () => {
    const html = renderMarkdownToHtml(`<script>alert("xss")</script>\n\n- <img onerror=alert(1)>`);
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;");
  });

  it("preserves single newlines inside paragraphs as line breaks", () => {
    const html = renderMarkdownToHtml("**[FAIL] Test:**\nDid you check it?");
    expect(html).toContain("<p><strong>[FAIL] Test:</strong><br />Did you check it?</p>");
  });
});
