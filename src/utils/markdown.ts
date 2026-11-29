export interface RenderMarkdownOptions {
  addHeadingIds?: boolean;
}

const TABLE_SEP_REGEX = /^\s*\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/;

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

function splitTableRow(rawLine: string): string[] {
  let line = rawLine.trim();
  if (line.startsWith("|")) line = line.slice(1);
  if (line.endsWith("|")) line = line.slice(0, -1);

  const cells: string[] = [];
  let current = "";
  let inCode = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === "`") {
      inCode = !inCode;
      current += ch;
    } else if (ch === "|" && !inCode) {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function slugifyHeading(rawText: string, seenIds: Map<string, number>): string {
  const plain = rawText
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
  const base = plain || "section";
  const count = seenIds.get(base) ?? 0;
  seenIds.set(base, count + 1);
  return count === 0 ? base : `${base}-${count}`;
}

/**
 * Safely converts a Markdown subset (headings, tables, blockquotes, lists,
 * paragraphs, inline code, fenced code blocks, bold, italic, and rules) into
 * sanitized HTML.
 */
export function renderMarkdownToHtml(
  markdown: string,
  options?: RenderMarkdownOptions,
): string {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  const seenHeadingIds = new Map<string, number>();

  const isTableStart = (idx: number): boolean => {
    if (idx + 1 >= lines.length) return false;
    return lines[idx].includes("|") && TABLE_SEP_REGEX.test(lines[idx + 1]);
  };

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

    // Headings (#, ##, ###, ####)
    const headingMatch = /^(#{1,4})\s+(.*)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const inner = formatInline(escapeHtml(headingMatch[2]));
      const idAttr =
        options?.addHeadingIds && (level === 2 || level === 3)
          ? ` id="${slugifyHeading(headingMatch[2], seenHeadingIds)}"`
          : "";
      out.push(`<h${level}${idAttr}>${inner}</h${level}>`);
      i++;
      continue;
    }

    // Blockquote
    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quoteLines.push(formatInline(escapeHtml(lines[i].trim().replace(/^>\s?/, ""))));
        i++;
      }
      out.push(`<blockquote><p>${quoteLines.join("<br />")}</p></blockquote>`);
      continue;
    }

    // GFM Table
    if (isTableStart(i)) {
      const headers = splitTableRow(lines[i]);
      i += 2; // skip header + separator
      const rows: string[][] = [];
      while (i < lines.length) {
        const rowTrimmed = lines[i].trim();
        if (!rowTrimmed || !rowTrimmed.includes("|") || rowTrimmed.startsWith("```")) {
          break;
        }
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      const theadHtml = `<thead><tr>${headers
        .map((cell) => `<th>${formatInline(escapeHtml(cell))}</th>`)
        .join("")}</tr></thead>`;
      const tbodyHtml = rows.length
        ? `<tbody>${rows
            .map(
              (cells) =>
                `<tr>${headers
                  .map((_, colIdx) => `<td>${formatInline(escapeHtml(cells[colIdx] ?? ""))}</td>`)
                  .join("")}</tr>`,
            )
            .join("")}</tbody>`
        : "";
      out.push(`<div class="md-table-wrap"><table>${theadHtml}${tbodyHtml}</table></div>`);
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
        /^#{1,4}\s+/.test(cur) ||
        /^>\s?/.test(cur) ||
        /^[-*]\s+/.test(cur) ||
        /^\d+\.\s+/.test(cur) ||
        /^(-{3,}|\*{3,})$/.test(cur) ||
        isTableStart(i)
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
