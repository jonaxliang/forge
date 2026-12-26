import { describe, expect, it } from "vitest";
import {
  formatCreditsBalance,
  formatPlanLabel,
  formatQuotaWindowLabel,
  formatResetCountdown,
  getQuotaTone
} from "./model-quota";

describe("model quota formatting helpers", () => {
  it("formats subscription plan names cleanly", () => {
    expect(formatPlanLabel("pro")).toBe("Pro");
    expect(formatPlanLabel("plus")).toBe("Plus");
    expect(formatPlanLabel("prolite")).toBe("Pro Lite");
    expect(formatPlanLabel("team")).toBe("Team");
    expect(formatPlanLabel("custom_plan")).toBe("Custom Plan");
  });

  it("formats quota window durations in Chinese and English", () => {
    expect(formatQuotaWindowLabel(300, true)).toBe("5h");
    expect(formatQuotaWindowLabel(300, false)).toBe("5h");
    expect(formatQuotaWindowLabel(10080, true)).toBe("周额度");
    expect(formatQuotaWindowLabel(10080, false)).toBe("Weekly");
    expect(formatQuotaWindowLabel(1440, true)).toBe("日额度");
    expect(formatQuotaWindowLabel(null, false)).toBe("Quota");
  });

  it("formats reset countdowns relative to current time", () => {
    const now = Date.UTC(2026, 11, 26, 0, 0, 0);
    const nowSec = Math.floor(now / 1000);
    expect(formatResetCountdown(nowSec + 30, true, now)).toBe("即将重置");
    expect(formatResetCountdown(nowSec + 30, false, now)).toBe("resets soon");
    expect(formatResetCountdown(nowSec + 45 * 60, true, now)).toBe("45分钟后重置");
    expect(formatResetCountdown(nowSec + (3 * 3600 + 20 * 60), false, now)).toBe("resets in 3h 20m");
    expect(formatResetCountdown(nowSec + (6 * 86400 + 2 * 3600), true, now)).toBe("6天2小时后重置");
  });

  it("formats credits balance and semantic tones", () => {
    expect(
      formatCreditsBalance({ hasCredits: true, unlimited: false, balance: "25795.8484300000" }, true)
    ).toBe("Credits 25,796");
    expect(
      formatCreditsBalance({ hasCredits: true, unlimited: true, balance: null }, true)
    ).toBe("无限 Credits");
    expect(
      formatCreditsBalance({ hasCredits: true, unlimited: false, balance: "$--" }, false)
    ).toBeNull();
    expect(getQuotaTone(98)).toBe("success");
    expect(getQuotaTone(25)).toBe("warning");
    expect(getQuotaTone(8)).toBe("danger");
  });
});
