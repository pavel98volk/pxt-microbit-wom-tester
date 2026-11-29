import { describe, expect, it, vi } from "vitest";
import {
  buildAiAdvicePrompt,
  downloadGeminiNano,
  getGeminiNanoAvailability,
  isGeminiNanoInstalled,
  requestGeminiNanoAdvice,
  type DownloadMonitorLike,
  type GeminiGlobal,
} from "../src/utils/geminiNano.ts";

describe("geminiNano helper", () => {
  it("reports exact availability states without calling create()", async () => {
    for (const status of ["available", "downloadable", "downloading", "unavailable"] as const) {
      const create = vi.fn();
      const env: GeminiGlobal = {
        LanguageModel: {
          availability: vi.fn().mockResolvedValue(status),
          create,
        },
      };
      expect(await getGeminiNanoAvailability(env)).toBe(status);
      expect(await isGeminiNanoInstalled(env)).toBe(status === "available");
      if (status !== "available") {
        await expect(
          requestGeminiNanoAdvice({ reportText: "Suite: Demo" }, env),
        ).rejects.toThrow(/not installed/i);
      }
      expect(create).not.toHaveBeenCalled();
    }
  });

  it("downloads model with normalized 0..1 and byte-based progress callbacks and destroys session", async () => {
    const destroy = vi.fn();
    const progressValues: number[] = [];

    const env: GeminiGlobal = {
      LanguageModel: {
        availability: vi.fn().mockResolvedValue("downloadable"),
        create: vi.fn(async (opts?: { monitor?: (m: DownloadMonitorLike) => void }) => {
          const listeners: Array<(e: { loaded?: number; total?: number }) => void> = [];
          opts?.monitor?.({
            addEventListener: (type, fn) => {
              if (type === "downloadprogress") listeners.push(fn);
            },
          });
          for (const fn of listeners) {
            fn({ loaded: 0.25 });
            fn({ loaded: 500, total: 1000 });
            fn({ loaded: 0.87 });
          }
          return { prompt: vi.fn(), destroy };
        }),
      },
    };

    await downloadGeminiNano((pct) => progressValues.push(pct), env);
    expect(progressValues).toEqual([25, 50, 87, 100]);
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it("supports legacy ai.languageModel capabilities mapping", async () => {
    const createAfterDownload = vi.fn();
    const legacyDownloadable: GeminiGlobal = {
      ai: {
        languageModel: {
          capabilities: vi.fn().mockResolvedValue({ available: "after-download" }),
          create: createAfterDownload,
        },
      },
    };
    expect(await getGeminiNanoAvailability(legacyDownloadable)).toBe("downloadable");
    expect(await isGeminiNanoInstalled(legacyDownloadable)).toBe(false);
    expect(createAfterDownload).not.toHaveBeenCalled();

    const destroy = vi.fn();
    const promptFn = vi.fn().mockResolvedValue("Restart recommended if servo timed out.");
    const envReady: GeminiGlobal = {
      ai: {
        languageModel: {
          capabilities: vi.fn().mockResolvedValue({ available: "readily" }),
          create: vi.fn().mockResolvedValue({ prompt: promptFn, destroy }),
        },
      },
    };
    expect(await isGeminiNanoInstalled(envReady)).toBe(true);
    const reply = await requestGeminiNanoAdvice(
      { taskDescriptionMd: "# Task 1\nSweep wipers", reportText: "[FAIL] Servo stuck" },
      envReady,
    );
    expect(reply).toBe("Restart recommended if servo timed out.");
    expect(promptFn).toHaveBeenCalledTimes(1);
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it("builds lean prompt trusting tests with bold headings and short questions when tests fail", () => {
    const prompt = buildAiAdvicePrompt({
      taskDescriptionMd: "## Task 1\nWipers sweep",
      reportText:
        "Suite: Склоочисники (0/1 passed, 1 failed)\n\nFailed tests:\n[FAIL] Wipers\n  Type: Sim, Task 1\n  Error: Servo stuck",
      allPassed: false,
    });
    expect(prompt).toContain("MakeCode");
    expect(prompt).toContain("Automated tests are reliable.");
    expect(prompt).toContain("## Task 1");
    expect(prompt).toContain("[FAIL] Wipers");
    expect(prompt).toContain("**[FAIL] <test name>:**");
    expect(prompt).toContain("Did you...?");
    expect(prompt).toContain("using 'you'");
    expect(prompt.toLowerCase()).not.toContain("false negative");
    expect(prompt.toLowerCase()).not.toContain("restart");
    expect(prompt.toLowerCase()).not.toContain("re-run");
    expect(prompt.length).toBeLessThan(3000);
  });

  it("instructs 1 short congratulatory sentence when all tests pass", () => {
    const promptExplicit = buildAiAdvicePrompt({
      taskDescriptionMd: "## Task 1\nWipers sweep",
      reportText: "Suite: Demo (2/2 passed, 0 failed)\n\nPassed tests:\n- Done",
      allPassed: true,
    });
    const promptInferred = buildAiAdvicePrompt({
      taskDescriptionMd: "## Task 1\nWipers sweep",
      reportText: "Suite: Demo (2/2 passed, 0 failed)\n\nPassed tests:\n- Done",
    });

    for (const prompt of [promptExplicit, promptInferred]) {
      expect(prompt).toContain("MakeCode");
      expect(prompt).toContain("Passed tests:\n- Done");
      expect(prompt).toContain("All tests passed. Congratulate the student in 1 short sentence using 'you' and stop.");
      expect(prompt).not.toContain("## Task 1");
      expect(prompt.toLowerCase()).not.toContain("false negative");
      expect(prompt.toLowerCase()).not.toContain("restart");
    }
  });

  it("streams incremental chunks via promptStreaming when onChunk is provided", async () => {
    const destroy = vi.fn();
    const chunks: string[] = [];
    const env: GeminiGlobal = {
      LanguageModel: {
        availability: vi.fn().mockResolvedValue("available"),
        create: vi.fn().mockResolvedValue({
          prompt: vi.fn(),
          promptStreaming: async function* () {
            yield "**[FAIL] Demo:**\n";
            yield "Did you connect the servo?";
          },
          destroy,
        }),
      },
    };

    const reply = await requestGeminiNanoAdvice(
      { reportText: "[FAIL] Demo", allPassed: false },
      env,
      (partial) => chunks.push(partial),
    );

    expect(chunks).toEqual([
      "**[FAIL] Demo:**\n",
      "**[FAIL] Demo:**\nDid you connect the servo?",
    ]);
    expect(reply).toBe("**[FAIL] Demo:**\nDid you connect the servo?");
    expect(destroy).toHaveBeenCalledTimes(1);
  });
});
