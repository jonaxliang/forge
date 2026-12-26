import type { LocalCliPresetId, LocalCliQuota, LocalCliQuotaMap } from "@forge/sdk";
import { ForgeButton, IconButton } from "@forge/ui";
import {
  formatCreditsBalance,
  formatPlanLabel,
  formatQuotaGroupLabel,
  formatQuotaWindowLabel,
  formatResetCountdown,
  groupQuotaWindows
} from "../settings";
import { ModelLogo } from "../../shared/components/ModelLogo";
import { WorkspaceIcon } from "../../shared/components/WorkspaceIcon";
import type { ModelChoice } from "./task-models";

function quotaTone(remainingPercent: number): "ok" | "warning" | "danger" {
  if (remainingPercent <= 10) return "danger";
  if (remainingPercent <= 25) return "warning";
  return "ok";
}

function buildQuotaHint(choice: ModelChoice, quota: LocalCliQuota | undefined, isZh: boolean): string {
  const switchTip = isZh ? "点击一键切换为当前执行工具" : "Click to switch to this CLI";
  if (!quota || quota.windows.length === 0) {
    return `${choice.label} · ${switchTip}`;
  }
  const parts: string[] = [];
  const plan = formatPlanLabel(quota.planType);
  parts.push(plan ? `${choice.label} (${plan})` : choice.label);
  const groups = groupQuotaWindows(quota.windows);
  for (const entry of groups) {
    const groupPrefix = entry.group ? `${formatQuotaGroupLabel(entry.group)} ` : "";
    const windowsText = entry.windows
      .map((win) => {
        const label = formatQuotaWindowLabel(win.windowDurationMins, isZh, true);
        const pct = `${Math.round(win.remainingPercent)}%`;
        const reset = formatResetCountdown(win.resetsAt, isZh, Date.now(), true);
        return reset ? `${label} ${pct} (${reset})` : `${label} ${pct}`;
      })
      .join(" · ");
    parts.push(`${groupPrefix}${windowsText}`);
  }
  const credits = formatCreditsBalance(quota.credits, isZh);
  if (credits) parts.push(credits);
  parts.push(switchTip);
  return parts.join(" · ");
}

function summarizeWindows(quota: LocalCliQuota, isZh: boolean): Array<{
  key: string;
  label: string;
  remaining: number;
  reset: string | null;
}> {
  const groups = groupQuotaWindows(quota.windows);
  const hasGroups = groups.some((entry) => Boolean(entry.group));
  if (hasGroups) {
    return groups.map((entry, idx) => {
      const tightest = entry.windows.reduce((min, win) =>
        win.remainingPercent < min.remainingPercent ? win : min
      );
      return {
        key: `${entry.group ?? "g"}-${idx}`,
        label: formatQuotaGroupLabel(entry.group) || formatQuotaWindowLabel(tightest.windowDurationMins, isZh, true),
        remaining: Math.max(0, Math.min(100, Math.round(tightest.remainingPercent))),
        reset: formatResetCountdown(tightest.resetsAt, isZh, Date.now(), true)
      };
    });
  }
  return quota.windows.slice(0, 2).map((win, idx) => ({
    key: `w-${win.windowDurationMins ?? idx}-${idx}`,
    label: formatQuotaWindowLabel(win.windowDurationMins, isZh, true),
    remaining: Math.max(0, Math.min(100, Math.round(win.remainingPercent))),
    reset: formatResetCountdown(win.resetsAt, isZh, Date.now(), true)
  }));
}

export function TaskQuotaDock({
  modelChoices,
  selectedModelIds,
  quotas,
  refreshing,
  isZh,
  onQuickSelect,
  onRefresh
}: {
  modelChoices: ModelChoice[];
  selectedModelIds: string[];
  quotas?: LocalCliQuotaMap;
  refreshing?: boolean;
  isZh: boolean;
  onQuickSelect: (choiceId: string) => void;
  onRefresh?: () => void;
}) {
  const configuredClis = modelChoices.filter(
    (choice) => Boolean(choice.modelConfigId) && choice.executorType === "local-cli" && choice.ready
  );
  const hasAnyQuota = configuredClis.some(
    (choice) => Boolean(choice.localCliPreset && quotas?.[choice.localCliPreset as LocalCliPresetId])
  );
  const supportsQuotaRefresh = configuredClis.some(
    (choice) => choice.localCliPreset === "codex" || choice.localCliPreset === "agy"
  );

  if (configuredClis.length < 2 && !hasAnyQuota) {
    return null;
  }

  const primarySelectedId = selectedModelIds.length === 1 ? selectedModelIds[0] : null;

  return (
    <div className="sidebar-cli-dock" data-testid="sidebar-cli-dock" aria-label={isZh ? "本机工具与额度" : "Local CLIs and quotas"}>
      <div className="sidebar-cli-dock-head">
        <span>{isZh ? "本机工具" : "Local CLIs"}</span>
        {supportsQuotaRefresh && onRefresh ? (
          <IconButton
            size="sm"
            className={`sidebar-cli-refresh${refreshing ? " is-spinning" : ""}`}
            aria-label={isZh ? "刷新 CLI 额度" : "Refresh CLI quotas"}
            data-forge-hint={isZh ? "刷新本机 CLI 剩余额度" : "Refresh local CLI quotas"}
            disabled={refreshing}
            onClick={onRefresh}
            type="button"
          >
            <WorkspaceIcon name="refresh" />
          </IconButton>
        ) : null}
      </div>

      <div className="sidebar-cli-list">
        {configuredClis.map((choice) => {
          const preset = choice.localCliPreset as LocalCliPresetId | undefined;
          const quota = preset ? quotas?.[preset] : undefined;
          const isSelected = primarySelectedId === choice.id;
          const summary = quota && quota.windows.length > 0 ? summarizeWindows(quota, isZh) : [];
          const planLabel = quota ? formatPlanLabel(quota.planType) : "";
          const topMeta = planLabel || summary.find((item) => item.reset)?.reset || null;

          return (
            <ForgeButton
              key={choice.id}
              variant="custom"
              type="button"
              className={`sidebar-cli-item${isSelected ? " is-selected" : ""}`}
              aria-pressed={isSelected}
              data-testid={`sidebar-cli-${choice.localCliPreset ?? choice.id}`}
              data-forge-hint={buildQuotaHint(choice, quota, isZh)}
              onClick={() => onQuickSelect(choice.id)}
            >
              <span className="sidebar-cli-row-top">
                <ModelLogo brand={choice.localCliPreset ?? choice.modelProvider} fallback={<WorkspaceIcon name="terminal" />} />
                <span className="sidebar-cli-name">{choice.label}</span>
                {topMeta ? (
                  <span className="sidebar-cli-meta-tag">{topMeta}</span>
                ) : isSelected ? (
                  <span className="sidebar-cli-active-tag">{isZh ? "当前" : "Active"}</span>
                ) : null}
              </span>
              {summary.length > 0 ? (
                <span className="sidebar-cli-meters">
                  {summary.map((item) => {
                    const itemTone = quotaTone(item.remaining);
                    return (
                      <span key={item.key} className={`sidebar-cli-meter-item tone-${itemTone}`}>
                        <span className="sidebar-cli-meter-label">{item.label}</span>
                        <span className="sidebar-cli-meter-track" aria-hidden="true">
                          <span className="sidebar-cli-meter-fill" style={{ width: `${item.remaining}%` }} />
                        </span>
                        <span className="sidebar-cli-meter-val">{item.remaining}%</span>
                      </span>
                    );
                  })}
                </span>
              ) : null}
            </ForgeButton>
          );
        })}
      </div>
    </div>
  );
}
