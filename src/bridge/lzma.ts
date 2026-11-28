import type { ProjectFiles } from "../analyzer/types.ts";

function decodeBase64ToBytes(base64: string): Uint8Array {
  const normalized = base64.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(normalized);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function parsePxtJson(raw: unknown): Record<string, unknown> {
  if (typeof raw === "object" && raw !== null) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return typeof parsed === "object" && parsed !== null ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

/**
 * Fast-path decoder for `#project:<base64>` share links using MakeCode's
 * `editorWin.pxt.lzmaDecompressAsync`.
 */
export async function decodeProjectHash(
  editorWin: Window,
  base64Payload: string,
): Promise<ProjectFiles | null> {
  try {
    const pxt = (editorWin as unknown as {
      pxt?: {
        lzmaDecompressAsync?: (bytes: Uint8Array) => Promise<string>;
      };
    }).pxt;
    if (!pxt?.lzmaDecompressAsync) return null;

    const bytes = decodeBase64ToBytes(base64Payload);
    const jsonStr = await pxt.lzmaDecompressAsync(bytes);
    if (!jsonStr) return null;

    const parsed = JSON.parse(jsonStr) as Record<string, unknown>;

    // MakeCode `#project:` JSON can be `{ meta, source }` where `source` is a JSON string of files,
    // or a direct file map.
    let fileMap: Record<string, unknown> | null = null;
    if (typeof parsed.source === "string") {
      try {
        fileMap = JSON.parse(parsed.source) as Record<string, unknown>;
      } catch {
        fileMap = null;
      }
    } else if (typeof parsed.source === "object" && parsed.source !== null) {
      fileMap = parsed.source as Record<string, unknown>;
    } else {
      fileMap = parsed;
    }

    if (!fileMap) return null;

    const mainTs = typeof fileMap["main.ts"] === "string" ? fileMap["main.ts"] : "";
    const blocksXml = typeof fileMap["main.blocks"] === "string" ? fileMap["main.blocks"] : "";
    if (!mainTs && !blocksXml) return null;

    return {
      mainTs,
      blocksXml,
      pxtJson: parsePxtJson(fileMap["pxt.json"]),
    };
  } catch {
    return null;
  }
}
