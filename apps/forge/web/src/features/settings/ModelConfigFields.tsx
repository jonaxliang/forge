import { ForgeButton, ForgeInput, ForgeSelect } from "@forge/ui";
import type { Dispatch, SetStateAction } from "react";
import type { DetectedLocalCli, LocalCliPermissionMode, ModelProviderKind } from "@forge/sdk";
import { getProviderLabel, type EditorDraft } from "./model-config";
import { ModelLogo } from "../../shared/components/ModelLogo";
import { getModelSettingsForProviderChange, modelProviderOptions } from "./model-settings";

const CONFIGURED_API_KEY_MASK = "••••••••";

type FieldProps = {
  editorDraft: EditorDraft;
  setEditorDraft: Dispatch<SetStateAction<EditorDraft | null>>;
  isZh: boolean;
};

export function LocalCliFields({
  editorDraft, setEditorDraft, isZh, effectiveLocalClis, detectingLocalClis, onRefreshLocalClis
}: FieldProps & {
  effectiveLocalClis: DetectedLocalCli[];
  detectingLocalClis: boolean;
  onRefreshLocalClis: () => Promise<void>;
}) {
  return (
    <div className="model-config-cli-fields" id="settings-local-cli">
      <div className="model-config-subrow">
        <span className="model-config-sublabel">
          {isZh ? "选择本机 CLI 预设" : "Select Local CLI preset"}
        </span>
        <ForgeButton
          variant="secondary"
          disabled={detectingLocalClis}
          onClick={() => void onRefreshLocalClis()}
          type="button"
        >
          {detectingLocalClis
            ? isZh
              ? "检测中..."
              : "Scanning..."
            : isZh
              ? "重新检测"
              : "Rescan"}
        </ForgeButton>
      </div>
      <div
        className="local-cli-grid"
        role="radiogroup"
        aria-label="Local CLI Presets"
      >
        {effectiveLocalClis.map((cli) => {
          const isSelected = editorDraft.localCliPreset === cli.id;
          return (
            <ForgeButton variant="custom"
              aria-checked={isSelected}
              className={`local-cli-card${isSelected ? " is-selected" : ""}${
                !cli.installed && cli.id !== "custom"
                  ? " is-missing"
                  : ""
              }`}
              key={cli.id}
              onClick={() =>
                setEditorDraft((current) =>
                  current
                    ? {
                        ...current,
                        localCliPreset: cli.id,
                        name: current.nameManuallyEdited
                          ? current.name
                          : cli.name
                      }
                    : current
                )
              }
              role="radio"
              type="button"
            >
              <div className="local-cli-card-top">
                <strong><ModelLogo brand={cli.id} />{cli.name}</strong>
                <span
                  className={`loop-pill ${
                    cli.id === "custom"
                      ? "tone-neutral"
                      : cli.installed
                        ? "tone-success"
                        : "tone-muted"
                  }`}
                >
                  {cli.id === "custom"
                    ? isZh
                      ? "自定义"
                      : "Custom"
                    : cli.installed
                      ? isZh
                        ? "已安装"
                        : "Installed"
                      : isZh
                        ? "未检测到"
                        : "Not found"}
                </span>
              </div>
              <span className="local-cli-desc">{cli.description}</span>
              <code className="local-cli-path">
                {cli.resolvedPath || cli.docsHint}
              </code>
              {cli.version ? (
                <span className="local-cli-version">{cli.version}</span>
              ) : null}
            </ForgeButton>
          );
        })}
      </div>

      <div className="settings-grid">
        <label>
          {isZh ? "权限模式" : "Permission mode"}
          <ForgeSelect
            onChange={(event) =>
              setEditorDraft((current) =>
                current
                  ? {
                      ...current,
                      localCliPermissionMode: event.target
                        .value as LocalCliPermissionMode
                    }
                  : current
              )
            }
            value={editorDraft.localCliPermissionMode}
          >
            <option value="auto-approve">
              {isZh
                ? "全自动免确认（适合无人值守）"
                : "Auto-approve (unattended)"}
            </option>
            <option value="default">
              {isZh ? "遵循 CLI 默认安全策略" : "CLI default permissions"}
            </option>
          </ForgeSelect>
        </label>
        <label>
          {isZh ? "可选模型覆盖" : "Optional model override"}
          <ForgeInput
            onChange={(event) =>
              setEditorDraft((current) =>
                current
                  ? { ...current, localCliModel: event.target.value }
                  : current
              )
            }
            placeholder={
              isZh
                ? "留空则使用 CLI 默认模型"
                : "Leave empty for CLI default"
            }
            type="text"
            value={editorDraft.localCliModel}
          />
        </label>
        <label>
          {editorDraft.localCliPreset === "custom"
            ? isZh
              ? "自定义命令模板（支持 {prompt} 或 stdin）"
              : "Custom command template ({prompt} or stdin)"
            : isZh
              ? "可执行文件路径覆盖（可选）"
              : "Binary path override (optional)"}
          <ForgeInput
            onChange={(event) =>
              setEditorDraft((current) =>
                current
                  ? {
                      ...current,
                      localCliCommandOverride: event.target.value
                    }
                  : current
              )
            }
            placeholder={
              editorDraft.localCliPreset === "custom"
                ? 'my-cli run --prompt "{prompt}"'
                : isZh
                  ? "留空则使用自动检测路径"
                  : "Leave empty for auto-detected path"
            }
            type="text"
            value={editorDraft.localCliCommandOverride}
          />
        </label>
        <label>
          {isZh ? "附加参数（可选）" : "Extra CLI args (optional)"}
          <ForgeInput
            onChange={(event) =>
              setEditorDraft((current) =>
                current
                  ? { ...current, localCliExtraArgs: event.target.value }
                  : current
              )
            }
            placeholder="--effort high"
            type="text"
            value={editorDraft.localCliExtraArgs}
          />
        </label>
      </div>
    </div>
  );
}

export function ModelApiFields({ editorDraft, setEditorDraft, isZh }: FieldProps) {
  return (
    <div
      className="model-config-api-fields settings-model-api-panel"
      id="settings-model-api"
    >
      <div className="settings-grid">
        <label>
          {isZh ? "模型提供方" : "Model provider"}
          <ForgeSelect
            onChange={(event) => {
              const nextProvider = event.target
                .value as ModelProviderKind;
              const nextDefaults =
                getModelSettingsForProviderChange(nextProvider);
              setEditorDraft((current) =>
                current
                  ? {
                      ...current,
                      modelBaseUrl: nextDefaults.modelBaseUrl,
                      modelName: nextDefaults.modelName,
                      modelProvider: nextDefaults.modelProvider,
                      name: current.nameManuallyEdited
                        ? current.name
                        : `${getProviderLabel(nextDefaults.modelProvider)} · ${nextDefaults.modelName}`
                    }
                  : current
              );
            }}
            value={editorDraft.modelProvider}
          >
            {modelProviderOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </ForgeSelect>
        </label>
        <label>
          {isZh ? "模型名称" : "Model name"}
          <ForgeInput
            onChange={(event) => {
              const nextModelName = event.target.value;
              setEditorDraft((current) =>
                current
                  ? {
                      ...current,
                      modelName: nextModelName,
                      name: current.nameManuallyEdited
                        ? current.name
                        : `${getProviderLabel(current.modelProvider)} · ${nextModelName}`
                    }
                  : current
              );
            }}
            placeholder="gpt-4.1-mini"
            required
            type="text"
            value={editorDraft.modelName}
          />
        </label>
        <label>
          {isZh ? "模型 Base URL" : "Model base URL"}
          <ForgeInput
            onChange={(event) =>
              setEditorDraft((current) =>
                current
                  ? { ...current, modelBaseUrl: event.target.value }
                  : current
              )
            }
            placeholder="https://api.openai.com/v1"
            required
            type="text"
            value={editorDraft.modelBaseUrl}
          />
        </label>
        <label>
          {isZh ? "API Key" : "API key"}
          <ForgeInput
            autoComplete="off"
            onBlur={() =>
              setEditorDraft((current) =>
                current && !current.modelApiKey
                  ? { ...current, isReplacingApiKey: false }
                  : current
              )
            }
            onChange={(event) =>
              setEditorDraft((current) =>
                current
                  ? { ...current, modelApiKey: event.target.value }
                  : current
              )
            }
            onFocus={() =>
              setEditorDraft((current) =>
                current
                  ? { ...current, isReplacingApiKey: true }
                  : current
              )
            }
            placeholder={
              editorDraft.hasStoredApiKey
                ? isZh
                  ? "已配置。如需替换，请输入新 Key。"
                  : "Configured. Enter a new key to replace it."
                : editorDraft.modelProvider === "ollama" ||
                    editorDraft.modelProvider === "lmstudio"
                  ? isZh
                    ? "本地模型通常无需填写 API Key"
                    : "Optional for local models"
                  : isZh
                    ? "粘贴 API Key"
                    : "Paste API key"
            }
            type="password"
            value={
              editorDraft.modelApiKey ||
              (editorDraft.hasStoredApiKey &&
              !editorDraft.isReplacingApiKey
                ? CONFIGURED_API_KEY_MASK
                : "")
            }
          />
        </label>
      </div>
      <p className="settings-title-helper">
        {isZh
          ? "模型 API Key 保存在 Forge Server 的 SQLite 数据库中；设置接口不会返回明文 Key。请妥善保护数据库及其备份。"
          : "Provider API keys are stored in the Forge Server SQLite database and omitted from settings API responses. Protect the database and backups."}
      </p>
    </div>
  );
}
