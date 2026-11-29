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

  it("renders GFM tables (preserving pipes in inline code), blockquotes, h4, and optional heading IDs", () => {
    const md = [
      "## Section One",
      "#### Sub Detail",
      "> Note with **bold** and `code`.",
      "",
      "| Name | Type | Notes |",
      "| :--- | :--- | :--- |",
      "| `a` | `\"x\" \\| \"y\"` | Works |",
      "",
      "## Section One",
    ].join("\n");

    const defaultHtml = renderMarkdownToHtml(md);
    expect(defaultHtml).toContain("<h2>Section One</h2>");
    expect(defaultHtml).not.toContain('id="section-one"');
    expect(defaultHtml).toContain("<h4>Sub Detail</h4>");
    expect(defaultHtml).toContain("<blockquote><p>Note with <strong>bold</strong> and <code>code</code>.</p></blockquote>");
    expect(defaultHtml).toContain('<div class="md-table-wrap"><table><thead><tr><th>Name</th><th>Type</th><th>Notes</th></tr></thead>');
    expect(defaultHtml).toContain("<td><code>&quot;x&quot; \\| &quot;y&quot;</code></td>");

    const withIds = renderMarkdownToHtml(md, { addHeadingIds: true });
    expect(withIds).toContain('<h2 id="section-one">Section One</h2>');
    expect(withIds).toContain('<h2 id="section-one-1">Section One</h2>');
  });
});
