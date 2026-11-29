export interface ShareUrlOptions {
  baseHref: string;
  projectUrl?: string;
  suiteFile?: string;
}

export interface ParsedShareParams {
  projectUrl?: string;
  suiteFile?: string;
}

/**
 * Builds a shareable tester URL embedding the built-in suite (`suite`) and/or
 * MakeCode project link (`project`) inside the URL hash so long `#project:`
 * payloads avoid HTTP query-length limits.
 */
export function buildShareUrl(options: ShareUrlOptions): string {
  const cleanBase = options.baseHref.split("#")[0].split("?")[0];
  const params = new URLSearchParams();

  const suite = options.suiteFile?.trim();
  const project = options.projectUrl?.trim();

  if (suite) {
    params.set("suite", suite);
  }
  if (project) {
    params.set("project", project);
  }

  const hash = params.toString();
  return hash ? `${cleanBase}#${hash}` : cleanBase;
}

/**
 * Extracts `project` and `suite` parameters from `location.search` and
 * `location.hash` (hash takes precedence if both exist).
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
    if (project) result.projectUrl = project;
    if (suite) result.suiteFile = suite;
  };

  applyParams(loc.search);
  applyParams(loc.hash);

  return result;
}
