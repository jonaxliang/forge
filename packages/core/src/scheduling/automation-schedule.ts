import { z } from "zod";

export const automationIntervalUnits = ["minute", "hour", "day"] as const;
export type AutomationIntervalUnit = (typeof automationIntervalUnits)[number];

export type AutomationSchedule =
  | {
      kind: "interval";
      every: number;
      unit: AutomationIntervalUnit;
    }
  | {
      kind: "daily";
      hour: number;
      minute: number;
      timeZone?: string;
    }
  | {
      kind: "weekly";
      days: number[];
      hour: number;
      minute: number;
      timeZone?: string;
    };

export const MAX_AUTOMATION_INTERVAL_MINUTES = 525600;
export const MIN_AUTOMATION_INTERVAL_MINUTES = 5;

const weekdayOrder = [1, 2, 3, 4, 5, 6, 0] as const;

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

const optionalTimeZoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine(isValidTimeZone, "Invalid time zone")
  .optional();

export const automationScheduleSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("interval"),
      every: z.number().int().positive(),
      unit: z.enum(automationIntervalUnits)
    })
    .refine(
      (value) => {
        const minutes = intervalToMinutes(value.every, value.unit);
        return (
          minutes >= MIN_AUTOMATION_INTERVAL_MINUTES &&
          minutes <= MAX_AUTOMATION_INTERVAL_MINUTES
        );
      },
      {
        message: `Interval must be between ${MIN_AUTOMATION_INTERVAL_MINUTES} minutes and 365 days`
      }
    ),
  z.object({
    kind: z.literal("daily"),
    hour: z.number().int().min(0).max(23),
    minute: z.number().int().min(0).max(59),
    timeZone: optionalTimeZoneSchema
  }),
  z.object({
    kind: z.literal("weekly"),
    days: z
      .array(z.number().int().min(0).max(6))
      .min(1)
      .max(7)
      .transform((days) => [...new Set(days)].sort((a, b) => a - b)),
    hour: z.number().int().min(0).max(23),
    minute: z.number().int().min(0).max(59),
    timeZone: optionalTimeZoneSchema
  })
]);

export function intervalToMinutes(
  every: number,
  unit: AutomationIntervalUnit
): number {
  if (unit === "day") return every * 1440;
  if (unit === "hour") return every * 60;
  return every;
}

export function intervalMinutesToSchedule(
  intervalMinutes: number
): Extract<AutomationSchedule, { kind: "interval" }> {
  const safe = Math.min(
    MAX_AUTOMATION_INTERVAL_MINUTES,
    Math.max(MIN_AUTOMATION_INTERVAL_MINUTES, Math.round(intervalMinutes))
  );
  if (safe % 1440 === 0) {
    return { kind: "interval", every: safe / 1440, unit: "day" };
  }
  if (safe % 60 === 0) {
    return { kind: "interval", every: safe / 60, unit: "hour" };
  }
  return { kind: "interval", every: safe, unit: "minute" };
}

export function normalizeAutomationSchedule(config: {
  schedule?: AutomationSchedule;
  intervalMinutes: number;
}): AutomationSchedule {
  if (!config.schedule) {
    return intervalMinutesToSchedule(config.intervalMinutes);
  }
  if (config.schedule.kind === "weekly") {
    return {
      ...config.schedule,
      days: [...new Set(config.schedule.days)].sort((a, b) => a - b)
    };
  }
  return config.schedule;
}

export function automationScheduleIntervalMinutes(
  schedule: AutomationSchedule
): number {
  if (schedule.kind === "interval") {
    return intervalToMinutes(schedule.every, schedule.unit);
  }
  if (schedule.kind === "daily") {
    return 1440;
  }
  return 10080;
}

export function automationSchedulesEqual(
  a: AutomationSchedule,
  b: AutomationSchedule
): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "interval" && b.kind === "interval") {
    return intervalToMinutes(a.every, a.unit) === intervalToMinutes(b.every, b.unit);
  }
  if (a.kind === "daily" && b.kind === "daily") {
    return (
      a.hour === b.hour &&
      a.minute === b.minute &&
      (a.timeZone ?? "") === (b.timeZone ?? "")
    );
  }
  if (a.kind === "weekly" && b.kind === "weekly") {
    const aDays = [...new Set(a.days)].sort((x, y) => x - y);
    const bDays = [...new Set(b.days)].sort((x, y) => x - y);
    return (
      a.hour === b.hour &&
      a.minute === b.minute &&
      (a.timeZone ?? "") === (b.timeZone ?? "") &&
      aDays.length === bDays.length &&
      aDays.every((day, index) => day === bDays[index])
    );
  }
  return false;
}

type WallClockParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

function getWallClockParts(ms: number, timeZone?: string): WallClockParts {
  const date = new Date(ms);
  if (!timeZone) {
    return {
      year: date.getFullYear(),
      month: date.getMonth() + 1,
      day: date.getDate(),
      hour: date.getHours(),
      minute: date.getMinutes(),
      second: date.getSeconds()
    };
  }
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
  });
  const values: Record<string, number> = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== "literal") {
      values[part.type] = Number.parseInt(part.value, 10);
    }
  }
  return {
    year: values.year,
    month: values.month,
    day: values.day,
    hour: values.hour === 24 ? 0 : values.hour,
    minute: values.minute,
    second: values.second
  };
}

function resolveWallClockToEpochMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone?: string
): number {
  if (!timeZone) {
    return new Date(year, month - 1, day, hour, minute, 0, 0).getTime();
  }
  const targetUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  let guess = targetUtc;
  for (let iteration = 0; iteration < 3; iteration += 1) {
    const parts = getWallClockParts(guess, timeZone);
    const actualUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
      0
    );
    const diff = targetUtc - actualUtc;
    if (diff === 0) break;
    guess += diff;
  }
  return guess;
}

export function computeNextAutomationRunAt(
  schedule: AutomationSchedule,
  nowMs = Date.now()
): string {
  if (schedule.kind === "interval") {
    return new Date(
      nowMs + intervalToMinutes(schedule.every, schedule.unit) * 60_000
    ).toISOString();
  }

  const timeZone =
    schedule.timeZone && isValidTimeZone(schedule.timeZone)
      ? schedule.timeZone
      : undefined;
  const nowParts = getWallClockParts(nowMs, timeZone);
  const allowedDays =
    schedule.kind === "weekly" ? new Set(schedule.days) : null;

  for (let dayOffset = 0; dayOffset <= 8; dayOffset += 1) {
    const calendarDate = new Date(
      Date.UTC(nowParts.year, nowParts.month - 1, nowParts.day + dayOffset)
    );
    const weekday = calendarDate.getUTCDay();
    if (allowedDays && !allowedDays.has(weekday)) {
      continue;
    }
    const candidateMs = resolveWallClockToEpochMs(
      calendarDate.getUTCFullYear(),
      calendarDate.getUTCMonth() + 1,
      calendarDate.getUTCDate(),
      schedule.hour,
      schedule.minute,
      timeZone
    );
    if (candidateMs > nowMs) {
      return new Date(candidateMs).toISOString();
    }
  }

  return new Date(nowMs + 86_400_000).toISOString();
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

const zhWeekdays: Record<number, string> = {
  0: "日",
  1: "一",
  2: "二",
  3: "三",
  4: "四",
  5: "五",
  6: "六"
};

const enWeekdays: Record<number, string> = {
  0: "Sun",
  1: "Mon",
  2: "Tue",
  3: "Wed",
  4: "Thu",
  5: "Fri",
  6: "Sat"
};

export function formatAutomationSchedule(
  schedule: AutomationSchedule,
  locale: "zh" | "en"
): string {
  const zh = locale === "zh";
  if (schedule.kind === "interval") {
    if (schedule.unit === "day") {
      return zh
        ? schedule.every === 1
          ? "每 1 天"
          : `每 ${schedule.every} 天`
        : schedule.every === 1
          ? "Every day"
          : `Every ${schedule.every} days`;
    }
    if (schedule.unit === "hour") {
      return zh ? `每 ${schedule.every} 小时` : `Every ${schedule.every} h`;
    }
    return zh ? `每 ${schedule.every} 分钟` : `Every ${schedule.every} min`;
  }

  const clock = `${pad2(schedule.hour)}:${pad2(schedule.minute)}`;
  if (schedule.kind === "daily") {
    return zh ? `每天 ${clock}` : `Daily at ${clock}`;
  }

  const ordered = weekdayOrder.filter((day) => schedule.days.includes(day));
  const key = ordered.join(",");
  if (key === "1,2,3,4,5") {
    return zh ? `工作日 ${clock}` : `Weekdays at ${clock}`;
  }
  if (key === "6,0") {
    return zh ? `周末 ${clock}` : `Weekends at ${clock}`;
  }
  if (ordered.length === 7) {
    return zh ? `每天 ${clock}` : `Daily at ${clock}`;
  }
  if (zh) {
    return `每周${ordered.map((day) => zhWeekdays[day]).join("、")} ${clock}`;
  }
  return `Weekly · ${ordered.map((day) => enWeekdays[day]).join(", ")} at ${clock}`;
}
