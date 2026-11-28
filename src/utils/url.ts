export type ProjectLinkKind = "project" | "pub" | "import_hash" | "import_query";

export interface ParsedProjectUrl {
  originalUrl: string;
  iframePath: string;
  kind: ProjectLinkKind;
  projectHashPayload?: string;
}

const EXPECTED_SIM_PREFIX = "/pxt-microbit-wom-sim";
const EXPECTED_PROD_ORIGIN = "https://pavel98volk.github.io";

/**
 * Validates and rewrites a MakeCode WoM project share URL into a same-origin path
 * (`/pxt-microbit-wom-sim/?...&_run=<ts>#...`) so it works seamlessly on both
 * GitHub Pages and the Vite dev proxy.
 */
export function parseProjectUrl(
  input: string,
  currentOrigin: string = typeof window !== "undefined" ? window.location.origin : EXPECTED_PROD_ORIGIN,
  runTimestamp: number = Date.now(),
): ParsedProjectUrl {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error("Please enter a MakeCode WoM project link.");
  }

  let url: URL;
  try {
    // Allow relative `/pxt-microbit-wom-sim/...` links against currentOrigin
    url = trimmed.startsWith("/")
      ? new URL(trimmed, currentOrigin)
      : new URL(trimmed);
  } catch {
    throw new Error("Invalid project URL format.");
  }

  const isAllowedOrigin =
    url.origin === EXPECTED_PROD_ORIGIN ||
    url.origin === currentOrigin;

  if (!isAllowedOrigin) {
    throw new Error(
      `Project URL must target ${EXPECTED_PROD_ORIGIN}${EXPECTED_SIM_PREFIX}/ (or same-origin ${EXPECTED_SIM_PREFIX}/). Received origin: ${url.origin}`,
    );
  }

  if (
    url.pathname !== EXPECTED_SIM_PREFIX &&
    !url.pathname.startsWith(`${EXPECTED_SIM_PREFIX}/`)
  ) {
    throw new Error(
      `Project URL path must start with ${EXPECTED_SIM_PREFIX}/. Received path: ${url.pathname}`,
    );
  }

  const hash = url.hash || "";
  const importQuery = url.searchParams.get("import");

  let kind: ProjectLinkKind;
  let projectHashPayload: string | undefined;

  if (hash.startsWith("#project:")) {
    const payload = hash.slice("#project:".length).trim();
    if (!payload) {
      throw new Error("The #project: hash payload is empty.");
    }
    kind = "project";
    projectHashPayload = payload;
  } else if (hash.startsWith("#pub:")) {
    if (!hash.slice("#pub:".length).trim()) {
      throw new Error("The #pub: share ID is empty.");
    }
    kind = "pub";
  } else if (hash.startsWith("#import:")) {
    if (!hash.slice("#import:".length).trim()) {
      throw new Error("The #import: reference is empty.");
    }
    kind = "import_hash";
  } else if (importQuery && importQuery.trim().length > 0) {
    kind = "import_query";
  } else {
    throw new Error(
      "Project URL must contain #project:<base64>, #pub:<id>, #import:<id>, or ?import=<url>.",
    );
  }

  const params = new URLSearchParams(url.search);
  params.set("_run", String(runTimestamp));
  const normalizedPath = url.pathname.endsWith("/")
    ? url.pathname
    : `${url.pathname}/`;
  const searchStr = params.toString();
  const iframePath = `${normalizedPath}?${searchStr}${hash}`;

  return {
    originalUrl: trimmed,
    iframePath,
    kind,
    projectHashPayload,
  };
}
