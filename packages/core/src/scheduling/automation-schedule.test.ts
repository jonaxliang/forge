import { describe, expect, it } from "vitest";
import {
  automationScheduleIntervalMinutes,
  automationScheduleSchema,
  automationSchedulesEqual,
  computeNextAutomationRunAt,
  formatAutomationSchedule,
  normalizeAutomationSchedule
} from "./automation-schedule.js";

describe("automation schedule", () => {
  it("validates interval bounds across units and rejects invalid ranges", () => {
    expect(
      automationScheduleSchema.safeParse({ kind: "interval", every: 5, unit: "minute" }).success
    ).toBe(true);
    expect(
      automationScheduleSchema.safeParse({ kind: "interval", every: 4, unit: "minute" }).success
    ).toBe(false);
    expect(
      automationScheduleSchema.safeParse({ kind: "interval", every: 366, unit: "day" }).success
    ).toBe(false);
    expect(
      automationScheduleSchema.safeParse({
        kind: "weekly",
        days: [5, 1, 5],
        hour: 9,
        minute: 30,
        timeZone: "Asia/Shanghai"
      })
    ).toMatchObject({
      success: true,
      data: { kind: "weekly", days: [1, 5], hour: 9, minute: 30, timeZone: "Asia/Shanghai" }
    });
    expect(
      automationScheduleSchema.safeParse({
        kind: "daily",
        hour: 9,
        minute: 0,
        timeZone: "Invalid/Zone"
      }).success
    ).toBe(false);
  });

  it("normalizes legacy intervalMinutes into the cleanest unit", () => {
    expect(normalizeAutomationSchedule({ intervalMinutes: 30 })).toEqual({
      kind: "interval",
      every: 30,
      unit: "minute"
    });
    expect(normalizeAutomationSchedule({ intervalMinutes: 360 })).toEqual({
      kind: "interval",
      every: 6,
      unit: "hour"
    });
    expect(normalizeAutomationSchedule({ intervalMinutes: 2880 })).toEqual({
      kind: "interval",
      every: 2,
      unit: "day"
    });
    expect(
      automationScheduleIntervalMinutes({ kind: "interval", every: 2, unit: "day" })
    ).toBe(2880);
  });

  it("computes next run times accurately for interval, daily, and weekly schedules in a timezone", () => {
    // 2026-04-06 is Monday. 00:30 UTC = 08:30 Asia/Shanghai
    const mondayMorning = Date.parse("2026-04-06T00:30:00.000Z");

    expect(
      computeNextAutomationRunAt({ kind: "interval", every: 6, unit: "hour" }, mondayMorning)
    ).toBe("2026-04-06T06:30:00.000Z");

    // Daily 09:00 Asia/Shanghai -> same day 01:00 UTC
    expect(
      computeNextAutomationRunAt(
        { kind: "daily", hour: 9, minute: 0, timeZone: "Asia/Shanghai" },
        mondayMorning
      )
    ).toBe("2026-04-06T01:00:00.000Z");

    // Exactly at 09:00 Asia/Shanghai -> advances to next day 09:00 Asia/Shanghai
    expect(
      computeNextAutomationRunAt(
        { kind: "daily", hour: 9, minute: 0, timeZone: "Asia/Shanghai" },
        Date.parse("2026-04-06T01:00:00.000Z")
      )
    ).toBe("2026-04-07T01:00:00.000Z");

    // Weekly on Wed (3) and Fri (5) at 09:30 Asia/Shanghai -> Wed 2026-04-08 01:30 UTC
    expect(
      computeNextAutomationRunAt(
        { kind: "weekly", days: [3, 5], hour: 9, minute: 30, timeZone: "Asia/Shanghai" },
        mondayMorning
      )
    ).toBe("2026-04-08T01:30:00.000Z");
  });

  it("compares schedules and formats human-readable labels in zh and en", () => {
    expect(
      automationSchedulesEqual(
        { kind: "interval", every: 60, unit: "minute" },
        { kind: "interval", every: 1, unit: "hour" }
      )
    ).toBe(true);
    expect(
      automationSchedulesEqual(
        { kind: "weekly", days: [5, 1], hour: 9, minute: 0 },
        { kind: "weekly", days: [1, 5], hour: 9, minute: 0 }
      )
    ).toBe(true);
    expect(
      formatAutomationSchedule({ kind: "weekly", days: [1, 2, 3, 4, 5], hour: 9, minute: 0 }, "zh")
    ).toBe("工作日 09:00");
    expect(
      formatAutomationSchedule({ kind: "weekly", days: [1, 2, 3, 4, 5], hour: 9, minute: 0 }, "en")
    ).toBe("Weekdays at 09:00");
    expect(
      formatAutomationSchedule({ kind: "weekly", days: [0, 1, 3], hour: 18, minute: 5 }, "zh")
    ).toBe("每周一、三、日 18:05");
    expect(
      formatAutomationSchedule({ kind: "daily", hour: 9, minute: 30 }, "zh")
    ).toBe("每天 09:30");
  });
});
