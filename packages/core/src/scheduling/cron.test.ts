import { describe, expect, it } from "vitest";
import { isValidCronExpression, matchesCronExpression } from "../index.js";

describe("cron matcher", () => {
  it("validates and matches 5-field cron expressions", () => {
    expect(isValidCronExpression("*/15 9-17 * * 1-5")).toBe(true);
    expect(isValidCronExpression("invalid cron")).toBe(false);
    expect(isValidCronExpression("60 * * * *")).toBe(false);

    // 2026-12-16 is a Wednesday (day 3)
    const wedMorning = new Date(2026, 11, 16, 9, 30, 0);
    expect(matchesCronExpression("*/15 9-17 * * 1-5", wedMorning)).toBe(true);
    expect(matchesCronExpression("0 10 * * *", wedMorning)).toBe(false);
  });
});
