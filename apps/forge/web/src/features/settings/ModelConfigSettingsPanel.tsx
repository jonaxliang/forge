import { userError } from "../../shared/user-error";
import { useMemo, useState, type FormEvent } from "react";
import {
  createModelConfig, deleteModelConfig, setDefaultModelConfig, testModelConfig,
  updateExecutionSettings, type DetectedLocalCli, type LocalCliPresetId, type ModelConfig
} from "@forge/sdk";
import {
  deriveModelConfigsFromSettings, FALLBACK_LOCAL_CLI_PRESETS,
  type InlineAlert, type ModelConfigSettingsPanelProps
} from "./model-config";
import { ModelConfigCard } from "./ModelConfigCard";
import { ModelConfigEditor } from "./ModelConfigEditor";
import { useModelEditor } from "./use-model-editor";

export { deriveModelConfigsFromSettings };

type ModelConfigFilter = "all" | "local-cli" | "model-api";

export function ModelConfigSettingsPanel({
  locale,
  executionSettings,
  localClis,
  detectingLocalClis,
  selectedProject,
  onRefreshLocalClis,
  onExecutionSettingsUpdated,
  initialEditorKind = null
}: ModelConfigSettingsPanelProps) {
  const isZh = locale === "zh";
  const effectiveLocalClis =
    localClis.length > 0 ? localClis : FALLBACK_LOCAL_CLI_PRESETS;

  const { defaultModelConfigId, modelConfigs } = useMemo(
    () => deriveModelConfigsFromSettings(executionSettings),
    [executionSettings]
  );

  const [filter, setFilter] = useState<ModelConfigFilter>("all");
  const [pageAlert, setPageAlert] = useState<InlineAlert | null>(null);
  const [cardAlerts, setCardAlerts] = useState<Record<string, InlineAlert>>({});
  const [busyCardIds, setBusyCardIds] = useState<Record<string, string>>({});

  // Guardrails state
  const [nodeTimeoutSeconds, setNodeTimeoutSeconds] = useState<number>(
    () => executionSettings?.nodeTimeoutSeconds ?? 600
  );
  const [maxWorkflowDurationSeconds, setMaxWorkflowDurationSeconds] =
    useState<number>(() => executionSettings?.maxWorkflowDurationSeconds ?? 3600);
  const [savingGuardrails, setSavingGuardrails] = useState(false);

  const cliById = useMemo(
    () => new Map(effectiveLocalClis.map((cli) => [cli.id, cli])),
    [effectiveLocalClis]
  );

  // Determine which config is active default for display
  const activeDefaultId = useMemo(() => {
    if (
      defaultModelConfigId &&
      modelConfigs.some((item) => item.id === defaultModelConfigId)
    ) {
      return defaultModelConfigId;
    }
    if (selectedProject?.defaultExecutorType === "local-cli") {
      const matchedCli = modelConfigs.find(
        (item) =>
          item.kind === "local-cli" &&
          (!selectedProject.defaultLocalCliPreset ||
            item.localCliPreset === selectedProject.defaultLocalCliPreset)
      );
      if (matchedCli) {
        return matchedCli.id;
      }
    }
    return modelConfigs[0]?.id ?? "";
  }, [defaultModelConfigId, modelConfigs, selectedProject]);

  const filteredConfigs = useMemo(() => {
    if (filter === "all") {
      return modelConfigs;
    }
    return modelConfigs.filter((item) => item.kind === filter);
  }, [filter, modelConfigs]);

  const cliCount = useMemo(
    () => modelConfigs.filter((item) => item.kind === "local-cli").length,
    [modelConfigs]
  );
  const apiCount = modelConfigs.length - cliCount;

  // Installed local CLIs not yet added to modelConfigs
  const unaddedInstalledClis = useMemo(() => {
    const configuredPresets = new Set(
      modelConfigs
        .filter((item) => item.kind === "local-cli")
        .map((item) => item.localCliPreset)
    );
    return effectiveLocalClis.filter(
      (cli) =>
        cli.id !== "custom" && cli.installed && !configuredPresets.has(cli.id)
    );
  }, [effectiveLocalClis, modelConfigs]);

  const editor = useModelEditor({
    locale, initialEditorKind, selectedProject, onExecutionSettingsUpdated,
    effectiveLocalClis, isFirstConfig: modelConfigs.length === 0, activeDefaultId, setPageAlert
  });
  const { openNewEditor, openEditEditor } = editor;

  async function handleQuickAddCli(cli: DetectedLocalCli) {
    const busyKey = `quick:${cli.id}`;
    setBusyCardIds((current) => ({ ...current, [busyKey]: "adding" }));
    setPageAlert(null);
    try {
      const result = await createModelConfig({
        kind: "local-cli",
        localCliPermissionMode: "auto-approve",
        localCliPreset: cli.id,
        name: cli.name,
        projectId: selectedProject?.id,
        setAsDefault: modelConfigs.length === 0
      });
      onExecutionSettingsUpdated(result.executionSettings);
      setPageAlert({
        tone: "success",
        text: isZh
          ? `已将本机 CLI「${cli.name}」添加到模型配置。`
          : `Added Local CLI "${cli.name}" to model configurations.`
      });
    } catch (error) {
      setPageAlert({
        tone: "danger",
        text:
          userError(error, locale, isZh ? "添加本机 CLI 失败" : "Failed to add Local CLI")
      });
    } finally {
      setBusyCardIds((current) => {
        const next = { ...current };
        delete next[busyKey];
        return next;
      });
    }
  }

  async function handleSetDefault(config: ModelConfig) {
    setBusyCardIds((current) => ({ ...current, [config.id]: "default" }));
    setPageAlert(null);
    try {
      const result = await setDefaultModelConfig(config.id, {
        projectId: selectedProject?.id
      });
      onExecutionSettingsUpdated(result.executionSettings, result.project);
      setPageAlert({
        tone: "success",
        text: isZh
          ? `已将「${config.name}」设为默认模型。`
          : `"${config.name}" is now the default model.`
      });
    } catch (error) {
      setPageAlert({
        tone: "danger",
        text:
          userError(error, locale, isZh ? "切换默认模型失败" : "Failed to switch default model")
      });
    } finally {
      setBusyCardIds((current) => {
        const next = { ...current };
        delete next[config.id];
        return next;
      });
    }
  }

  async function handleTestSavedConfig(config: ModelConfig) {
    setBusyCardIds((current) => ({ ...current, [config.id]: "testing" }));
    setCardAlerts((current) => ({
      ...current,
      [config.id]: {
        tone: "info",
        text: isZh ? "正在测试连接..." : "Testing connection..."
      }
    }));
    try {
      const result = await testModelConfig(config.id);
      setCardAlerts((current) => ({
        ...current,
        [config.id]: {
          tone: "success",
          text: isZh
            ? `连接正常 (${result.durationMs}ms)${result.output ? ` · ${result.output}` : ""}`
            : `Connected (${result.durationMs}ms)${result.output ? ` · ${result.output}` : ""}`
        }
      }));
    } catch (error) {
      setCardAlerts((current) => ({
        ...current,
        [config.id]: {
          tone: "danger",
          text:
            userError(error, locale, isZh ? "连接测试失败" : "Connection test failed")
        }
      }));
    } finally {
      setBusyCardIds((current) => {
        const next = { ...current };
        delete next[config.id];
        return next;
      });
    }
  }

  async function handleDeleteConfig(config: ModelConfig) {
    setBusyCardIds((current) => ({ ...current, [config.id]: "deleting" }));
    setPageAlert(null);
    try {
      const nextSettings = await deleteModelConfig(config.id);
      onExecutionSettingsUpdated(nextSettings);
      setCardAlerts((current) => {
        const next = { ...current };
        delete next[config.id];
        return next;
      });
      setPageAlert({
        tone: "success",
        text: isZh
          ? `已删除模型配置「${config.name}」。`
          : `Deleted model configuration "${config.name}".`
      });
    } catch (error) {
      setPageAlert({
        tone: "danger",
        text:
          userError(error, locale, isZh ? "删除配置失败" : "Failed to delete configuration")
      });
    } finally {
      setBusyCardIds((current) => {
        const next = { ...current };
        delete next[config.id];
        return next;
      });
    }
  }

  async function handleSaveGuardrails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingGuardrails(true);
    setPageAlert(null);
    try {
      const updated = await updateExecutionSettings({
        maxWorkflowDurationSeconds,
        nodeTimeoutSeconds
      });
      onExecutionSettingsUpdated(updated);
      setPageAlert({
        tone: "success",
        text: isZh ? "执行护栏配置已保存。" : "Execution guardrails saved."
      });
    } catch (error) {
      setPageAlert({
        tone: "danger",
        text:
          userError(error, locale, isZh ? "保存执行护栏失败" : "Failed to save execution guardrails")
      });
    } finally {
      setSavingGuardrails(false);
    }
  }

  return (
    <div className="settings-form model-config-page">
      <section
        className="settings-section"
        id="settings-model"
        aria-labelledby="settings-model-heading"
      >
        <div className="forge-panel-header-row model-config-header-row">
          <div className="section-heading">
            <p className="studio-label">
              {isZh ? "执行能力" : "Execution capability"}
            </p>
            <h3 id="settings-model-heading">
              {isZh ? "模型配置" : "Model settings"}
            </h3>
            <p>
              {isZh
                ? "统一管理已配置的模型。本机 CLI（免 Key）与模型 API（API Key）均为模型配置，可随时新增、测试或切换默认模型。"
                : "Manage all configured models in one place. Both Local CLIs and API Key endpoints are unified model configurations."}
            </p>
          </div>
          <div className="model-config-header-actions">
            <button
              className="button-secondary"
              disabled={detectingLocalClis}
              onClick={() => void onRefreshLocalClis()}
              type="button"
            >
              {detectingLocalClis
                ? isZh
                  ? "检测中..."
                  : "Scanning..."
                : isZh
                  ? "检测本机 CLI"
                  : "Scan Local CLIs"}
            </button>
            <button onClick={() => openNewEditor("local-cli")} type="button">
              {isZh ? "+ 新增模型配置" : "+ Add model"}
            </button>
          </div>
        </div>

        {pageAlert ? (
          <div className={`loop-inline-alert tone-${pageAlert.tone}`}>
            {pageAlert.text}
          </div>
        ) : null}

        {/* Configured Models List (Primary View) */}
        <div className="model-config-list-header">
          <div className="model-config-list-title">
            <strong>{isZh ? "已配置的模型" : "Configured models"}</strong>
            <span className="model-config-count">
              {isZh ? `${modelConfigs.length} 项` : `${modelConfigs.length} total`}
            </span>
          </div>
          {modelConfigs.length > 0 ? (
            <div
              className="model-config-filter-pills"
              role="group"
              aria-label={isZh ? "筛选模型类型" : "Filter model configurations"}
            >
              <button
                aria-pressed={filter === "all"}
                className="model-config-filter-pill"
                onClick={() => setFilter("all")}
                type="button"
              >
                {isZh
                  ? `全部 (${modelConfigs.length})`
                  : `All (${modelConfigs.length})`}
              </button>
              <button
                aria-pressed={filter === "local-cli"}
                className="model-config-filter-pill"
                onClick={() => setFilter("local-cli")}
                type="button"
              >
                {isZh ? `本机 CLI (${cliCount})` : `Local CLI (${cliCount})`}
              </button>
              <button
                aria-pressed={filter === "model-api"}
                className="model-config-filter-pill"
                onClick={() => setFilter("model-api")}
                type="button"
              >
                {isZh ? `模型 API (${apiCount})` : `Model API (${apiCount})`}
              </button>
            </div>
          ) : null}
        </div>

        {filteredConfigs.length > 0 ? (
          <div className="model-config-list" data-testid="model-config-list">
            {filteredConfigs.map((config) => (
              <ModelConfigCard
                key={config.id}
                config={config}
                effectiveLocalClis={effectiveLocalClis}
                cliInfo={config.kind === "local-cli" && config.localCliPreset
                  ? cliById.get(config.localCliPreset as LocalCliPresetId)
                  : undefined}
                isDefault={config.id === activeDefaultId}
                isZh={isZh}
                busyAction={busyCardIds[config.id]}
                cardAlert={cardAlerts[config.id]}
                handleSetDefault={handleSetDefault}
                handleTestSavedConfig={handleTestSavedConfig}
                openEditEditor={openEditEditor}
                handleDeleteConfig={handleDeleteConfig}
              />
            ))}
          </div>
        ) : (
          <div className="model-config-empty" data-testid="model-config-empty">
            <strong>
              {modelConfigs.length === 0
                ? isZh
                  ? "尚未配置任何模型"
                  : "No model configurations yet"
                : isZh
                  ? "当前筛选条件下没有模型配置"
                  : "No model configurations match this filter"}
            </strong>
            <p>
              {modelConfigs.length === 0
                ? isZh
                  ? "本机已安装的 AI CLI（免 API Key）和模型 API（API Key）都可以作为模型配置统一管理。点击下方按钮新增第一个模型配置。"
                  : "Add a Local CLI (no API key required) or a Model API endpoint to start running tasks and workflows."
                : isZh
                  ? "切换筛选条件或新增对应类型的模型配置。"
                  : "Switch the filter or add a new configuration."}
            </p>
            <div className="model-config-empty-actions">
              <button
                onClick={() =>
                  openNewEditor(filter === "model-api" ? "model-api" : "local-cli")
                }
                type="button"
              >
                {isZh ? "+ 新增模型配置" : "+ Add model"}
              </button>
            </div>
          </div>
        )}

        {/* Quick-add strip for detected installed Local CLIs not yet configured */}
        {unaddedInstalledClis.length > 0 ? (
          <div
            className="model-config-detected-strip"
            data-testid="detected-cli-quick-add"
          >
            <div className="model-config-detected-copy">
              <strong>
                {isZh
                  ? "本机已检测到以下免 Key CLI"
                  : "Detected installed Local CLIs"}
              </strong>
              <span>
                {isZh
                  ? "点击即可一键加入模型配置列表"
                  : "Click to add directly to your model configurations"}
              </span>
            </div>
            <div className="model-config-detected-chips">
              {unaddedInstalledClis.map((cli) => {
                const adding = Boolean(busyCardIds[`quick:${cli.id}`]);
                return (
                  <button
                    className="button-secondary model-config-quick-add-btn"
                    disabled={adding}
                    key={cli.id}
                    onClick={() => void handleQuickAddCli(cli)}
                    type="button"
                  >
                    <span>{adding ? "..." : `+ ${cli.name}`}</span>
                    {cli.version ? <code>{cli.version}</code> : null}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Execution Guardrails (compact collapsible section) */}
        <details className="model-config-guardrails">
          <summary>
            <span>{isZh ? "执行护栏（超时与运行时长上限）" : "Execution guardrails"}</span>
            <code>
              {isZh
                ? `单节点 ${nodeTimeoutSeconds}s · 工作流上限 ${maxWorkflowDurationSeconds}s`
                : `Node ${nodeTimeoutSeconds}s · Workflow max ${maxWorkflowDurationSeconds}s`}
            </code>
          </summary>
          <form
            className="model-config-guardrails-form"
            onSubmit={handleSaveGuardrails}
          >
            <div className="settings-grid">
              <label>
                {isZh
                  ? "单节点超时熔断（秒）"
                  : "Node timeout guardrail (seconds)"}
                <input
                  max={86400}
                  min={10}
                  onChange={(event) =>
                    setNodeTimeoutSeconds(Number(event.target.value) || 600)
                  }
                  type="number"
                  value={nodeTimeoutSeconds}
                />
              </label>
              <label>
                {isZh
                  ? "工作流总时长上限（秒）"
                  : "Workflow max duration (seconds)"}
                <input
                  max={86400}
                  min={30}
                  onChange={(event) =>
                    setMaxWorkflowDurationSeconds(
                      Number(event.target.value) || 3600
                    )
                  }
                  type="number"
                  value={maxWorkflowDurationSeconds}
                />
              </label>
            </div>
            <div className="settings-actions settings-actions-end">
              <button
                className="button-secondary"
                disabled={savingGuardrails}
                type="submit"
              >
                {savingGuardrails
                  ? isZh
                    ? "保存中..."
                    : "Saving..."
                  : isZh
                    ? "保存护栏设置"
                    : "Save guardrails"}
              </button>
            </div>
          </form>
        </details>
      </section>

      <ModelConfigEditor
        editor={editor}
        isZh={isZh}
        effectiveLocalClis={effectiveLocalClis}
        detectingLocalClis={detectingLocalClis}
        onRefreshLocalClis={onRefreshLocalClis}
      />
    </div>
  );
}
