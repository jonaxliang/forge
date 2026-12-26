import { useEffect, useMemo, useState } from "react";
import {
  computeNextAutomationRunAt,
  intervalToMinutes,
  MAX_AUTOMATION_INTERVAL_MINUTES,
  MIN_AUTOMATION_INTERVAL_MINUTES,
  type AutomationIntervalUnit,
  type AutomationSchedule
} from "@forge/core";
import { ForgeButton, ForgeInput, ForgeSelect, SegmentedControl } from "@forge/ui";
import type { Locale } from "../../i18n";

type Props = {
  schedule: AutomationSchedule;
  locale: Locale;
  onChange: (next: AutomationSchedule) => void;
  onValidChange?: (valid: boolean) => void;
};

type IntervalPreset = {
  every: number;
  unit: AutomationIntervalUnit;
  zh: string;
  en: string;
};

const INTERVAL_PRESETS: readonly IntervalPreset[] = [
  { every: 15, unit: "minute", zh: "15 分钟", en: "15 min" },
  { every: 30, unit: "minute", zh: "30 分钟", en: "30 min" },
  { every: 1, unit: "hour", zh: "1 小时", en: "1 h" },
  { every: 6, unit: "hour", zh: "6 小时", en: "6 h" },
  { every: 12, unit: "hour", zh: "12 小时", en: "12 h" },
  { every: 1, unit: "day", zh: "24 小时", en: "24 h" }
];

const QUICK_TIMES = [
  { hour: 9, minute: 0, label: "09:00" },
  { hour: 12, minute: 0, label: "12:00" },
  { hour: 18, minute: 0, label: "18:00" },
  { hour: 21, minute: 0, label: "21:00" }
] as const;

const WEEKDAYS = [
  { value: 1, zh: "一", en: "Mon", zhFull: "周一", enFull: "Monday" },
  { value: 2, zh: "二", en: "Tue", zhFull: "周二", enFull: "Tuesday" },
  { value: 3, zh: "三", en: "Wed", zhFull: "周三", enFull: "Wednesday" },
  { value: 4, zh: "四", en: "Thu", zhFull: "周四", enFull: "Thursday" },
  { value: 5, zh: "五", en: "Fri", zhFull: "周五", enFull: "Friday" },
  { value: 6, zh: "六", en: "Sat", zhFull: "周六", enFull: "Saturday" },
  { value: 0, zh: "日", en: "Sun", zhFull: "周日", enFull: "Sunday" }
] as const;

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const MINUTES = Array.from({ length: 60 }, (_, minute) => minute);

export function getBrowserTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function maxForUnit(unit: AutomationIntervalUnit): number {
  if (unit === "day") return Math.floor(MAX_AUTOMATION_INTERVAL_MINUTES / 1440);
  if (unit === "hour") return Math.floor(MAX_AUTOMATION_INTERVAL_MINUTES / 60);
  return MAX_AUTOMATION_INTERVAL_MINUTES;
}

function minForUnit(unit: AutomationIntervalUnit): number {
  return unit === "minute" ? MIN_AUTOMATION_INTERVAL_MINUTES : 1;
}

function formatFriendlyNextRun(iso: string, locale: Locale, timeZone?: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const zh = locale === "zh";
  const now = new Date();
  const options: Intl.DateTimeFormatOptions = timeZone ? { timeZone } : {};
  const dayKey = (d: Date) =>
    new Intl.DateTimeFormat("en-CA", {
      ...options,
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(d);
  const clock = new Intl.DateTimeFormat(zh ? "zh-CN" : "en-US", {
    ...options,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).format(date);

  const todayKey = dayKey(now);
  const tomorrowKey = dayKey(new Date(now.getTime() + 86_400_000));
  const targetKey = dayKey(date);

  if (targetKey === todayKey) {
    return zh ? `今天 ${clock}` : `Today at ${clock}`;
  }
  if (targetKey === tomorrowKey) {
    return zh ? `明天 ${clock}` : `Tomorrow at ${clock}`;
  }
  const datePart = new Intl.DateTimeFormat(zh ? "zh-CN" : "en-US", {
    ...options,
    month: "short",
    day: "numeric",
    weekday: "short"
  }).format(date);
  return zh ? `${datePart} ${clock}` : `${datePart} at ${clock}`;
}

export function AutomationSchedulePicker({
  schedule,
  locale,
  onChange,
  onValidChange
}: Props) {
  const zh = locale === "zh";
  const localTimeZone = useMemo(() => getBrowserTimeZone(), []);
  const [rawEvery, setRawEvery] = useState(() =>
    schedule.kind === "interval" ? String(schedule.every) : "6"
  );
  const [lastInterval, setLastInterval] = useState<
    Extract<AutomationSchedule, { kind: "interval" }>
  >(() =>
    schedule.kind === "interval"
      ? schedule
      : { kind: "interval", every: 6, unit: "hour" }
  );
  const [lastClock, setLastClock] = useState<{ hour: number; minute: number }>(() =>
    schedule.kind === "interval"
      ? { hour: 9, minute: 0 }
      : { hour: schedule.hour, minute: schedule.minute }
  );
  const [lastDays, setLastDays] = useState<number[]>(() =>
    schedule.kind === "weekly" ? schedule.days : [1, 2, 3, 4, 5]
  );

  useEffect(() => {
    if (schedule.kind === "interval") {
      setLastInterval(schedule);
      setRawEvery(String(schedule.every));
    } else {
      setLastClock({ hour: schedule.hour, minute: schedule.minute });
      if (schedule.kind === "weekly") {
        setLastDays(schedule.days);
      }
    }
  }, [schedule]);

  const intervalValidationError = useMemo(() => {
    if (schedule.kind !== "interval") return "";
    const trimmed = rawEvery.trim();
    if (!trimmed) {
      return zh ? "请输入执行间隔" : "Enter an interval";
    }
    const parsed = Number(trimmed);
    if (!Number.isInteger(parsed)) {
      return zh ? "请输入整数" : "Enter a whole number";
    }
    const min = minForUnit(schedule.unit);
    const max = maxForUnit(schedule.unit);
    if (parsed < min) {
      return zh
        ? schedule.unit === "minute"
          ? "最少 5 分钟"
          : "至少为 1"
        : schedule.unit === "minute"
          ? "Minimum 5 minutes"
          : "Minimum 1";
    }
    if (parsed > max) {
      return zh ? "间隔不能超过 365 天" : "Maximum 365 days";
    }
    return "";
  }, [rawEvery, schedule, zh]);

  const isValid = !intervalValidationError;

  useEffect(() => {
    onValidChange?.(isValid);
  }, [isValid, onValidChange]);

  const previewTimeZone =
    schedule.kind === "interval" ? localTimeZone : (schedule.timeZone ?? localTimeZone);

  const nextRunText = useMemo(() => {
    if (!isValid) return "";
    const nextIso = computeNextAutomationRunAt(schedule);
    return formatFriendlyNextRun(nextIso, locale, previewTimeZone);
  }, [isValid, schedule, locale, previewTimeZone]);

  function handleKindChange(kind: AutomationSchedule["kind"]) {
    if (kind === schedule.kind) return;
    if (kind === "interval") {
      onChange(lastInterval);
      return;
    }
    const tz =
      (schedule.kind !== "interval" ? schedule.timeZone : undefined) ?? localTimeZone;
    if (kind === "daily") {
      onChange({
        kind: "daily",
        hour: lastClock.hour,
        minute: lastClock.minute,
        ...(tz ? { timeZone: tz } : {})
      });
      return;
    }
    onChange({
      kind: "weekly",
      days: lastDays.length ? lastDays : [1, 2, 3, 4, 5],
      hour: lastClock.hour,
      minute: lastClock.minute,
      ...(tz ? { timeZone: tz } : {})
    });
  }

  function handleIntervalInput(nextRaw: string) {
    setRawEvery(nextRaw);
    if (schedule.kind !== "interval") return;
    const trimmed = nextRaw.trim();
    if (!trimmed) return;
    const parsed = Number(trimmed);
    const min = minForUnit(schedule.unit);
    const max = maxForUnit(schedule.unit);
    if (Number.isInteger(parsed) && parsed >= min && parsed <= max) {
      onChange({ kind: "interval", every: parsed, unit: schedule.unit });
    }
  }

  function handleUnitChange(unit: AutomationIntervalUnit) {
    if (schedule.kind !== "interval") return;
    const parsed = Number.parseInt(rawEvery, 10);
    const base = Number.isInteger(parsed) && parsed > 0 ? parsed : schedule.every;
    const clamped = Math.min(maxForUnit(unit), Math.max(minForUnit(unit), base));
    setRawEvery(String(clamped));
    onChange({ kind: "interval", every: clamped, unit });
  }

  function handleTimeChange(hour: number, minute: number) {
    if (schedule.kind === "interval") return;
    onChange({ ...schedule, hour, minute });
  }

  function toggleWeekday(day: number) {
    if (schedule.kind !== "weekly") return;
    const exists = schedule.days.includes(day);
    if (exists && schedule.days.length <= 1) return;
    const nextDays = exists
      ? schedule.days.filter((item) => item !== day)
      : [...schedule.days, day].sort((a, b) => a - b);
    onChange({ ...schedule, days: nextDays });
  }

  function setWeekdayPreset(days: number[]) {
    if (schedule.kind !== "weekly") return;
    onChange({ ...schedule, days: [...days].sort((a, b) => a - b) });
  }

  const currentIntervalMinutes =
    schedule.kind === "interval"
      ? intervalToMinutes(schedule.every, schedule.unit)
      : null;

  const isWeekdaysSelected =
    schedule.kind === "weekly" &&
    schedule.days.length === 5 &&
    [1, 2, 3, 4, 5].every((d) => schedule.days.includes(d));
  const isWeekendsSelected =
    schedule.kind === "weekly" &&
    schedule.days.length === 2 &&
    [0, 6].every((d) => schedule.days.includes(d));

  return (
    <div className="automation-schedule-picker">
      <SegmentedControl
        aria-label={zh ? "调度方式" : "Schedule frequency"}
        onChange={handleKindChange}
        options={[
          { value: "interval", label: zh ? "按间隔" : "Interval" },
          { value: "daily", label: zh ? "每天" : "Daily" },
          { value: "weekly", label: zh ? "每周" : "Weekly" }
        ]}
        size="sm"
        tone="ember"
        value={schedule.kind}
      />

      {schedule.kind === "interval" ? (
        <div className="automation-schedule-panel">
          <div className="automation-chip-group" role="group" aria-label={zh ? "常用间隔" : "Quick intervals"}>
            {INTERVAL_PRESETS.map((preset) => {
              const presetMinutes = intervalToMinutes(preset.every, preset.unit);
              const active = isValid && currentIntervalMinutes === presetMinutes;
              return (
                <ForgeButton
                  aria-pressed={active}
                  className={`automation-chip${active ? " is-selected" : ""}`}
                  key={`${preset.every}-${preset.unit}`}
                  onClick={() => {
                    setRawEvery(String(preset.every));
                    onChange({ kind: "interval", every: preset.every, unit: preset.unit });
                  }}
                  variant="custom"
                >
                  {zh ? preset.zh : preset.en}
                </ForgeButton>
              );
            })}
          </div>

          <div className="automation-interval-custom">
            <span className="automation-inline-label">{zh ? "每隔" : "Every"}</span>
            <ForgeInput
              aria-invalid={Boolean(intervalValidationError) || undefined}
              aria-label={zh ? "执行间隔数值" : "Interval amount"}
              className="automation-interval-number"
              inputMode="numeric"
              max={maxForUnit(schedule.unit)}
              min={minForUnit(schedule.unit)}
              onChange={(event) => handleIntervalInput(event.target.value)}
              step={1}
              type="number"
              value={rawEvery}
            />
            <ForgeSelect
              aria-label={zh ? "时间单位" : "Interval unit"}
              className="automation-interval-unit"
              onChange={(event) =>
                handleUnitChange(event.target.value as AutomationIntervalUnit)
              }
              value={schedule.unit}
            >
              <option value="minute">{zh ? "分钟" : "Minutes"}</option>
              <option value="hour">{zh ? "小时" : "Hours"}</option>
              <option value="day">{zh ? "天" : "Days"}</option>
            </ForgeSelect>
            {intervalValidationError ? (
              <span className="automation-field-error" role="alert">
                {intervalValidationError}
              </span>
            ) : (
              <span className="automation-inline-hint">
                {zh ? "最少 5 分钟" : "Min 5 min"}
              </span>
            )}
          </div>
        </div>
      ) : (
        <div className="automation-schedule-panel">
          {schedule.kind === "weekly" ? (
            <div className="automation-weekdays-block">
              <div className="automation-weekdays-row">
                <div
                  aria-label={zh ? "执行星期" : "Days of week"}
                  className="automation-weekdays-grid"
                  role="group"
                >
                  {WEEKDAYS.map((day) => {
                    const active = schedule.days.includes(day.value);
                    return (
                      <ForgeButton
                        aria-label={zh ? day.zhFull : day.enFull}
                        aria-pressed={active}
                        className={`automation-day-pill${active ? " is-selected" : ""}`}
                        key={day.value}
                        onClick={() => toggleWeekday(day.value)}
                        variant="custom"
                      >
                        {zh ? day.zh : day.en}
                      </ForgeButton>
                    );
                  })}
                </div>
                <div className="automation-weekdays-shortcuts">
                  <ForgeButton
                    aria-pressed={isWeekdaysSelected}
                    className={`automation-chip automation-chip--subtle${
                      isWeekdaysSelected ? " is-selected" : ""
                    }`}
                    onClick={() => setWeekdayPreset([1, 2, 3, 4, 5])}
                    variant="custom"
                  >
                    {zh ? "工作日" : "Weekdays"}
                  </ForgeButton>
                  <ForgeButton
                    aria-pressed={isWeekendsSelected}
                    className={`automation-chip automation-chip--subtle${
                      isWeekendsSelected ? " is-selected" : ""
                    }`}
                    onClick={() => setWeekdayPreset([0, 6])}
                    variant="custom"
                  >
                    {zh ? "周末" : "Weekends"}
                  </ForgeButton>
                </div>
              </div>
            </div>
          ) : null}

          <div className="automation-time-row">
            <div className="automation-clock-group">
              <span className="automation-inline-label">
                {zh ? "执行时刻" : "Run at"}
              </span>
              <div className="automation-clock-picker">
                <ForgeSelect
                  aria-label={zh ? "小时" : "Hour"}
                  className="automation-clock-select"
                  onChange={(event) =>
                    handleTimeChange(Number(event.target.value), schedule.minute)
                  }
                  value={String(schedule.hour)}
                >
                  {HOURS.map((hour) => (
                    <option key={hour} value={String(hour)}>
                      {pad2(hour)}
                    </option>
                  ))}
                </ForgeSelect>
                <span aria-hidden="true" className="automation-clock-sep">
                  :
                </span>
                <ForgeSelect
                  aria-label={zh ? "分钟" : "Minute"}
                  className="automation-clock-select"
                  onChange={(event) =>
                    handleTimeChange(schedule.hour, Number(event.target.value))
                  }
                  value={String(schedule.minute)}
                >
                  {MINUTES.map((minute) => (
                    <option key={minute} value={String(minute)}>
                      {pad2(minute)}
                    </option>
                  ))}
                </ForgeSelect>
              </div>
            </div>

            <div
              aria-label={zh ? "常用时刻" : "Quick times"}
              className="automation-chip-group"
              role="group"
            >
              {QUICK_TIMES.map((preset) => {
                const active =
                  schedule.hour === preset.hour && schedule.minute === preset.minute;
                return (
                  <ForgeButton
                    aria-pressed={active}
                    className={`automation-chip automation-chip--time${
                      active ? " is-selected" : ""
                    }`}
                    key={preset.label}
                    onClick={() => handleTimeChange(preset.hour, preset.minute)}
                    variant="custom"
                  >
                    {preset.label}
                  </ForgeButton>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <div className="automation-schedule-preview">
        <div className="automation-schedule-preview-main">
          <span className="automation-schedule-preview-label">
            {zh ? "下次预计执行" : "Next run"}
          </span>
          <strong>
            {nextRunText || (zh ? "请先填写有效时间" : "Enter a valid schedule")}
          </strong>
          {schedule.kind !== "interval" && previewTimeZone ? (
            <span className="automation-timezone-tag">{previewTimeZone}</span>
          ) : null}
        </div>
        <small>
          {zh
            ? "需保持 Forge 服务运行；服务恢复后，漏掉的周期会合并补跑一次。"
            : "Keep Forge running. Missed cycles combine into one catch-up run."}
        </small>
      </div>
    </div>
  );
}
