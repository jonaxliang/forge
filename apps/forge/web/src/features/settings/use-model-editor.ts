import { useState, type FormEvent } from "react";
import {
  createModelConfig, testLocalCli, testModelApi, updateModelConfig,
  type DetectedLocalCli, type ExecutorType, type ModelConfig
} from "@forge/sdk";
import { userError } from "../../shared/user-error";
import {
  createEditEditorDraft, createNewEditorDraft, type EditorDraft,
  type InlineAlert, type ModelConfigSettingsPanelProps
} from "./model-config";

type EditorOptions = Pick<ModelConfigSettingsPanelProps,
  "locale" | "initialEditorKind" | "selectedProject" | "onExecutionSettingsUpdated"
> & {
  effectiveLocalClis: DetectedLocalCli[];
  isFirstConfig: boolean;
  activeDefaultId: string;
  setPageAlert: (alert: InlineAlert | null) => void;
};

export function useModelEditor({
  locale, initialEditorKind, selectedProject, onExecutionSettingsUpdated,
  effectiveLocalClis, isFirstConfig, activeDefaultId, setPageAlert
}: EditorOptions) {
  const isZh = locale === "zh";
  const [editorDraft, setEditorDraft] = useState<EditorDraft | null>(() =>
    initialEditorKind
      ? createNewEditorDraft(
          initialEditorKind,
          effectiveLocalClis,
          isFirstConfig
        )
      : null
  );
  const [editorAlert, setEditorAlert] = useState<InlineAlert | null>(null);
  const [editorBusy, setEditorBusy] = useState<"testing" | "saving" | null>(null);

  function openNewEditor(kind: ExecutorType = "local-cli") {
    setEditorAlert(null);
    setEditorDraft(
      createNewEditorDraft(kind, effectiveLocalClis, isFirstConfig)
    );
  }

  function openEditEditor(config: ModelConfig) {
    setEditorAlert(null);
    setEditorDraft(
      createEditEditorDraft(config, config.id === activeDefaultId)
    );
  }

  function closeEditor() {
    if (editorBusy) {
      return;
    }
    setEditorDraft(null);
    setEditorAlert(null);
  }

  async function handleTestEditorDraft() {
    if (!editorDraft) {
      return;
    }
    setEditorBusy("testing");
    setEditorAlert({
      tone: "info",
      text: isZh ? "正在测试连接..." : "Testing connection..."
    });
    try {
      if (editorDraft.kind === "local-cli") {
        const result = await testLocalCli({
          commandOverride: editorDraft.localCliCommandOverride.trim() || undefined,
          extraArgs: editorDraft.localCliExtraArgs.trim() || undefined,
          model: editorDraft.localCliModel.trim() || undefined,
          permissionMode: editorDraft.localCliPermissionMode,
          presetId: editorDraft.localCliPreset
        });
        setEditorAlert({
          tone: "success",
          text: isZh
            ? `本机 CLI 连接成功 (${result.durationMs}ms)：${result.output || "ok"}`
            : `Local CLI connected (${result.durationMs}ms): ${result.output || "ok"}`
        });
      } else {
        await testModelApi({
          modelApiKey: editorDraft.modelApiKey.trim() || undefined,
          modelBaseUrl: editorDraft.modelBaseUrl.trim(),
          modelConfigId: editorDraft.editingId ?? undefined,
          modelName: editorDraft.modelName.trim(),
          modelProvider: editorDraft.modelProvider
        });
        setEditorAlert({
          tone: "success",
          text: isZh ? "模型 API 连接测试通过。" : "Model API connection test succeeded."
        });
      }
    } catch (error) {
      setEditorAlert({
        tone: "danger",
        text:
          userError(error, locale, isZh ? "连接测试失败" : "Connection test failed")
      });
    } finally {
      setEditorBusy(null);
    }
  }

  async function handleSubmitEditor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editorDraft) {
      return;
    }
    const trimmedName = editorDraft.name.trim();
    if (!trimmedName) {
      setEditorAlert({
        tone: "danger",
        text: isZh ? "请填写配置名称。" : "Please enter a configuration name."
      });
      return;
    }

    setEditorBusy("saving");
    setEditorAlert(null);
    try {
      if (editorDraft.editingId) {
        const result = await updateModelConfig(editorDraft.editingId, {
          name: trimmedName,
          projectId: selectedProject?.id,
          setAsDefault: editorDraft.setAsDefault,
          ...(editorDraft.kind === "local-cli"
            ? {
                localCliCommandOverride: editorDraft.localCliCommandOverride.trim(),
                localCliExtraArgs: editorDraft.localCliExtraArgs.trim(),
                localCliModel: editorDraft.localCliModel.trim(),
                localCliPermissionMode: editorDraft.localCliPermissionMode,
                localCliPreset: editorDraft.localCliPreset
              }
            : {
                modelApiKey: editorDraft.modelApiKey.trim() || undefined,
                modelBaseUrl: editorDraft.modelBaseUrl.trim(),
                modelName: editorDraft.modelName.trim(),
                modelProvider: editorDraft.modelProvider
              })
        });
        onExecutionSettingsUpdated(result.executionSettings);
        setPageAlert({
          tone: "success",
          text: isZh
            ? `模型配置「${result.modelConfig.name}」已更新。`
            : `Updated model configuration "${result.modelConfig.name}".`
        });
      } else {
        const result = await createModelConfig({
          kind: editorDraft.kind,
          name: trimmedName,
          projectId: selectedProject?.id,
          setAsDefault: editorDraft.setAsDefault,
          ...(editorDraft.kind === "local-cli"
            ? {
                localCliCommandOverride: editorDraft.localCliCommandOverride.trim(),
                localCliExtraArgs: editorDraft.localCliExtraArgs.trim(),
                localCliModel: editorDraft.localCliModel.trim(),
                localCliPermissionMode: editorDraft.localCliPermissionMode,
                localCliPreset: editorDraft.localCliPreset
              }
            : {
                modelApiKey: editorDraft.modelApiKey.trim(),
                modelBaseUrl: editorDraft.modelBaseUrl.trim(),
                modelName: editorDraft.modelName.trim(),
                modelProvider: editorDraft.modelProvider
              })
        });
        onExecutionSettingsUpdated(result.executionSettings);
        setPageAlert({
          tone: "success",
          text: isZh
            ? `已新增模型配置「${result.modelConfig.name}」。`
            : `Added model configuration "${result.modelConfig.name}".`
        });
      }

      setEditorDraft(null);
      setEditorAlert(null);
    } catch (error) {
      setEditorAlert({
        tone: "danger",
        text:
          userError(error, locale, isZh ? "保存模型配置失败" : "Failed to save model configuration")
      });
    } finally {
      setEditorBusy(null);
    }
  }

  return {
    editorDraft, setEditorDraft, editorAlert, setEditorAlert, editorBusy,
    openNewEditor, openEditEditor, closeEditor, handleTestEditorDraft, handleSubmitEditor
  };
}
