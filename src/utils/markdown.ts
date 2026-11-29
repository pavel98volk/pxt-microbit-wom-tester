function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatInline(escapedText: string): string {
  // Extract inline code spans first so bold/italic markers inside code stay literal
  const codeSpans: string[] = [];
  const withPlaceholders = escapedText.replace(/`([^`]+)`/g, (_m, code: string) => {
    const idx = codeSpans.length;
    codeSpans.push(`<code>${code}</code>`);
    return `\u0000CODE${idx}\u0000`;
  });

  const formatted = withPlaceholders
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>");

  return formatted.replace(/\u0000CODE(\d+)\u0000/g, (_m, idxStr: string) => {
    return codeSpans[Number(idxStr)] ?? "";
  });
}

/**
 * Safely converts a Markdown subset (headings, lists, paragraphs, inline code,
 * fenced code blocks, bold, italic, and rules) into sanitized HTML.
 */
export function renderMarkdownToHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith("```")) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(escapeHtml(lines[i]));
        i++;
      }
      if (i < lines.length) i++;
      out.push(`<pre><code>${codeLines.join("\n")}</code></pre>`);
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      out.push("<hr />");
      i++;
      continue;
    }

    // Headings (#, ##, ###)
    const headingMatch = /^(#{1,3})\s+(.*)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      out.push(`<h${level}>${formatInline(escapeHtml(headingMatch[2]))}</h${level}>`);
      i++;
      continue;
    }

    // Unordered list (supports one nested sub-list level by indentation)
    if (/^[-*]\s+/.test(trimmed)) {
      const renderList = (minIndent: number): string => {
        const items: string[] = [];
        while (i < lines.length) {
          const rawLine = lines[i];
          const m = /^(\s*)[-*]\s+(.*)$/.exec(rawLine);
          if (!m) break;
          const indent = m[1].length;
          if (indent < minIndent) break;
          if (indent > minIndent) {
            if (items.length > 0) {
              const nested = renderList(indent);
              items[items.length - 1] = items[items.length - 1].replace(/<\/li>$/, `${nested}</li>`);
              continue;
            }
          }
          i++;
          items.push(`<li>${formatInline(escapeHtml(m[2].trim()))}</li>`);
        }
        return `<ul>${items.join("")}</ul>`;
      };
      const firstIndent = (/^(\s*)/.exec(line)?.[1].length) ?? 0;
      out.push(renderList(firstIndent));
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const m = /^\s*\d+\.\s+(.*)$/.exec(lines[i]);
        if (!m) break;
        items.push(`<li>${formatInline(escapeHtml(m[1].trim()))}</li>`);
        i++;
      }
      out.push(`<ol>${items.join("")}</ol>`);
      continue;
    }

    // Paragraph (join consecutive non-empty plain lines)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i].trim();
      if (
        !cur ||
        cur.startsWith("```") ||
        /^#{1,3}\s+/.test(cur) ||
        /^[-*]\s+/.test(cur) ||
        /^\d+\.\s+/.test(cur) ||
        /^(-{3,}|\*{3,})$/.test(cur)
      ) {
        break;
      }
      paraLines.push(formatInline(escapeHtml(cur)));
      i++;
    }
    out.push(`<p>${paraLines.join("<br />")}</p>`);
  }

  return out.join("\n");
}
