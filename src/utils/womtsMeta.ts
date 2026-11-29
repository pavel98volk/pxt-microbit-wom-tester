export interface WomtsMetadata {
  title: string;
  description?: string;
}

function decodeStringLiteral(
  source: string,
  startQuoteIdx: number,
  allowInterpolation: boolean,
): { value: string; endIdx: number } | null {
  const quote = source[startQuoteIdx];
  if (quote !== '"' && quote !== "'" && quote !== "`") {
    return null;
  }

  let out = "";
  let i = startQuoteIdx + 1;
  while (i < source.length) {
    const ch = source[i];
    if (ch === quote) {
      return { value: out, endIdx: i + 1 };
    }
    if (quote !== "`" && (ch === "\n" || ch === "\r")) {
      return null;
    }
    if (quote === "`" && !allowInterpolation && ch === "$" && source[i + 1] === "{") {
      return null;
    }
    if (ch === "\\") {
      i += 1;
      if (i >= source.length) return null;
      const esc = source[i];
      switch (esc) {
        case "n":
          out += "\n";
          break;
        case "r":
          out += "\r";
          break;
        case "t":
          out += "\t";
          break;
        case "b":
          out += "\b";
          break;
        case "f":
          out += "\f";
          break;
        case "v":
          out += "\v";
          break;
        case "0":
          out += "\0";
          break;
        case "\r":
          if (source[i + 1] === "\n") i += 1;
          break;
        case "\n":
          break;
        case "x": {
          const hex = source.slice(i + 1, i + 3);
          if (/^[0-9a-fA-F]{2}$/.test(hex)) {
            out += String.fromCharCode(Number.parseInt(hex, 16));
            i += 2;
          } else {
            out += "x";
          }
          break;
        }
        case "u": {
          if (source[i + 1] === "{") {
            const closeIdx = source.indexOf("}", i + 2);
            const hex = closeIdx !== -1 ? source.slice(i + 2, closeIdx) : "";
            if (/^[0-9a-fA-F]+$/.test(hex)) {
              out += String.fromCodePoint(Number.parseInt(hex, 16));
              i = closeIdx;
            } else {
              out += "u";
            }
          } else {
            const hex = source.slice(i + 1, i + 5);
            if (/^[0-9a-fA-F]{4}$/.test(hex)) {
              out += String.fromCharCode(Number.parseInt(hex, 16));
              i += 4;
            } else {
              out += "u";
            }
          }
          break;
        }
        default:
          out += esc;
          break;
      }
      i += 1;
      continue;
    }
    out += ch;
    i += 1;
  }

  return null;
}

function extractTitle(source: string, fallbackTitle: string): string {
  const suiteBlockMatch = /\bsuite\s*\(\s*\{([\s\S]*?)\}\s*\)/m.exec(source);
  if (!suiteBlockMatch) return fallbackTitle;
  const titleKeyMatch = /\btitle\s*:\s*/.exec(suiteBlockMatch[1]);
  if (!titleKeyMatch) return fallbackTitle;
  const quoteIdx = titleKeyMatch.index + titleKeyMatch[0].length;
  const decoded = decodeStringLiteral(suiteBlockMatch[1], quoteIdx, false);
  if (!decoded) return fallbackTitle;
  return decoded.value.trim() || fallbackTitle;
}

function extractDescription(source: string): string | undefined {
  const declRegex = /(?:^|[\n;])\s*(?:const|let|var)\s+DESCRIPTION\s*=\s*/g;
  let match: RegExpExecArray | null;
  while ((match = declRegex.exec(source)) !== null) {
    const quoteIdx = match.index + match[0].length;
    const decoded = decodeStringLiteral(source, quoteIdx, false);
    if (decoded) {
      return decoded.value.trim().length > 0 ? decoded.value : undefined;
    }
  }
  return undefined;
}

/**
 * Statically extracts suite `title` and optional `DESCRIPTION` string literal
 * from a `.womts` file without executing any JavaScript.
 */
export function extractWomtsMetadata(source: string, fallbackTitle: string): WomtsMetadata {
  return {
    title: extractTitle(source, fallbackTitle),
    description: extractDescription(source),
  };
}

/**
 * Prepends `const DESCRIPTION = \`...\`;` to a `.womts` source file if it does
 * not already define `DESCRIPTION` and `descriptionMd` is non-empty.
 */
export function embedDescriptionInWomts(source: string, descriptionMd: string): string {
  if (!descriptionMd.trim()) return source;
  if (extractWomtsMetadata(source, "").description !== undefined) {
    return source;
  }
  const escaped = descriptionMd
    .replace(/\\/g, "\\\\")
    .replace(/`/g, "\\`")
    .replace(/\$\{/g, "\\${");
  return `const DESCRIPTION = \`${escaped}\`;\n\n${source}`;
}
