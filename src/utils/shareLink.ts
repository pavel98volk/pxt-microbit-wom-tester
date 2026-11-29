export interface ShareUrlOptions {
  baseHref: string;
  projectUrl?: string;
  suiteFile?: string;
  customSuitePayload?: string;
}

export interface ParsedShareParams {
  projectUrl?: string;
  suiteFile?: string;
  customSuitePayload?: string;
}

export interface EncodedCustomSuite {
  fileName: string;
  content: string;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(str: string): Uint8Array | null {
  try {
    const normalized = str.replace(/-/g, "+").replace(/_/g, "/");
    const padLen = (4 - (normalized.length % 4)) % 4;
    const padded = normalized + "=".repeat(padLen);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

async function readAllChunks(readable: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value && value.length > 0) {
      chunks.push(value);
      total += value.length;
    }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
}

async function runTransformStream(
  stream: CompressionStream | DecompressionStream,
  input: Uint8Array,
): Promise<Uint8Array> {
  const readPromise = readAllChunks(stream.readable);
  const writer = stream.writable.getWriter();
  const copy = new Uint8Array(input.byteLength);
  copy.set(input);
  await writer.write(copy);
  await writer.close();
  return readPromise;
}

/**
 * Compresses and base64url-encodes a custom `.womts` suite for embedding in
 * share URLs (`z:<deflate-raw>` when `CompressionStream` is available, `u:<raw>` fallback).
 */
export async function encodeCustomSuitePayload(suite: EncodedCustomSuite): Promise<string> {
  const json = JSON.stringify({ n: suite.fileName, c: suite.content });
  const rawBytes = new TextEncoder().encode(json);

  if (typeof CompressionStream === "function") {
    try {
      const compressed = await runTransformStream(new CompressionStream("deflate-raw"), rawBytes);
      return `z:${bytesToBase64Url(compressed)}`;
    } catch {
      // fall through to uncompressed encoding if deflate-raw is unsupported
    }
  }

  return `u:${bytesToBase64Url(rawBytes)}`;
}

/**
 * Decodes a `suiteCode` URL parameter created by `encodeCustomSuitePayload`.
 * Returns `null` if the payload is malformed or corrupted.
 */
export async function decodeCustomSuitePayload(
  encoded: string,
): Promise<EncodedCustomSuite | null> {
  const trimmed = encoded.trim();
  if (!trimmed) return null;

  let bytes: Uint8Array | null = null;
  if (trimmed.startsWith("z:")) {
    const compressed = base64UrlToBytes(trimmed.slice(2));
    if (!compressed || typeof DecompressionStream !== "function") return null;
    try {
      bytes = await runTransformStream(new DecompressionStream("deflate-raw"), compressed);
    } catch {
      return null;
    }
  } else if (trimmed.startsWith("u:")) {
    bytes = base64UrlToBytes(trimmed.slice(2));
  } else {
    return null;
  }

  if (!bytes) return null;

  try {
    const text = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(text) as { n?: unknown; c?: unknown };
    if (typeof parsed.n !== "string" || typeof parsed.c !== "string" || !parsed.n.trim()) {
      return null;
    }
    return { fileName: parsed.n, content: parsed.c };
  } catch {
    return null;
  }
}

/**
 * Builds a shareable tester URL embedding the built-in suite (`suite`) or
 * compressed custom suite (`suiteCode`), and/or MakeCode project link (`project`)
 * inside the URL hash so long payloads avoid HTTP query-length limits.
 */
export function buildShareUrl(options: ShareUrlOptions): string {
  const cleanBase = options.baseHref.split("#")[0].split("?")[0];
  const params = new URLSearchParams();

  const customSuitePayload = options.customSuitePayload?.trim();
  const suite = options.suiteFile?.trim();
  const project = options.projectUrl?.trim();

  if (customSuitePayload) {
    params.set("suiteCode", customSuitePayload);
  } else if (suite) {
    params.set("suite", suite);
  }
  if (project) {
    params.set("project", project);
  }

  const hash = params.toString();
  return hash ? `${cleanBase}#${hash}` : cleanBase;
}

/**
 * Extracts `project`, `suite`, and `suiteCode` parameters from `location.search`
 * and `location.hash` (hash takes precedence if both exist).
 */
export function parseShareParams(loc: { search?: string; hash?: string }): ParsedShareParams {
  const result: ParsedShareParams = {};

  const applyParams = (raw: string | undefined) => {
    if (!raw) return;
    const trimmed = raw.replace(/^[?#]/, "");
    if (!trimmed || !trimmed.includes("=")) return;
    const params = new URLSearchParams(trimmed);
    const project = params.get("project")?.trim();
    const suite = params.get("suite")?.trim();
    const customSuitePayload = params.get("suiteCode")?.trim();
    if (project) result.projectUrl = project;
    if (customSuitePayload) {
      result.customSuitePayload = customSuitePayload;
      delete result.suiteFile;
    } else if (suite) {
      result.suiteFile = suite;
      delete result.customSuitePayload;
    }
  };

  applyParams(loc.search);
  applyParams(loc.hash);

  return result;
}
