import type { LocalCliQuotaCredits } from "@forge/sdk";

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

export function formatPlanLabel(planType: string): string {
  const normalized = planType.trim().toLowerCase();
  if (!normalized) return "";
  if (PLAN_LABELS[normalized]) return PLAN_LABELS[normalized];
  return normalized
    .split(/[_\-\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function formatQuotaWindowLabel(
  windowDurationMins: number | null,
  isZh: boolean
): string {
  if (windowDurationMins == null || windowDurationMins <= 0) {
    return isZh ? "额度" : "Quota";
  }
  if (windowDurationMins >= 1440) {
    const days = Math.round(windowDurationMins / 1440);
    if (days === 7) return isZh ? "周额度" : "Weekly";
    if (days === 1) return isZh ? "日额度" : "Daily";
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
  nowMs = Date.now()
): string | null {
  if (resetsAt == null || !Number.isFinite(resetsAt)) return null;
  const diffSec = Math.max(0, resetsAt - Math.floor(nowMs / 1000));
  if (diffSec < 60) {
    return isZh ? "即将重置" : "resets soon";
  }
  const totalMins = Math.floor(diffSec / 60);
  const totalHours = Math.floor(totalMins / 60);
  const days = Math.floor(totalHours / 24);
  if (days >= 1) {
    const remHours = totalHours % 24;
    if (isZh) {
      return remHours > 0 ? `${days}天${remHours}小时后重置` : `${days}天后重置`;
    }
    return remHours > 0 ? `resets in ${days}d ${remHours}h` : `resets in ${days}d`;
  }
  if (totalHours >= 1) {
    const remMins = totalMins % 60;
    if (isZh) {
      return remMins > 0 ? `${totalHours}小时${remMins}分后重置` : `${totalHours}小时后重置`;
    }
    return remMins > 0 ? `resets in ${totalHours}h ${remMins}m` : `resets in ${totalHours}h`;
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
