export type GeminiNanoAvailability =
  | "available"
  | "downloadable"
  | "downloading"
  | "unavailable";

export interface GeminiNanoSession {
  prompt(input: string): Promise<string>;
  promptStreaming?(input: string): AsyncIterable<string> | ReadableStream<string>;
  destroy?(): void;
}

export interface DownloadProgressEventLike {
  loaded?: number;
  total?: number;
}

export interface DownloadMonitorLike {
  addEventListener(
    type: string,
    listener: (event: DownloadProgressEventLike) => void,
  ): void;
}

export interface LanguageModelStatic {
  availability?(): Promise<string>;
  create?(options?: {
    monitor?: (monitor: DownloadMonitorLike) => void;
    [key: string]: unknown;
  }): Promise<GeminiNanoSession>;
}

export interface LegacyAiLanguageModel {
  capabilities?(): Promise<{ available?: string }>;
  create?(options?: {
    monitor?: (monitor: DownloadMonitorLike) => void;
    [key: string]: unknown;
  }): Promise<GeminiNanoSession>;
}

export interface GeminiGlobal {
  LanguageModel?: LanguageModelStatic;
  ai?: {
    languageModel?: LegacyAiLanguageModel;
  };
}

export interface AiAdviceInput {
  taskDescriptionMd?: string | null;
  reportText: string;
  allPassed?: boolean;
}

/**
 * Checks Chrome's built-in Gemini Nano Prompt API availability WITHOUT triggering
 * a model download.
 */
export async function getGeminiNanoAvailability(
  env: GeminiGlobal = globalThis as unknown as GeminiGlobal,
): Promise<GeminiNanoAvailability> {
  try {
    if (env.LanguageModel && typeof env.LanguageModel.availability === "function") {
      const status = await env.LanguageModel.availability();
      if (
        status === "available" ||
        status === "downloadable" ||
        status === "downloading"
      ) {
        return status;
      }
      return "unavailable";
    }
    const legacy = env.ai?.languageModel;
    if (legacy && typeof legacy.capabilities === "function") {
      const caps = await legacy.capabilities();
      if (caps?.available === "readily") return "available";
      if (caps?.available === "after-download") return "downloadable";
      return "unavailable";
    }
  } catch {
    return "unavailable";
  }
  return "unavailable";
}

/**
 * Returns true only when Chrome's built-in Gemini Nano is already downloaded and ready.
 */
export async function isGeminiNanoInstalled(
  env: GeminiGlobal = globalThis as unknown as GeminiGlobal,
): Promise<boolean> {
  return (await getGeminiNanoAvailability(env)) === "available";
}

function computeProgressPercent(event: DownloadProgressEventLike): number | null {
  const loaded = typeof event.loaded === "number" ? event.loaded : NaN;
  if (!Number.isFinite(loaded) || loaded < 0) return null;

  const total = typeof event.total === "number" ? event.total : NaN;
  let ratio: number;
  if (Number.isFinite(total) && total > 0) {
    ratio = loaded / total;
  } else if (loaded <= 1) {
    // Chrome Prompt API downloadprogress `loaded` is normalized 0..1 when total is 1 or omitted
    ratio = loaded;
  } else {
    return null;
  }

  return Math.max(0, Math.min(100, Math.round(ratio * 100)));
}

/**
 * Explicitly triggers Chrome built-in Gemini Nano download via a user gesture,
 * reporting clamped 0..100 progress percentages and cleaning up the temporary session.
 */
export async function downloadGeminiNano(
  onProgress?: (percent: number) => void,
  env: GeminiGlobal = globalThis as unknown as GeminiGlobal,
): Promise<void> {
  const availability = await getGeminiNanoAvailability(env);
  if (availability === "unavailable") {
    throw new Error("Chrome built-in Gemini Nano is unavailable in this browser.");
  }

  const monitor = (m: DownloadMonitorLike) => {
    m.addEventListener("downloadprogress", (e) => {
      const pct = computeProgressPercent(e);
      if (pct !== null) {
        onProgress?.(pct);
      }
    });
  };

  let session: GeminiNanoSession | null = null;
  try {
    if (env.LanguageModel && typeof env.LanguageModel.create === "function") {
      session = await env.LanguageModel.create({ monitor });
    } else if (env.ai?.languageModel && typeof env.ai.languageModel.create === "function") {
      session = await env.ai.languageModel.create({ monitor });
    } else {
      throw new Error("Chrome built-in Prompt API create() is unavailable.");
    }
    onProgress?.(100);
  } finally {
    try {
      session?.destroy?.();
    } catch {
      // ignore session cleanup errors
    }
  }
}

const AI_SYSTEM_CONTEXT = [
  "You are a friendly, concise MakeCode micro:bit tutor speaking directly to the student as 'you'.",
  "Context:",
  "- MakeCode runs block/JS code on BBC micro:bit using event blocks (on start, forever, button/logo events), variables, and World of Modules (WoM) virtual parts (servos, buttons, RGB LEDs, DHT11, TM1650 display, rocker, potentiometer).",
  "- A WoM module only exists in the simulator if your code uses its blocks.",
  "- Automated tests are reliable. [Static] checks inspect code structure; [Sim] checks send inputs and observe virtual outputs over time.",
].join("\n");

export function buildAiAdvicePrompt(input: AiAdviceInput): string {
  const allPassed =
    input.allPassed ??
    (!/\[FAIL\b/i.test(input.reportText) && /\b0 failed\b/i.test(input.reportText));

  const sections: string[] = [AI_SYSTEM_CONTEXT];

  if (!allPassed && input.taskDescriptionMd && input.taskDescriptionMd.trim()) {
    sections.push(`Task Description:\n${input.taskDescriptionMd.trim()}`);
  }

  sections.push(`Test Results:\n${input.reportText.trim()}`);

  if (allPassed) {
    sections.push(
      "Instructions:\nAll tests passed. Congratulate the student in 1 short sentence using 'you' and stop.",
    );
  } else {
    sections.push(
      [
        "Instructions:",
        "- Assume the tests are correct. Focus only on failed tests; ignore passed tests.",
        "- Start each failed test with `**[FAIL] <test name>:**` followed by a newline.",
        "- Below it, write 1 short paragraph (bullet points allowed) with simple sentences and respectful short questions (e.g., 'Did you...?', 'Could...?') to help the student check if they missed logic or made an error.",
        "- Never assert anything you are unsure about. Speak directly using 'you'.",
      ].join("\n"),
    );
  }

  return sections.join("\n\n");
}

async function readPromptStream(
  stream: AsyncIterable<string> | ReadableStream<string>,
  onChunk: (partial: string) => void,
): Promise<string> {
  let accumulated = "";
  const pushChunk = (chunk: string): void => {
    if (!chunk) return;
    if (accumulated.length > 0 && chunk.startsWith(accumulated)) {
      accumulated = chunk;
    } else {
      accumulated += chunk;
    }
    onChunk(accumulated);
  };

  if (typeof (stream as ReadableStream<string>).getReader === "function") {
    const reader = (stream as ReadableStream<string>).getReader();
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (typeof value === "string") {
          pushChunk(value);
        }
      }
    } finally {
      reader.releaseLock?.();
    }
    return accumulated;
  }

  for await (const chunk of stream as AsyncIterable<string>) {
    if (typeof chunk === "string") {
      pushChunk(chunk);
    }
  }
  return accumulated;
}

/**
 * Prompts Chrome's already-installed built-in Gemini Nano model for concise
 * test feedback. Throws if the model is not already installed.
 */
export async function requestGeminiNanoAdvice(
  input: AiAdviceInput,
  env: GeminiGlobal = globalThis as unknown as GeminiGlobal,
  onChunk?: (partialText: string) => void,
): Promise<string> {
  const installed = await isGeminiNanoInstalled(env);
  if (!installed) {
    throw new Error("Chrome built-in Gemini Nano is not installed or unavailable.");
  }

  const prompt = buildAiAdvicePrompt(input);
  let session: GeminiNanoSession | null = null;

  try {
    if (env.LanguageModel && typeof env.LanguageModel.create === "function") {
      session = await env.LanguageModel.create();
    } else if (env.ai?.languageModel && typeof env.ai.languageModel.create === "function") {
      session = await env.ai.languageModel.create();
    } else {
      throw new Error("Chrome built-in Prompt API create() is unavailable.");
    }

    if (onChunk && typeof session.promptStreaming === "function") {
      const stream = session.promptStreaming(prompt);
      return await readPromptStream(stream, onChunk);
    }

    return await session.prompt(prompt);
  } finally {
    try {
      session?.destroy?.();
    } catch {
      // ignore session cleanup errors
    }
  }
}
