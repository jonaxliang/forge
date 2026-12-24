import { describe, expect, it } from "vitest";
import { diagnoseFailure } from "./repair.js";

describe("diagnoseFailure", () => {
  it("normalizes ANSI colors, timestamps, and durations into the same failure fingerprint", () => {
    const first = diagnoseFailure("\u001b[31mFAIL\u001b[0m src/math.test.ts at 21:03:10 (1.42s)\nExpected 1, received 2");
    const second = diagnoseFailure("FAIL src/math.test.ts at 21:04:55 (850ms)\nExpected 1, received 2");

    expect(first.cause).toBe("test");
    expect(second.cause).toBe("test");
    expect(first.fingerprint).toBe(second.fingerprint);
    expect(first.stop).toBe(false);
  });

  it("stops immediately on permission or missing command failures", () => {
    expect(diagnoseFailure("EACCES: permission denied").stop).toBe(true);
    expect(diagnoseFailure("sh: vitest: command not found").stop).toBe(true);
  });
});
