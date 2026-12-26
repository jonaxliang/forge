import { describe, expect, it } from "vitest";
import {
  formatCreditsBalance,
  formatPlanLabel,
  formatQuotaGroupLabel,
  formatQuotaWindowLabel,
  formatResetCountdown,
  getQuotaTone,
  groupQuotaWindows
} from "./model-quota";

describe("model quota formatting helpers", () => {
  it("formats subscription plan names and group names cleanly", () => {
    expect(formatPlanLabel("pro")).toBe("Pro");
    expect(formatPlanLabel("plus")).toBe("Plus");
    expect(formatPlanLabel("prolite")).toBe("Pro Lite");
    expect(formatPlanLabel("team")).toBe("Team");
    expect(formatPlanLabel("custom_plan")).toBe("Custom Plan");
    expect(formatPlanLabel(null)).toBe("");
    expect(formatQuotaGroupLabel("Gemini Models")).toBe("Gemini");
    expect(formatQuotaGroupLabel("Claude and GPT models")).toBe("Claude/GPT");
    expect(formatQuotaGroupLabel("Custom Models")).toBe("Custom");
  });

  it("groups windows by model group while preserving order", () => {
    const grouped = groupQuotaWindows([
      { group: "Gemini Models", windowDurationMins: 300, usedPercent: 14, remainingPercent: 86, resetsAt: null },
      { group: "Gemini Models", windowDurationMins: 10080, usedPercent: 9, remainingPercent: 91, resetsAt: null },
      { group: "Claude and GPT models", windowDurationMins: 300, usedPercent: 0, remainingPercent: 100, resetsAt: null }
    ]);
    expect(grouped).toHaveLength(2);
    expect(grouped[0]?.group).toBe("Gemini Models");
    expect(grouped[0]?.windows).toHaveLength(2);
    expect(grouped[1]?.group).toBe("Claude and GPT models");
    expect(grouped[1]?.windows).toHaveLength(1);
  });

  it("formats quota window durations in Chinese and English", () => {
    expect(formatQuotaWindowLabel(300, true)).toBe("5h");
    expect(formatQuotaWindowLabel(300, false)).toBe("5h");
    expect(formatQuotaWindowLabel(10080, true)).toBe("周额度");
    expect(formatQuotaWindowLabel(10080, true, true)).toBe("周");
    expect(formatQuotaWindowLabel(10080, false)).toBe("Weekly");
    expect(formatQuotaWindowLabel(10080, false, true)).toBe("7d");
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
    expect(formatResetCountdown(nowSec + (3 * 3600 + 20 * 60), false, now, true)).toBe("3h");
    expect(formatResetCountdown(nowSec + (6 * 86400 + 2 * 3600), true, now)).toBe("6天2小时后重置");
    expect(formatResetCountdown(nowSec + (6 * 86400 + 2 * 3600), true, now, true)).toBe("6天");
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
