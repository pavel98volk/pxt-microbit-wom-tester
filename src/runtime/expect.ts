export class AssertionError extends Error {
  public readonly customMessage?: string;
  public readonly expected?: unknown;
  public readonly actual?: unknown;
  public readonly matcher: string;

  constructor(params: {
    matcher: string;
    detail: string;
    customMessage?: string;
    expected?: unknown;
    actual?: unknown;
  }) {
    const fullMessage = params.customMessage
      ? `${params.customMessage} (${params.detail})`
      : params.detail;
    super(fullMessage);
    this.name = "AssertionError";
    this.matcher = params.matcher;
    this.customMessage = params.customMessage;
    this.expected = params.expected;
    this.actual = params.actual;
  }
}

function formatVal(v: unknown): string {
  if (v === undefined) return "undefined";
  if (v === null) return "null";
  if (typeof v === "string") return JSON.stringify(v);
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (v instanceof RegExp) return v.toString();
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") {
    return false;
  }
  if (a instanceof Date && b instanceof Date) {
    return a.getTime() === b.getTime();
  }
  if (a instanceof RegExp && b instanceof RegExp) {
    return a.source === b.source && a.flags === b.flags;
  }
  if (Array.isArray(a) !== Array.isArray(b)) {
    return false;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  const objA = a as Record<string, unknown>;
  const objB = b as Record<string, unknown>;
  const keysA = Object.keys(objA);
  const keysB = Object.keys(objB);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(objB, key)) return false;
    if (!deepEqual(objA[key], objB[key])) return false;
  }
  return true;
}

export interface ExpectMatchers {
  readonly not: ExpectMatchers;
  toBe(expected: unknown, failMsg?: string): void;
  toEqual(expected: unknown, failMsg?: string): void;
  toBeCloseTo(
    expected: number,
    toleranceOrFailMsg?: number | string,
    failMsg?: string,
  ): void;
  toBeGreaterThan(expected: number, failMsg?: string): void;
  toBeGreaterThanOrEqual(expected: number, failMsg?: string): void;
  toBeLessThan(expected: number, failMsg?: string): void;
  toBeLessThanOrEqual(expected: number, failMsg?: string): void;
  toBeTruthy(failMsg?: string): void;
  toBeFalsy(failMsg?: string): void;
  toContain(expected: unknown, failMsg?: string): void;
  toMatch(expected: RegExp | string, failMsg?: string): void;
}

function buildMatchers(actual: unknown, negated: boolean): ExpectMatchers {
  const check = (
    pass: boolean,
    matcher: string,
    detail: string,
    negatedDetail: string,
    failMsg?: string,
    expected?: unknown,
  ): void => {
    const ok = negated ? !pass : pass;
    if (!ok) {
      throw new AssertionError({
        matcher: negated ? `not.${matcher}` : matcher,
        detail: negated ? negatedDetail : detail,
        customMessage: failMsg,
        expected,
        actual,
      });
    }
  };

  return {
    get not(): ExpectMatchers {
      return buildMatchers(actual, !negated);
    },

    toBe(expected: unknown, failMsg?: string): void {
      const pass = Object.is(actual, expected);
      check(
        pass,
        "toBe",
        `expected ${formatVal(expected)}, got ${formatVal(actual)}`,
        `expected not ${formatVal(expected)}, but got ${formatVal(actual)}`,
        failMsg,
        expected,
      );
    },

    toEqual(expected: unknown, failMsg?: string): void {
      const pass = deepEqual(actual, expected);
      check(
        pass,
        "toEqual",
        `expected ${formatVal(expected)}, got ${formatVal(actual)}`,
        `expected value not equal to ${formatVal(expected)}, got ${formatVal(actual)}`,
        failMsg,
        expected,
      );
    },

    toBeCloseTo(
      expected: number,
      toleranceOrFailMsg?: number | string,
      failMsg?: string,
    ): void {
      let tolerance = 0.01;
      let msg = failMsg;
      if (typeof toleranceOrFailMsg === "number") {
        tolerance = toleranceOrFailMsg;
      } else if (typeof toleranceOrFailMsg === "string") {
        msg = toleranceOrFailMsg;
      }

      const numActual = typeof actual === "number" ? actual : NaN;
      const diff = Math.abs(numActual - expected);
      const pass = Number.isFinite(numActual) && diff <= tolerance;

      check(
        pass,
        "toBeCloseTo",
        `expected ${formatVal(actual)} to be within ±${tolerance} of ${expected}`,
        `expected ${formatVal(actual)} not to be within ±${tolerance} of ${expected}`,
        msg,
        expected,
      );
    },

    toBeGreaterThan(expected: number, failMsg?: string): void {
      const pass = typeof actual === "number" && actual > expected;
      check(
        pass,
        "toBeGreaterThan",
        `expected ${formatVal(actual)} > ${expected}`,
        `expected ${formatVal(actual)} not > ${expected}`,
        failMsg,
        expected,
      );
    },

    toBeGreaterThanOrEqual(expected: number, failMsg?: string): void {
      const pass = typeof actual === "number" && actual >= expected;
      check(
        pass,
        "toBeGreaterThanOrEqual",
        `expected ${formatVal(actual)} >= ${expected}`,
        `expected ${formatVal(actual)} not >= ${expected}`,
        failMsg,
        expected,
      );
    },

    toBeLessThan(expected: number, failMsg?: string): void {
      const pass = typeof actual === "number" && actual < expected;
      check(
        pass,
        "toBeLessThan",
        `expected ${formatVal(actual)} < ${expected}`,
        `expected ${formatVal(actual)} not < ${expected}`,
        failMsg,
        expected,
      );
    },

    toBeLessThanOrEqual(expected: number, failMsg?: string): void {
      const pass = typeof actual === "number" && actual <= expected;
      check(
        pass,
        "toBeLessThanOrEqual",
        `expected ${formatVal(actual)} <= ${expected}`,
        `expected ${formatVal(actual)} not <= ${expected}`,
        failMsg,
        expected,
      );
    },

    toBeTruthy(failMsg?: string): void {
      const pass = Boolean(actual);
      check(
        pass,
        "toBeTruthy",
        `expected truthy value, got ${formatVal(actual)}`,
        `expected non-truthy value, got ${formatVal(actual)}`,
        failMsg,
        true,
      );
    },

    toBeFalsy(failMsg?: string): void {
      const pass = !actual;
      check(
        pass,
        "toBeFalsy",
        `expected falsy value, got ${formatVal(actual)}`,
        `expected non-falsy value, got ${formatVal(actual)}`,
        failMsg,
        false,
      );
    },

    toContain(expected: unknown, failMsg?: string): void {
      let pass = false;
      if (typeof actual === "string") {
        pass = actual.includes(String(expected));
      } else if (Array.isArray(actual)) {
        pass = actual.some((item) => deepEqual(item, expected));
      }
      check(
        pass,
        "toContain",
        `expected ${formatVal(actual)} to contain ${formatVal(expected)}`,
        `expected ${formatVal(actual)} not to contain ${formatVal(expected)}`,
        failMsg,
        expected,
      );
    },

    toMatch(expected: RegExp | string, failMsg?: string): void {
      const re = typeof expected === "string" ? new RegExp(expected) : expected;
      const pass = typeof actual === "string" && re.test(actual);
      check(
        pass,
        "toMatch",
        `expected ${formatVal(actual)} to match ${re.toString()}`,
        `expected ${formatVal(actual)} not to match ${re.toString()}`,
        failMsg,
        expected,
      );
    },
  };
}

export function expect(actual: unknown): ExpectMatchers {
  return buildMatchers(actual, false);
}

export function assert(condition: unknown, failMsg?: string): asserts condition {
  if (!condition) {
    throw new AssertionError({
      matcher: "assert",
      detail: `expected truthy condition, got ${formatVal(condition)}`,
      customMessage: failMsg,
      expected: true,
      actual: condition,
    });
  }
}
