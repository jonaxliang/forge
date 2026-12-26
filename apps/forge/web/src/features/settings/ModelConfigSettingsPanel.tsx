import { SegmentedControl, ForgeButton, ForgeCheckbox, ForgeDetails, ForgeDialog, ForgeForm, ForgeNumberInput, ForgeSummary } from "@forge/ui";
import { getMessages } from "../../i18n";
import { userError } from "../../shared/user-error";
import { ModelLogo } from "../../shared/components/ModelLogo";
import { MascotCue } from "../../shared/components/Feedback";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  createModelConfig, deleteModelConfig, listLocalCliQuotas, setDefaultModelConfig, testModelConfig,
  updateExecutionSettings, type DetectedLocalCli, type LocalCliPresetId, type LocalCliQuotaMap, type ModelConfig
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

const QUOTA_CAPABLE_PRESETS: readonly LocalCliPresetId[] = ["codex", "agy"];

export function ModelConfigSettingsPanel({
  locale,
  executionSettings,
  localClis,
  cliScanFailed,
  detectingLocalClis,
  selectedProject,
  onRefreshLocalClis,
  onExecutionSettingsUpdated,
  initialEditorKind = null,
  initialLocalCliQuotas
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
  const [localCliQuotas, setLocalCliQuotas] = useState<LocalCliQuotaMap>(
    initialLocalCliQuotas ?? {}
  );
  const [refreshingQuotasByPreset, setRefreshingQuotasByPreset] = useState<
    Partial<Record<LocalCliPresetId, boolean>>
  >({});

  const t = getMessages(locale);
  const [pendingDelete, setPendingDelete] = useState<ModelConfig | null>(null);
  const [guardAlert, setGuardAlert] = useState<InlineAlert | null>(null);
  const [nodeDraft, setNodeDraft] = useState<string>();
  const [workflowDraft, setWorkflowDraft] = useState<string>();
  const [dynamicDraft, setDynamicDraft] = useState<boolean>();
  const savedDynamic = executionSettings?.dynamicStrategy ?? false;
  const dynamicStrategy = dynamicDraft ?? savedDynamic;
  const savedNode = executionSettings?.nodeTimeoutSeconds ?? 600;
  const savedWorkflow = executionSettings?.maxWorkflowDurationSeconds ?? 3600;
  const nodeTimeoutSeconds = nodeDraft ?? String(savedNode);
  const maxWorkflowDurationSeconds = workflowDraft ?? String(savedWorkflow);
  const [savingGuardrails, setSavingGuardrails] = useState(false);

  const canSaveGuardrails = executionSettings?.updatedAt && !savingGuardrails &&
    nodeTimeoutSeconds !== "" && maxWorkflowDurationSeconds !== "" &&
    (dynamicStrategy !== savedDynamic || Number(nodeTimeoutSeconds) !== savedNode || Number(maxWorkflowDurationSeconds) !== savedWorkflow);

  const cliById = useMemo(
    () => new Map(effectiveLocalClis.map((cli) => [cli.id, cli])),
    [effectiveLocalClis]
  );

  const quotaPresets = useMemo(() => {
    const active = new Set<LocalCliPresetId>();
    for (const item of modelConfigs) {
      if (item.kind !== "local-cli" || !item.localCliPreset) continue;
      const presetId = item.localCliPreset as LocalCliPresetId;
      if (!QUOTA_CAPABLE_PRESETS.includes(presetId)) continue;
      if (localClis.length === 0 || cliById.get(presetId)?.installed) {
        active.add(presetId);
      }
    }
    return [...active].sort();
  }, [modelConfigs, localClis.length, cliById]);

  const quotaPresetsKey = quotaPresets.join(",");

  const loadLocalCliQuotas = useCallback(async (presets: LocalCliPresetId[], refresh = false) => {
    if (!presets.length) return;
    setRefreshingQuotasByPreset((current) => {
      const next = { ...current };
      for (const presetId of presets) next[presetId] = true;
      return next;
    });
    await Promise.all(
      presets.map(async (presetId) => {
        try {
          const next = await listLocalCliQuotas("", { presetId, refresh });
          setLocalCliQuotas((current) => {
            const updated = { ...current };
            if (next[presetId]) {
              updated[presetId] = next[presetId];
            } else {
              delete updated[presetId];
            }
            return updated;
          });
        } catch {
          // Quota lookup is optional; hide silently when unavailable.
        } finally {
          setRefreshingQuotasByPreset((current) => ({ ...current, [presetId]: false }));
        }
      })
    );
  }, []);

  useEffect(() => {
    if (!quotaPresetsKey || initialLocalCliQuotas) return;
    const presets = quotaPresetsKey.split(",") as LocalCliPresetId[];
    let cancelled = false;
    setRefreshingQuotasByPreset((current) => {
      const next = { ...current };
      for (const presetId of presets) next[presetId] = true;
      return next;
    });
    void Promise.all(
      presets.map(async (presetId) => {
        try {
          const next = await listLocalCliQuotas("", { presetId });
          if (cancelled) return;
          setLocalCliQuotas((current) => {
            const updated = { ...current };
            if (next[presetId]) {
              updated[presetId] = next[presetId];
            } else {
              delete updated[presetId];
            }
            return updated;
          });
        } catch {
          // Ignore unavailable quota lookups.
        } finally {
          if (!cancelled) {
            setRefreshingQuotasByPreset((current) => ({ ...current, [presetId]: false }));
          }
        }
      })
    );
    return () => {
      cancelled = true;
    };
  }, [quotaPresetsKey, initialLocalCliQuotas]);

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
        localCliPermissionMode: cli.supportsAutoApprove ? "auto-approve" : "default",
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
      if (config.kind === "local-cli") editor.recordTest(config, true);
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
      if (config.kind === "local-cli") editor.recordTest(config, false);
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
    if (!canSaveGuardrails) return;
    setSavingGuardrails(true);
    setGuardAlert(null);
    try {
      const updated = await updateExecutionSettings({
        ...(dynamicStrategy !== savedDynamic ? { dynamicStrategy } : {}),
        ...(Number(maxWorkflowDurationSeconds) !== savedWorkflow
          ? { maxWorkflowDurationSeconds: Number(maxWorkflowDurationSeconds) } : {}),
        ...(Number(nodeTimeoutSeconds) !== savedNode ? { nodeTimeoutSeconds: Number(nodeTimeoutSeconds) } : {})
      });
      onExecutionSettingsUpdated(updated);
      setNodeDraft(undefined);
      setWorkflowDraft(undefined);
      setDynamicDraft(undefined);
      setGuardAlert({
        tone: "success",
        text: isZh ? "执行护栏配置已保存。" : "Execution guardrails saved."
      });
    } catch (error) {
      setGuardAlert({
        tone: "danger",
        text:
          userError(error, locale, isZh ? "保存执行护栏失败" : "Failed to save execution guardrails")
      });
    } finally {
      setSavingGuardrails(false);
    }
  }

  if (executionSettings?.updatedAt === "") {
    return (
      <section id="settings-model" className="settings-section">
        <div role="alert" className="loop-inline-alert tone-danger">{t.settings.modelLoadFailed}</div>
        <ForgeButton onClick={() => window.location.reload()}>{t.settings.retryModelLoad}</ForgeButton>
      </section>
    );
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
            <h3 id="settings-model-heading">
              {isZh ? "模型配置" : "Model settings"}
            </h3>
            <p>
              {isZh
                ? "连接本机 CLI 或模型 API，测试连接并选择默认模型。"
                : "Connect a Local CLI or Model API, test it and choose a default model."}
            </p>
          </div>
          <div className="model-config-header-actions">
            <ForgeButton
              disabled={detectingLocalClis}
              onClick={() => {
                void onRefreshLocalClis();
                if (quotaPresets.length) {
                  void loadLocalCliQuotas(quotaPresets, true);
                }
              }}
              type="button"
            >
              {detectingLocalClis
                ? isZh
                  ? "检测中..."
                  : "Scanning..."
                : isZh
                  ? "检测本机 CLI"
                  : "Scan Local CLIs"}
            </ForgeButton>
            <ForgeButton variant="ember"
              onClick={() => openNewEditor(filter === "model-api" ? "model-api" : "local-cli")}>
              {isZh ? "+ 新增模型配置" : "+ Add model"}
            </ForgeButton>
          </div>
        </div>

        {cliScanFailed && !editor.editorDraft && <div role="alert" className="loop-inline-alert tone-danger">
          {isZh ? "本机 CLI 检测请求失败，请检查 Forge 服务后重新检测。" : "CLI scan failed. Check the Forge server and rescan."}
        </div>}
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
            <SegmentedControl<ModelConfigFilter>
              size="sm"
              aria-label={isZh ? "筛选模型类型" : "Filter model configurations"}
              value={filter}
              onChange={setFilter}
              options={[
                { value: "all", label: isZh ? "全部" : "All", badge: modelConfigs.length },
                { value: "local-cli", label: isZh ? "本机 CLI" : "Local CLI", badge: cliCount },
                { value: "model-api", label: isZh ? "模型 API" : "Model API", badge: apiCount }
              ]}
            />
          ) : null}
        </div>

        {filteredConfigs.length > 0 ? (
          <div className="model-config-list" data-testid="model-config-list">
            {filteredConfigs.map((config) => {
              const presetId = config.kind === "local-cli"
                ? (config.localCliPreset as LocalCliPresetId | undefined)
                : undefined;
              const quota = presetId ? localCliQuotas[presetId] : undefined;
              return (
                <ModelConfigCard
                  key={config.id}
                  config={config}
                  effectiveLocalClis={effectiveLocalClis}
                  cliInfo={presetId ? cliById.get(presetId) : undefined}
                  quota={quota}
                  refreshingQuota={presetId ? Boolean(refreshingQuotasByPreset[presetId]) : false}
                  onRefreshQuota={quota && presetId ? () => loadLocalCliQuotas([presetId], true) : undefined}
                  isDefault={config.id === activeDefaultId}
                  isZh={isZh}
                  busyAction={busyCardIds[config.id]}
                  cardAlert={cardAlerts[config.id]}
                  handleSetDefault={handleSetDefault}
                  handleTestSavedConfig={handleTestSavedConfig}
                  openEditEditor={openEditEditor}
                  onDelete={setPendingDelete}
                />
              );
            })}
          </div>
        ) : (
          <div className="model-config-empty" data-testid="model-config-empty">
            <MascotCue className="mascot-cue-empty" variant={modelConfigs.length ? "search" : "ready"} />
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
                  ? "可以直接添加已安装的本机 CLI，或使用 API Key 连接模型服务。"
                  : "Add a Local CLI or a Model API endpoint to start running tasks and workflows."
                : isZh
                  ? "切换筛选条件或新增对应类型的模型配置。"
                  : "Switch the filter or add a new configuration."}
            </p>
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
                  ? "本机已检测到以下本地 CLI"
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
                  <ForgeButton variant="secondary" size="sm"
                    className="model-config-quick-add-btn"
                    disabled={adding}
                    key={cli.id}
                    onClick={() => void handleQuickAddCli(cli)}
                    type="button"
                  >
                    <ModelLogo brand={cli.id} />
                    <span>{adding ? "..." : `+ ${cli.name}`}</span>
                    {cli.version ? <code>{cli.version}</code> : null}
                  </ForgeButton>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Execution Guardrails (compact collapsible section) */}
        <ForgeDetails className="model-config-guardrails">
          <ForgeSummary>
            <span>{isZh ? "执行护栏与动态策略" : "Execution guardrails and dynamic strategy"}</span>
            <code>
              {isZh
                ? `单节点 ${savedNode}s · 工作流上限 ${savedWorkflow}s`
                : `Node ${savedNode}s · Workflow max ${savedWorkflow}s`}
            </code>
          </ForgeSummary>
          <ForgeForm
            className="model-config-guardrails-form"
            onSubmit={handleSaveGuardrails}
          >
            <label className="model-config-default-checkbox">
              <ForgeCheckbox checked={dynamicStrategy} disabled={savingGuardrails || !executionSettings}
                onChange={event => {
                  setGuardAlert(null);
                  setDynamicDraft(event.target.checked);
                }} />
              {t.workspace.dynamicStrategyLabel}
            </label>
            <p className="form-helper">{t.workspace.dynamicStrategyHelp}</p>
            <div className="settings-grid">
              <label>
                {isZh
                  ? "单节点超时熔断（秒）"
                  : "Node timeout guardrail (seconds)"}
                <ForgeNumberInput
                  max={86400}
                  min={10}
                  required
                  disabled={savingGuardrails || !executionSettings}
                  onChange={(event) => {
                    setGuardAlert(null);
                    setNodeDraft(event.target.value);
                  }}
                  value={nodeTimeoutSeconds}
                />
              </label>
              <label>
                {isZh
                  ? "工作流总时长上限（秒）"
                  : "Workflow max duration (seconds)"}
                <ForgeNumberInput
                  max={86400}
                  min={30}
                  required
                  disabled={savingGuardrails || !executionSettings}
                  onChange={(event) => {
                    setGuardAlert(null);
                    setWorkflowDraft(event.target.value);
                  }}
                  value={maxWorkflowDurationSeconds}
                />
              </label>
            </div>
            <div className="settings-actions settings-actions-end">
              <ForgeButton
                variant="secondary"
                disabled={!canSaveGuardrails}
                type="submit"
              >
                {savingGuardrails
                  ? isZh
                    ? "保存中..."
                    : "Saving..."
                  : isZh
                    ? "保存护栏设置"
                    : "Save guardrails"}
              </ForgeButton>
            </div>
            {guardAlert && (
              <div role={guardAlert.tone === "danger" ? "alert" : "status"}
                className={`loop-inline-alert tone-${guardAlert.tone}`}>
                {guardAlert.text}
              </div>
            )}
          </ForgeForm>
        </ForgeDetails>
      </section>

      {pendingDelete && (
        <ForgeDialog open size="sm" title={t.settings.confirmDeleteModel}
          onClose={() => setPendingDelete(null)} closeLabel={t.workbench.close}
          footer={<>
            <ForgeButton onClick={() => setPendingDelete(null)}>{t.workspace.cancelRequirementAction}</ForgeButton>
            <ForgeButton variant="danger" onClick={() => {
              setPendingDelete(null);
              void handleDeleteConfig(pendingDelete);
            }}>{t.settings.confirmDeleteModel}</ForgeButton>
          </>}
        >
          {t.settings.deleteModelConfirm(pendingDelete.name)}
        </ForgeDialog>
      )}
      <ModelConfigEditor
        cliScanFailed={cliScanFailed}
        editor={editor}
        isZh={isZh}
        effectiveLocalClis={effectiveLocalClis}
        detectingLocalClis={detectingLocalClis}
        onRefreshLocalClis={onRefreshLocalClis}
      />
    </div>
  );
}
