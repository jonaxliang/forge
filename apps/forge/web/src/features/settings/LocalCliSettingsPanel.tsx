import { ForgeButton, ForgeForm, ForgeInput, ForgeNumberInput, ForgeSelect } from "@forge/ui";
import { userError } from "../../shared/user-error";
import { ModelLogo } from "../../shared/components/ModelLogo";
import { useState, type FormEvent } from "react";
import {
  testLocalCli,
  type DetectedLocalCli,
  type LocalCliPermissionMode,
  type LocalCliPresetId
} from "@forge/sdk";

type LocalCliSettingsPanelProps = {
  locale: "zh" | "en";
  localClis: DetectedLocalCli[];
  detecting: boolean;
  onRefreshLocalClis: () => Promise<void>;
  selectedPreset: string;
  onSelectPreset: (presetId: string) => void;
  commandOverride: string;
  onChangeCommandOverride: (value: string) => void;
  extraArgs: string;
  onChangeExtraArgs: (value: string) => void;
  cliModel: string;
  onChangeCliModel: (value: string) => void;
  permissionMode: LocalCliPermissionMode;
  onChangePermissionMode: (mode: LocalCliPermissionMode) => void;
  nodeTimeoutSeconds: number;
  onChangeNodeTimeoutSeconds: (seconds: number) => void;
  maxWorkflowDurationSeconds: number;
  onChangeMaxWorkflowDurationSeconds: (seconds: number) => void;
  onSaveLocalCliSettings: (useAsDefault?: boolean) => Promise<void>;
  isDefaultLocalCli: boolean;
};

export function LocalCliSettingsPanel({
  locale,
  localClis,
  detecting,
  onRefreshLocalClis,
  selectedPreset,
  onSelectPreset,
  commandOverride,
  onChangeCommandOverride,
  extraArgs,
  onChangeExtraArgs,
  cliModel,
  onChangeCliModel,
  permissionMode,
  onChangePermissionMode,
  nodeTimeoutSeconds,
  onChangeNodeTimeoutSeconds,
  maxWorkflowDurationSeconds,
  onChangeMaxWorkflowDurationSeconds,
  onSaveLocalCliSettings,
  isDefaultLocalCli
}: LocalCliSettingsPanelProps) {
  const isZh = locale === "zh";
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    tone: "info" | "success" | "danger";
    text: string;
  } | null>(null);

  const activePresetId = (selectedPreset || "claude") as LocalCliPresetId;

  async function handleTestCli() {
    setTesting(true);
    setStatusMessage({
      tone: "info",
      text: isZh
        ? `正在测试本机 CLI (${activePresetId})...`
        : `Testing Local CLI (${activePresetId})...`
    });
    try {
      const result = await testLocalCli({
        commandOverride: commandOverride.trim() || undefined,
        extraArgs: extraArgs.trim() || undefined,
        model: cliModel.trim() || undefined,
        permissionMode,
        presetId: activePresetId
      });
      setStatusMessage({
        tone: "success",
        text: isZh
          ? `本机 CLI 连接成功 (${result.durationMs}ms)：${result.output || "ok"}`
          : `Local CLI connected (${result.durationMs}ms): ${result.output || "ok"}`
      });
    } catch (error) {
      setStatusMessage({
        tone: "danger",
        text:
          userError(error, locale, isZh ? "本机 CLI 测试失败" : "Local CLI test failed")
      });
    } finally {
      setTesting(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      await onSaveLocalCliSettings(false);
      setStatusMessage({
        tone: "success",
        text: isZh ? "本机 CLI 与护栏配置已保存。" : "Local CLI and guardrail settings saved."
      });
    } catch (error) {
      setStatusMessage({
        tone: "danger",
        text: userError(error, locale, isZh ? "保存失败" : "Save failed")
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveAndUseAsDefault() {
    setSaving(true);
    try {
      await onSaveLocalCliSettings(true);
      setStatusMessage({
        tone: "success",
        text: isZh
          ? `已保存并将本机 CLI (${activePresetId}) 设为默认执行器（无需 API Key）。`
          : `Saved and switched default executor to Local CLI (${activePresetId}).`
      });
    } catch (error) {
      setStatusMessage({
        tone: "danger",
        text: userError(error, locale, isZh ? "保存失败" : "Save failed")
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      className="settings-section forge-loop-panel"
      id="settings-local-cli"
      aria-labelledby="settings-local-cli-heading"
    >
      <div className="forge-panel-header-row">
        <div className="section-heading">
          <p className="studio-label">
            {isZh ? "本机 CLI 执行器（参考 Botmux）" : "Local CLI Executor"}
          </p>
          <h3 id="settings-local-cli-heading">
            {isZh ? "选择本机已登录 AI CLI（免配 API Key）" : "Choose an installed Local AI CLI"}
          </h3>
          <p>
            {isZh
              ? "自动发现本机已安装的 Claude Code、Codex、OpenCode、Antigravity 等工具；可直接用于需求拆解、任务执行与自动验收，也可随时切换回自定义 Model API Key。"
              : "Auto-detects installed local CLIs (Claude Code, Codex, OpenCode, Antigravity, Gemini, Cursor) for zero-API-key decomposition, node execution, and evaluation."}
          </p>
        </div>
        <ForgeButton
          variant="secondary"
          disabled={detecting}
          onClick={() => void onRefreshLocalClis()}
          type="button"
        >
          {detecting
            ? isZh
              ? "检测中..."
              : "Scanning..."
            : isZh
              ? "重新检测本机 CLI"
              : "Scan Local CLIs"}
        </ForgeButton>
      </div>

      <div className="local-cli-grid" role="radiogroup" aria-label="Local CLI Presets">
        {localClis.map((cli) => {
          const isSelected = activePresetId === cli.id;
          return (
            <ForgeButton variant="custom"
              aria-checked={isSelected}
              className={`local-cli-card${isSelected ? " is-selected" : ""}${
                !cli.installed ? " is-missing" : ""
              }`}
              key={cli.id}
              onClick={() => onSelectPreset(cli.id)}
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

      <ForgeForm className="local-cli-config-form" onSubmit={handleSubmit}>
        <div className="settings-grid">
          <label>
            {isZh ? "权限模式" : "Permission mode"}
            <ForgeSelect
              onChange={(event) =>
                onChangePermissionMode(event.target.value as LocalCliPermissionMode)
              }
              value={permissionMode}
            >
              <option value="auto-approve">
                {isZh
                  ? "全自动免确认（适合无人值守 Loop）"
                  : "Auto-approve (for unattended Loop)"}
              </option>
              <option value="default">
                {isZh ? "遵循 CLI 默认安全策略" : "CLI default permissions"}
              </option>
            </ForgeSelect>
          </label>
          <label>
            {isZh ? "可选模型覆盖" : "Optional model override"}
            <ForgeInput
              onChange={(event) => onChangeCliModel(event.target.value)}
              placeholder={isZh ? "留空则使用 CLI 默认模型" : "Leave empty for CLI default"}
              type="text"
              value={cliModel}
            />
          </label>
          <label>
            {activePresetId === "custom"
              ? isZh
                ? "自定义命令模板（支持 {prompt} 或 stdin）"
                : "Custom command template ({prompt} or stdin)"
              : isZh
                ? "可执行文件路径覆盖（可选）"
                : "Binary path override (optional)"}
            <ForgeInput
              onChange={(event) => onChangeCommandOverride(event.target.value)}
              placeholder={
                activePresetId === "custom"
                  ? 'my-cli run --prompt "{prompt}"'
                  : isZh
                    ? "留空则使用自动检测路径"
                    : "Leave empty to use auto-detected path"
              }
              type="text"
              value={commandOverride}
            />
          </label>
          <label>
            {isZh ? "附加参数（可选）" : "Extra CLI args (optional)"}
            <ForgeInput
              onChange={(event) => onChangeExtraArgs(event.target.value)}
              placeholder="--effort high"
              type="text"
              value={extraArgs}
            />
          </label>
          <label>
            {isZh ? "单节点超时熔断（秒）" : "Node timeout guardrail (seconds)"}
            <ForgeNumberInput
              max={86400}
              min={10}
              onChange={(event) =>
                onChangeNodeTimeoutSeconds(Number(event.target.value) || 600)
              }
              value={nodeTimeoutSeconds}
            />
          </label>
          <label>
            {isZh ? "工作流总时长上限（秒）" : "Workflow max duration (seconds)"}
            <ForgeNumberInput
              max={86400}
              min={30}
              onChange={(event) =>
                onChangeMaxWorkflowDurationSeconds(Number(event.target.value) || 3600)
              }
              value={maxWorkflowDurationSeconds}
            />
          </label>
        </div>

        {statusMessage ? (
          <div className={`loop-inline-alert tone-${statusMessage.tone}`}>
            {statusMessage.text}
          </div>
        ) : null}

        <div className="settings-actions settings-actions-end">
          <ForgeButton
            variant="secondary"
            disabled={testing || saving}
            onClick={() => void handleTestCli()}
            type="button"
          >
            {testing
              ? isZh
                ? "测试中..."
                : "Testing..."
              : isZh
                ? "测试本机 CLI"
                : "Test Local CLI"}
          </ForgeButton>
          <ForgeButton
            variant="secondary"
            disabled={saving}
            type="submit"
          >
            {isZh ? "仅保存配置" : "Save CLI Settings"}
          </ForgeButton>
          <ForgeButton variant="ember"
            disabled={saving}
            onClick={() => void handleSaveAndUseAsDefault()}
            type="button"
          >
            {isDefaultLocalCli
              ? isZh
                ? "保存并保持默认（本机 CLI）"
                : "Save (Active Default)"
              : isZh
                ? "保存并设为默认执行器"
                : "Save & Use as Default"}
          </ForgeButton>
        </div>
      </ForgeForm>
    </section>
  );
}
