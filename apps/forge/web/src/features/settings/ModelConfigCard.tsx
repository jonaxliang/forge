import { ForgeButton } from "@forge/ui";
import type { DetectedLocalCli, ModelConfig } from "@forge/sdk";
import { ModelLogo } from "../../shared/components/ModelLogo";
import { getCliPresetLabel, getProviderLabel, type InlineAlert } from "./model-config";

type ModelConfigCardProps = {
  config: ModelConfig;
  effectiveLocalClis: DetectedLocalCli[];
  cliInfo?: DetectedLocalCli;
  busyAction?: string;
  cardAlert?: InlineAlert;
  isDefault: boolean;
  isZh: boolean;
  handleSetDefault: (config: ModelConfig) => Promise<void>;
  handleTestSavedConfig: (config: ModelConfig) => Promise<void>;
  openEditEditor: (config: ModelConfig) => void;
  handleDeleteConfig: (config: ModelConfig) => Promise<void>;
};

export function ModelConfigCard({
  config, effectiveLocalClis, cliInfo, busyAction, cardAlert, isDefault, isZh,
  handleSetDefault, handleTestSavedConfig, openEditEditor, handleDeleteConfig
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

  return (
    <article
      className={`model-config-card${isDefault ? " is-default" : ""}`}
      data-testid={`model-config-card-${config.id}`}
    >
      <div className="model-config-card-row">
        <div className="model-config-card-main">
          <div className="model-config-card-title-row">
            <strong>
              <ModelLogo brand={config.kind === "local-cli" ? config.localCliPreset : config.modelProvider} />
              {config.name}
            </strong>
            <span
              className={`loop-pill ${
                config.kind === "local-cli" ? "tone-info" : "tone-neutral"
              }`}
            >
              {config.kind === "local-cli"
                ? isZh
                  ? "本机 CLI"
                  : "Local CLI"
                : isZh
                  ? "模型 API"
                  : "Model API"}
            </span>
            {isDefault ? (
              <span className="loop-pill tone-accent">
                {isZh ? "当前默认" : "Default"}
              </span>
            ) : null}
            <span className={`loop-pill tone-${statusTone}`}>
              {statusText}
            </span>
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
                <code>{config.localCliModel}</code>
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
              {config.modelName ? <code>{config.modelName}</code> : null}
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
        </div>

        <div className="model-config-card-actions">
          {!isDefault ? (
            <ForgeButton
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
          <ForgeButton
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
          <ForgeButton
            variant="secondary"
            disabled={Boolean(busyAction)}
            onClick={() => openEditEditor(config)}
            type="button"
          >
            {isZh ? "编辑" : "Edit"}
          </ForgeButton>
          <ForgeButton
            variant="danger"
            disabled={Boolean(busyAction)}
            onClick={() => void handleDeleteConfig(config)}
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
