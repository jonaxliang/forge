import { StatusBadge, ForgeButton, ForgeInput, ForgeSelect } from "@forge/ui";
import { getLocalCliPreset } from "@forge/core";
import { useState, type Dispatch, type SetStateAction } from "react";
import type { DetectedLocalCli, LocalCliPermissionMode, ModelProviderKind } from "@forge/sdk";
import { getProviderLabel, switchCli, type EditorDraft } from "./model-config";
import { ModelLogo } from "../../shared/components/ModelLogo";
import { getModelSettingsForProviderChange, modelProviderOptions } from "./model-settings";

const CONFIGURED_API_KEY_MASK = "••••••••";

const cliGuides: Partial<Record<DetectedLocalCli["id"], string>> = {
  claude: "https://code.claude.com/docs/en/setup",
  codex: "https://developers.openai.com/codex/cli/",
  opencode: "https://opencode.ai/docs/",
  gemini: "https://geminicli.com/docs/get-started/installation/",
  pi: "https://pi.dev/",
  copilot: "https://docs.github.com/en/copilot/how-tos/copilot-cli/set-up-copilot-cli/install-copilot-cli"
};

type FieldProps = {
  editorDraft: EditorDraft;
  setEditorDraft: Dispatch<SetStateAction<EditorDraft | null>>;
  isZh: boolean;
};

export function LocalCliFields({
  busy, cliScanFailed, lastTest,
  editorDraft, setEditorDraft, isZh, effectiveLocalClis, detectingLocalClis, onRefreshLocalClis
}: FieldProps & {
  effectiveLocalClis: DetectedLocalCli[];
  detectingLocalClis: boolean;
  onRefreshLocalClis: (id?: DetectedLocalCli["id"]) => Promise<void>;
  cliScanFailed?: boolean;
  busy: boolean;
  lastTest?: { passed: boolean; time: number } | null;
}) {
  const [expanded, setExpanded] = useState(false);
  const selected = effectiveLocalClis.find(cli => cli.id === editorDraft.localCliPreset);
  const ready = effectiveLocalClis.filter(cli => cli.installed && cli.id !== "custom");
  const custom = effectiveLocalClis.filter(cli => cli.id === "custom");
  const missing = effectiveLocalClis.filter(cli => !cli.installed && cli.id !== "custom");
  const hiddenCount = missing.filter(cli => cli !== selected).length;
  const visible = [...ready, ...custom, ...missing.filter(cli => expanded || cli === selected)];
  const preset = getLocalCliPreset(selected?.id);
  const capabilities = [
    preset && (preset.imageTransport === "prompt-path"
      ? (isZh ? "图片路径（需工具能读取）" : "Image paths (requires file access)")
      : (isZh ? "图片附件（需视觉模型）" : "Image attachments (requires vision)")),
    preset?.readOnlyArgs && (isZh ? "只读分析" : "Read-only analysis"),
    selected?.supportsModelFlag && (isZh ? "模型覆盖" : "Model override"),
    selected?.supportsAutoApprove && (isZh ? "自动批准" : "Auto-approve"),
    preset?.supportsSessionResume && (isZh ? "会话恢复" : "Session resume"),
    preset?.streamProtocol && (isZh ? "流式事件" : "Streaming events")
  ].filter(Boolean);
  const issues = {
    timeout: isZh ? "读取版本超时" : "Version check timed out",
    start: isZh ? "无法启动程序，请检查运行环境" : "Could not start the executable. Check its runtime.",
    exit: isZh ? "版本命令退出异常" : "Version command failed",
    empty: isZh ? "版本命令没有返回内容" : "Version command returned no output"
  };
  return (
    <div className="model-config-cli-fields" id="settings-local-cli">
      <div className="model-config-subrow">
        <span className="model-config-sublabel">
          {isZh ? "选择本机 CLI 预设" : "Select Local CLI preset"}
        </span>
        <ForgeButton
          variant="secondary"
          disabled={busy || detectingLocalClis}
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
        {visible.map((cli) => {
          const isSelected = editorDraft.localCliPreset === cli.id;
          return (
            <ForgeButton variant="custom"
              aria-checked={isSelected}
              disabled={busy}
              className={`local-cli-card${isSelected ? " is-selected" : ""}${
                !cli.installed && cli.id !== "custom"
                  ? " is-missing"
                  : ""
              }`}
              key={cli.id}
              onClick={() =>
                setEditorDraft(current => current && switchCli(current, cli))
              }
              role="radio"
              type="button"
            >
              <div className="local-cli-card-top">
                <strong><ModelLogo brand={cli.id} />{cli.name}</strong>
                <StatusBadge showBeacon={false} tone={cli.id !== "custom" && cli.installed ? "success" : "neutral"}>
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
                </StatusBadge>
              </div>
              <code className="local-cli-path" data-forge-hint={cli.resolvedPath ?? cli.docsHint}>
                {cli.resolvedPath || cli.docsHint}
              </code>
              {cli.version || cli.versionIssue ? (
                <span className="local-cli-version">{cli.versionIssue ? issues[cli.versionIssue] : cli.version}</span>
              ) : null}
            </ForgeButton>
          );
        })}
      </div>

      {hiddenCount > 0 && (
        <ForgeButton variant="ghost" size="sm" type="button" aria-expanded={expanded}
          onClick={() => setExpanded(value => !value)}>
          {expanded ? (isZh ? "收起未检测到的 CLI" : "Hide missing CLIs")
            : (isZh ? "显示未检测到的 CLI" : "Show missing CLIs") + ` (${hiddenCount})`}
        </ForgeButton>
      )}
      {cliScanFailed && <div role="alert" className="loop-inline-alert tone-danger">
        {isZh ? "检测失败，请检查 Forge 服务后重试。" : "Scan failed. Check the Forge server and retry."}
      </div>}
      {selected && <div className="cli-selection-info">
        <div className="model-config-subrow">
          <strong>{selected.name}</strong>
          {selected.id !== "custom" &&
            <ForgeButton type="button" size="xs" disabled={busy || detectingLocalClis}
              onClick={() => void onRefreshLocalClis(selected.id)}>
              {isZh ? "仅检测此项" : "Rescan selected"}
            </ForgeButton>}
        </div>
        {selected.resolvedPath && <code>{selected.resolvedPath}</code>}
        {capabilities.length > 0 && <span>{capabilities.join(" · ")}</span>}
        {!selected.installed && selected.id !== "custom" && !editorDraft.localCliCommandOverride.trim() && !cliScanFailed &&
          <span>{isZh
            ? `在 PATH、常用安装目录和 NVM 中未找到可执行文件。安装 ${selected.name} 后，运行 command -v ${selected.binary}，再重新检测或在下方填写完整路径。`
            : `No executable in PATH, standard folders or NVM. Install ${selected.name}, run command -v ${selected.binary}, then rescan or enter its absolute path below. `}
            {cliGuides[selected.id] && <a href={cliGuides[selected.id]} target="_blank" rel="noreferrer">
              {isZh ? "安装指南" : "Installation guide"}
            </a>}
          </span>}
        <span>{lastTest
          ? [isZh ? "最近测试" : "Last test", new Date(lastTest.time).toLocaleTimeString(),
            lastTest.passed ? (isZh ? "成功" : "Passed") : (isZh ? "失败" : "Failed")].join(" · ")
          : isZh ? "本次尚未测试此配置" : "Not tested in this session"}</span>
      </div>}
      <div className="forge-form-secondary">
        <div className="forge-form-section-head">
          <span className="forge-form-section-title">
            {isZh ? "执行权限与覆盖项" : "Execution & overrides"}
          </span>
          <span className="forge-form-section-tag">
            {isZh ? "可选" : "Optional"}
          </span>
        </div>
        <div className="forge-form-grid">
          <label>
            {isZh ? "权限模式" : "Permission mode"}
            <ForgeSelect
              disabled={busy || selected?.supportsAutoApprove === false}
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
              value={selected?.supportsAutoApprove === false ? "default" : editorDraft.localCliPermissionMode}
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
              disabled={busy || selected?.supportsModelFlag === false}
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
              disabled={busy}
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
              disabled={busy}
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
