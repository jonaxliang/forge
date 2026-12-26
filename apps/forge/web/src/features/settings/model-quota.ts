import type { LocalCliQuotaCredits, LocalCliQuotaWindow } from "@forge/sdk";

const PLAN_LABELS: Record<string, string> = {
  free: "Free",
  go: "Go",
  plus: "Plus",
  pro: "Pro",
  prolite: "Pro Lite",
  promax: "Pro Max",
  team: "Team",
  business: "Business",
  enterprise: "Enterprise",
  edu: "Edu",
  edu_plus: "Edu Plus",
  edu_pro: "Edu Pro",
  sci: "Sci",
  sci_plus: "Sci Plus",
  self_serve_business_prolite: "Business Pro Lite",
  self_serve_business_usage_based: "Business",
  enterprise_cbp_automation: "Enterprise",
  enterprise_cbp_usage_based: "Enterprise"
};

export function formatPlanLabel(planType: string | null | undefined): string {
  const normalized = (planType ?? "").trim().toLowerCase();
  if (!normalized) return "";
  if (PLAN_LABELS[normalized]) return PLAN_LABELS[normalized];
  return normalized
    .split(/[_\-\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function formatQuotaGroupLabel(group: string | null | undefined): string {
  const trimmed = (group ?? "").trim();
  if (!trimmed) return "";
  const lower = trimmed.toLowerCase();
  if (lower === "gemini models") return "Gemini";
  if (lower === "claude and gpt models") return "Claude/GPT";
  return trimmed.replace(/\s+models$/i, "");
}

export function groupQuotaWindows(
  windows: LocalCliQuotaWindow[]
): Array<{ group: string | null; windows: LocalCliQuotaWindow[] }> {
  const groups: Array<{ group: string | null; windows: LocalCliQuotaWindow[] }> = [];
  const byKey = new Map<string, { group: string | null; windows: LocalCliQuotaWindow[] }>();
  for (const win of windows) {
    const group = win.group?.trim() || null;
    const key = group ?? "__default__";
    let bucket = byKey.get(key);
    if (!bucket) {
      bucket = { group, windows: [] };
      byKey.set(key, bucket);
      groups.push(bucket);
    }
    bucket.windows.push(win);
  }
  return groups;
}

export function formatQuotaWindowLabel(
  windowDurationMins: number | null,
  isZh: boolean,
  compact = false
): string {
  if (windowDurationMins == null || windowDurationMins <= 0) {
    return isZh ? "额度" : "Quota";
  }
  if (windowDurationMins >= 1440) {
    const days = Math.round(windowDurationMins / 1440);
    if (days === 7) return isZh ? (compact ? "周" : "周额度") : compact ? "7d" : "Weekly";
    if (days === 1) return isZh ? (compact ? "日" : "日额度") : compact ? "1d" : "Daily";
    return isZh ? `${days}天` : `${days}d`;
  }
  if (windowDurationMins >= 60) {
    const hours = Math.round(windowDurationMins / 60);
    return `${hours}h`;
  }
  return `${windowDurationMins}m`;
}

export function formatResetCountdown(
  resetsAt: number | null,
  isZh: boolean,
  nowMs = Date.now(),
  compact = false
): string | null {
  if (resetsAt == null || !Number.isFinite(resetsAt)) return null;
  const diffSec = Math.max(0, resetsAt - Math.floor(nowMs / 1000));
  if (diffSec < 60) {
    return isZh ? (compact ? "<1m" : "即将重置") : compact ? "<1m" : "resets soon";
  }
  const totalMins = Math.floor(diffSec / 60);
  const totalHours = Math.floor(totalMins / 60);
  const days = Math.floor(totalHours / 24);
  if (days >= 1) {
    const remHours = totalHours % 24;
    if (compact) {
      return isZh ? `${days}天` : `${days}d`;
    }
    if (isZh) {
      return remHours > 0 ? `${days}天${remHours}小时后重置` : `${days}天后重置`;
    }
    return remHours > 0 ? `resets in ${days}d ${remHours}h` : `resets in ${days}d`;
  }
  if (totalHours >= 1) {
    const remMins = totalMins % 60;
    if (compact) {
      return isZh ? `${totalHours}小时` : `${totalHours}h`;
    }
    if (isZh) {
      return remMins > 0 ? `${totalHours}小时${remMins}分后重置` : `${totalHours}小时后重置`;
    }
    return remMins > 0 ? `resets in ${totalHours}h ${remMins}m` : `resets in ${totalHours}h`;
  }
  if (compact) {
    return `${totalMins}m`;
  }
  return isZh ? `${totalMins}分钟后重置` : `resets in ${totalMins}m`;
}

export function formatResetExactTime(
  resetsAt: number | null,
  isZh: boolean
): string | null {
  if (resetsAt == null || !Number.isFinite(resetsAt)) return null;
  try {
    return new Date(resetsAt * 1000).toLocaleString(isZh ? "zh-CN" : "en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
  } catch {
    return null;
  }
}

export function formatCreditsBalance(
  credits: LocalCliQuotaCredits | null | undefined,
  isZh: boolean
): string | null {
  if (!credits?.hasCredits) return null;
  if (credits.unlimited) {
    return isZh ? "无限 Credits" : "Unlimited credits";
  }
  const raw = credits.balance?.trim();
  if (!raw || raw.includes("--")) return null;
  const num = Number(raw);
  if (Number.isFinite(num)) {
    if (num <= 0) return null;
    const formatted =
      num >= 100
        ? Math.round(num).toLocaleString("en-US")
        : Number(num.toFixed(1)).toLocaleString("en-US");
    return `Credits ${formatted}`;
  }
  return `Credits ${raw}`;
}

export function getQuotaTone(
  remainingPercent: number
): "success" | "warning" | "danger" {
  if (remainingPercent <= 10) return "danger";
  if (remainingPercent <= 30) return "warning";
  return "success";
}
