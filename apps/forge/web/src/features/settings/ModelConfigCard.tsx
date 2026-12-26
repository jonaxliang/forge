import { StatusBadge, ForgeButton } from "@forge/ui";
import type { DetectedLocalCli, LocalCliQuota, ModelConfig } from "@forge/sdk";
import { ModelLogo } from "../../shared/components/ModelLogo";
import { WorkspaceIcon } from "../../shared/components/WorkspaceIcon";
import { getCliPresetLabel, getProviderLabel, type InlineAlert } from "./model-config";
import {
  formatCreditsBalance,
  formatPlanLabel,
  formatQuotaGroupLabel,
  formatQuotaWindowLabel,
  formatResetCountdown,
  formatResetExactTime,
  getQuotaTone,
  groupQuotaWindows
} from "./model-quota";

type ModelConfigCardProps = {
  config: ModelConfig;
  effectiveLocalClis: DetectedLocalCli[];
  cliInfo?: DetectedLocalCli;
  quota?: LocalCliQuota;
  refreshingQuota?: boolean;
  onRefreshQuota?: () => Promise<void>;
  busyAction?: string;
  cardAlert?: InlineAlert;
  isDefault: boolean;
  isZh: boolean;
  handleSetDefault: (config: ModelConfig) => Promise<void>;
  handleTestSavedConfig: (config: ModelConfig) => Promise<void>;
  openEditEditor: (config: ModelConfig) => void;
  onDelete: (config: ModelConfig) => void;
};

export function ModelConfigCard({
  config, effectiveLocalClis, cliInfo, quota, refreshingQuota, onRefreshQuota,
  busyAction, cardAlert, isDefault, isZh,
  handleSetDefault, handleTestSavedConfig, openEditEditor, onDelete
}: ModelConfigCardProps) {
  let statusTone: "success" | "muted" | "danger" | "info" = "success";
  let statusText = isZh ? "已就绪" : "Ready";
  if (config.kind === "local-cli") {
    if (config.localCliPreset === "custom") {
      statusTone = config.localCliCommandOverride ? "info" : "muted";
      statusText = config.localCliCommandOverride
        ? isZh
          ? "自定义命令"
          : "Custom command"
        : isZh
          ? "未填命令"
          : "No command";
    } else if (cliInfo?.installed) {
      statusTone = "success";
      statusText = isZh ? "已安装" : "Installed";
    } else {
      statusTone = "muted";
      statusText = isZh ? "未检测到" : "Not detected";
    }
  } else if (!config.configured) {
    statusTone = "danger";
    statusText = isZh ? "缺少 API Key" : "API Key required";
  }

  const planLabel = quota ? formatPlanLabel(quota.planType) : "";
  const creditsLabel = quota ? formatCreditsBalance(quota.credits, isZh) : null;
  const quotaGroups = quota ? groupQuotaWindows(quota.windows) : [];
  const isGroupedQuota = quotaGroups.some((entry) => Boolean(entry.group));

  return (
    <article
      className={`model-config-card${isDefault ? " is-default" : ""}`}
      data-testid={`model-config-card-${config.id}`}
    >
      <div className="model-config-card-row">
        <div className="model-config-card-identity">
          <div className="model-config-card-icon" aria-hidden="true">
            <ModelLogo
              brand={config.kind === "local-cli" ? config.localCliPreset : config.modelProvider}
              fallback={<WorkspaceIcon name={config.kind === "local-cli" ? "terminal" : "plug"} />}
            />
          </div>

          <div className="model-config-card-main">
            <div className="model-config-card-title-row">
              <strong>{config.name}</strong>
              <div className="model-config-card-badges">
                <StatusBadge showBeacon={false}>
                  {config.kind === "local-cli"
                    ? isZh
                      ? "本机 CLI"
                      : "Local CLI"
                    : isZh
                      ? "模型 API"
                      : "Model API"}
                </StatusBadge>
                {isDefault ? (
                  <StatusBadge showBeacon={false} tone="ember">
                    {isZh ? "当前默认" : "Default"}
                  </StatusBadge>
                ) : null}
                <StatusBadge showBeacon={false} tone={statusTone === "muted" ? "neutral" : statusTone}>
                  {statusText}
                </StatusBadge>
              </div>
            </div>

            {config.kind === "local-cli" ? (
              <div className="model-config-card-meta">
                <span>
                  {getCliPresetLabel(
                    config.localCliPreset,
                    effectiveLocalClis
                  )}
                </span>
                {config.localCliModel ? (
                  <span><code className="model-config-meta-pill">{config.localCliModel}</code></span>
                ) : null}
                <span>
                  {config.localCliPermissionMode === "default"
                    ? isZh
                      ? "CLI 默认权限"
                      : "CLI default perms"
                    : isZh
                      ? "自动授权"
                      : "Auto-approve"}
                </span>
                {config.localCliCommandOverride || cliInfo?.resolvedPath ? (
                  <code
                    className="model-config-endpoint"
                    data-forge-hint={
                      config.localCliCommandOverride ||
                      cliInfo?.resolvedPath ||
                      ""
                    }
                  >
                    {config.localCliCommandOverride ||
                      cliInfo?.resolvedPath}
                  </code>
                ) : null}
              </div>
            ) : (
              <div className="model-config-card-meta">
                <span>{getProviderLabel(config.modelProvider)}</span>
                {config.modelName ? (
                  <span><code className="model-config-meta-pill">{config.modelName}</code></span>
                ) : null}
                {config.modelBaseUrl ? (
                  <code
                    className="model-config-endpoint"
                    data-forge-hint={config.modelBaseUrl}
                  >
                    {config.modelBaseUrl}
                  </code>
                ) : null}
                <span>
                  {config.apiKeyConfigured
                    ? isZh
                      ? "API Key 已保存"
                      : "API Key saved"
                    : config.configured
                      ? isZh
                        ? "免 API Key"
                        : "No key needed"
                      : isZh
                        ? "未填写 API Key"
                        : "No API Key"}
                </span>
              </div>
            )}

            {quota ? (
              <div
                className="model-config-quota-row"
                data-testid={`model-config-quota-${config.id}`}
              >
                <span className="model-config-quota-plan">
                  {planLabel ? `${planLabel} Plan` : "Plan"}
                </span>

                {quotaGroups.map((entry, groupIdx) => {
                  const groupLabel = formatQuotaGroupLabel(entry.group);
                  const renderWindows = () =>
                    entry.windows.map((win, index) => {
                      const windowLabel = formatQuotaWindowLabel(
                        win.windowDurationMins,
                        isZh,
                        isGroupedQuota
                      );
                      const resetCountdown = formatResetCountdown(
                        win.resetsAt,
                        isZh,
                        undefined,
                        isGroupedQuota
                      );
                      const resetExact = formatResetExactTime(win.resetsAt, isZh);
                      const tone = getQuotaTone(win.remainingPercent);

                      return (
                        <span
                          key={`${entry.group ?? "default"}-${win.windowDurationMins ?? "window"}-${index}`}
                          className={`model-config-quota-window tone-${tone}`}
                          data-forge-hint={
                            resetExact
                              ? isZh
                                ? `${groupLabel ? `${groupLabel} · ` : ""}${windowLabel} · 已用 ${win.usedPercent}% · 重置时间：${resetExact}`
                                : `${groupLabel ? `${groupLabel} · ` : ""}${windowLabel} · ${win.usedPercent}% used · Resets ${resetExact}`
                              : undefined
                          }
                        >
                          <span className="model-config-quota-label">{windowLabel}</span>
                          <span className="model-config-quota-meter" aria-hidden="true">
                            <span
                              className="model-config-quota-fill"
                              style={{ width: `${win.remainingPercent}%` }}
                            />
                          </span>
                          <strong className="model-config-quota-value">
                            {isGroupedQuota
                              ? `${win.remainingPercent}%`
                              : isZh
                                ? `剩余 ${win.remainingPercent}%`
                                : `${win.remainingPercent}% left`}
                          </strong>
                          {resetCountdown ? (
                            <span className="model-config-quota-reset">{resetCountdown}</span>
                          ) : null}
                        </span>
                      );
                    });

                  if (!groupLabel) {
                    return renderWindows();
                  }

                  return (
                    <span
                      key={`${entry.group}-${groupIdx}`}
                      className="model-config-quota-group"
                    >
                      <span className="model-config-quota-group-name">{groupLabel}</span>
                      {renderWindows()}
                    </span>
                  );
                })}

                {creditsLabel ? (
                  <span className="model-config-quota-credits">{creditsLabel}</span>
                ) : null}

                {onRefreshQuota ? (
                  <ForgeButton
                    size="xs"
                    variant="ghost"
                    className="model-config-quota-refresh"
                    disabled={Boolean(refreshingQuota)}
                    onClick={() => void onRefreshQuota()}
                    type="button"
                    aria-label={isZh ? "刷新额度" : "Refresh quota"}
                  >
                    {refreshingQuota
                      ? isZh
                        ? "刷新中…"
                        : "Refreshing…"
                      : isZh
                        ? "刷新"
                        : "Refresh"}
                  </ForgeButton>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        <div className="model-config-card-actions">
          {!isDefault ? (
            <ForgeButton size="sm"
              variant="secondary"
              disabled={Boolean(busyAction)}
              onClick={() => void handleSetDefault(config)}
              type="button"
            >
              {busyAction === "default"
                ? isZh
                  ? "切换中..."
                  : "Setting..."
                : isZh
                  ? "设为默认"
                  : "Set default"}
            </ForgeButton>
          ) : null}
          <ForgeButton size="sm"
            variant="secondary"
            disabled={Boolean(busyAction)}
            onClick={() => void handleTestSavedConfig(config)}
            type="button"
          >
            {busyAction === "testing"
              ? isZh
                ? "测试中..."
                : "Testing..."
              : isZh
                ? "测试"
                : "Test"}
          </ForgeButton>
          <ForgeButton size="sm"
            variant="secondary"
            disabled={Boolean(busyAction)}
            onClick={() => openEditEditor(config)}
            type="button"
          >
            {isZh ? "编辑" : "Edit"}
          </ForgeButton>
          <ForgeButton size="sm"
            variant="danger"
            disabled={Boolean(busyAction)}
            onClick={() => onDelete(config)}
            type="button"
          >
            {busyAction === "deleting"
              ? isZh
                ? "删除中..."
                : "Deleting..."
              : isZh
                ? "删除"
                : "Delete"}
          </ForgeButton>
        </div>
      </div>

      {cardAlert ? (
        <div
          className={`loop-inline-alert tone-${cardAlert.tone} model-config-card-alert`}
        >
          {cardAlert.text}
        </div>
      ) : null}
    </article>
  );
}
