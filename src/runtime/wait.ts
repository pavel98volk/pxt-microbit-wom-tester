import { AssertionError } from "./expect.ts";

export interface WaitUntilOptions {
  timeoutMs?: number;
  intervalMs?: number;
  message?: string;
}

export interface WaitHelper {
  (ms: number): Promise<void>;
  until<T>(predicate: () => T, options?: WaitUntilOptions): Promise<Exclude<T, false | null | undefined | 0 | "">>;
}

export class TestAbortedError extends Error {
  constructor(message = "Test run aborted") {
    super(message);
    this.name = "TestAbortedError";
  }
}

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new TestAbortedError());
  }
  const duration = Math.max(0, ms);
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new TestAbortedError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, duration);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export function createWait(
  onLog?: (msg: string) => void,
  signal?: AbortSignal,
): WaitHelper {
  const waitFn = async (ms: number): Promise<void> => {
    onLog?.(`wait ${ms}ms`);
    await sleep(ms, signal);
  };

  waitFn.until = async <T>(
    predicate: () => T,
    options: WaitUntilOptions = {},
  ): Promise<Exclude<T, false | null | undefined | 0 | "">> => {
    const timeoutMs = options.timeoutMs ?? 2000;
    const intervalMs = Math.max(10, options.intervalMs ?? 50);
    const deadline = Date.now() + timeoutMs;

    let lastError: unknown;
    while (true) {
      if (signal?.aborted) {
        throw new TestAbortedError();
      }
      try {
        const value = predicate();
        if (value) {
          return value as Exclude<T, false | null | undefined | 0 | "">;
        }
        lastError = undefined;
      } catch (err) {
        lastError = err;
      }

      if (Date.now() >= deadline) {
        const extra = lastError instanceof Error ? `; last error: ${lastError.message}` : "";
        throw new AssertionError({
          matcher: "wait.until",
          detail: `condition did not become truthy within ${timeoutMs}ms${extra}`,
          customMessage: options.message,
          expected: true,
          actual: false,
        });
      }

      await sleep(intervalMs, signal);
    }
  };

  return waitFn;
}
