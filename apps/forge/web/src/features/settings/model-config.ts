import type {
  DetectedLocalCli, ExecutionSettings, ExecutorType, LocalCliPermissionMode,
  LocalCliPresetId, ModelConfig, ModelProviderKind, Project
} from "@forge/sdk";
import {
  getModelSettingsForProviderChange,
  modelProviderOptions
} from "./model-settings";

export const FALLBACK_LOCAL_CLI_PRESETS: DetectedLocalCli[] = [
  {
    binary: "claude",
    description: "Anthropic Claude Code CLI (claude -p)",
    docsHint: "claude -p --output-format text",
    id: "claude",
    installed: false,
    name: "Claude Code",
    resolvedPath: null,
    supportsAutoApprove: true,
    supportsModelFlag: true,
    version: null
  },
  {
    binary: "codex",
    description: "OpenAI Codex CLI (codex exec)",
    docsHint: "codex exec --skip-git-repo-check -",
    id: "codex",
    installed: false,
    name: "Codex CLI",
    resolvedPath: null,
    supportsAutoApprove: true,
    supportsModelFlag: true,
    version: null
  },
  {
    binary: "opencode",
    description: "OpenCode CLI (opencode run)",
    docsHint: "opencode run <prompt>",
    id: "opencode",
    installed: false,
    name: "OpenCode",
    resolvedPath: null,
    supportsAutoApprove: false,
    supportsModelFlag: true,
    version: null
  },
  {
    binary: "agy",
    description: "Google Antigravity CLI (agy -p)",
    docsHint: "agy --output-format text -p='<prompt>'",
    id: "agy",
    installed: false,
    name: "Antigravity CLI",
    resolvedPath: null,
    supportsAutoApprove: true,
    supportsModelFlag: true,
    version: null
  },
  {
    binary: "gemini",
    description: "Google Gemini CLI (gemini -p)",
    docsHint: "gemini -p <prompt>",
    id: "gemini",
    installed: false,
    name: "Gemini CLI",
    resolvedPath: null,
    supportsAutoApprove: true,
    supportsModelFlag: true,
    version: null
  },
  {
    binary: "cursor",
    description: "Cursor CLI Agent (cursor agent -p)",
    docsHint: "cursor agent -p <prompt>",
    id: "cursor",
    installed: false,
    name: "Cursor Agent",
    resolvedPath: null,
    supportsAutoApprove: true,
    supportsModelFlag: false,
    version: null
  },
  {
    binary: "custom",
    description: "Custom executable or command template ({prompt} or stdin)",
    docsHint: "my-cli --prompt {prompt}",
    id: "custom",
    installed: false,
    name: "Custom Local CLI",
    resolvedPath: null,
    supportsAutoApprove: false,
    supportsModelFlag: false,
    version: null
  }
];

export function getProviderLabel(provider?: ModelProviderKind): string {
  if (!provider) {
    return "OpenAI-compatible";
  }
  return (
    modelProviderOptions.find((option) => option.value === provider)?.label ??
    provider
  );
}

export function getCliPresetLabel(
  presetId: string | undefined,
  localClis: DetectedLocalCli[]
): string {
  if (!presetId) {
    return "Custom Local CLI";
  }
  const found =
    localClis.find((cli) => cli.id === presetId) ??
    FALLBACK_LOCAL_CLI_PRESETS.find((cli) => cli.id === presetId);
  return found?.name ?? presetId;
}

export function deriveModelConfigsFromSettings(
  executionSettings: ExecutionSettings | null
): {
  defaultModelConfigId: string;
  modelConfigs: ModelConfig[];
} {
  if (!executionSettings) {
    return { defaultModelConfigId: "", modelConfigs: [] };
  }

  if (Array.isArray(executionSettings.modelConfigs)) {
    return {
      defaultModelConfigId:
        executionSettings.defaultModelConfigId ||
        executionSettings.modelConfigs[0]?.id ||
        "",
      modelConfigs: executionSettings.modelConfigs
    };
  }

  // Fallback for legacy fixtures where modelConfigs was not provided
  const derived: ModelConfig[] = [];
  if (
    executionSettings.modelConfigured ||
    executionSettings.modelProvider === "ollama" ||
    executionSettings.modelProvider === "lmstudio"
  ) {
    derived.push({
      apiKeyConfigured: Boolean(executionSettings.modelConfigured),
      configured: Boolean(executionSettings.modelConfigured),
      createdAt: executionSettings.updatedAt,
      id: "mc_legacy_api",
      kind: "model-api",
      modelBaseUrl: executionSettings.modelBaseUrl,
      modelName: executionSettings.modelName,
      modelProvider: executionSettings.modelProvider,
      name: `${getProviderLabel(executionSettings.modelProvider)} · ${executionSettings.modelName}`,
      updatedAt: executionSettings.updatedAt
    });
  }
  if (
    executionSettings.defaultLocalCliPreset ||
    executionSettings.localCliCommandOverride
  ) {
    const preset = executionSettings.defaultLocalCliPreset || "custom";
    derived.push({
      apiKeyConfigured: false,
      configured: true,
      createdAt: executionSettings.updatedAt,
      id: "mc_legacy_cli",
      kind: "local-cli",
      localCliCommandOverride: executionSettings.localCliCommandOverride ?? "",
      localCliExtraArgs: executionSettings.localCliExtraArgs ?? "",
      localCliModel: executionSettings.localCliModel ?? "",
      localCliPermissionMode:
        executionSettings.localCliPermissionMode ?? "auto-approve",
      localCliPreset: preset,
      name: getCliPresetLabel(preset, FALLBACK_LOCAL_CLI_PRESETS),
      updatedAt: executionSettings.updatedAt
    });
  }

  const preferred =
    derived.find((item) => item.kind === executionSettings.defaultExecutorType) ??
    derived[0];

  return {
    defaultModelConfigId: preferred?.id ?? "",
    modelConfigs: derived
  };
}

export type ModelConfigSettingsPanelProps = {
  locale: "zh" | "en";
  executionSettings: ExecutionSettings | null;
  localClis: DetectedLocalCli[];
  detectingLocalClis: boolean;
  selectedProject: Project | null;
  onRefreshLocalClis: () => Promise<void>;
  onExecutionSettingsUpdated: (
    nextSettings: ExecutionSettings,
    updatedProject?: Project
  ) => void;
  initialEditorKind?: ExecutorType | null;
};

export type InlineAlert = {
  tone: "info" | "success" | "danger";
  text: string;
};

export type EditorDraft = {
  editingId: string | null;
  kind: ExecutorType;
  name: string;
  nameManuallyEdited: boolean;
  // CLI fields
  localCliPreset: LocalCliPresetId;
  localCliCommandOverride: string;
  localCliExtraArgs: string;
  localCliModel: string;
  localCliPermissionMode: LocalCliPermissionMode;
  // API fields
  modelProvider: ModelProviderKind;
  modelBaseUrl: string;
  modelName: string;
  modelApiKey: string;
  hasStoredApiKey: boolean;
  isReplacingApiKey: boolean;
  setAsDefault: boolean;
};

export function createNewEditorDraft(
  kind: ExecutorType,
  localClis: DetectedLocalCli[],
  isFirstConfig: boolean
): EditorDraft {
  const presets = localClis.length > 0 ? localClis : FALLBACK_LOCAL_CLI_PRESETS;
  const firstInstalled = presets.find((cli) => cli.id !== "custom" && cli.installed);
  const defaultPreset = (firstInstalled?.id ?? "claude") as LocalCliPresetId;
  const defaultApi = getModelSettingsForProviderChange("deepseek");

  return {
    editingId: null,
    hasStoredApiKey: false,
    isReplacingApiKey: false,
    kind,
    localCliCommandOverride: "",
    localCliExtraArgs: "",
    localCliModel: "",
    localCliPermissionMode: "auto-approve",
    localCliPreset: defaultPreset,
    modelApiKey: "",
    modelBaseUrl: defaultApi.modelBaseUrl,
    modelName: defaultApi.modelName,
    modelProvider: defaultApi.modelProvider,
    name:
      kind === "local-cli"
        ? getCliPresetLabel(defaultPreset, presets)
        : `${getProviderLabel(defaultApi.modelProvider)} · ${defaultApi.modelName}`,
    nameManuallyEdited: false,
    setAsDefault: isFirstConfig
  };
}

export function createEditEditorDraft(
  config: ModelConfig,
  isDefault: boolean
): EditorDraft {
  const provider = config.modelProvider ?? "openai-compatible";
  const defaults = getModelSettingsForProviderChange(provider);

  return {
    editingId: config.id,
    hasStoredApiKey: config.apiKeyConfigured,
    isReplacingApiKey: false,
    kind: config.kind,
    localCliCommandOverride: config.localCliCommandOverride ?? "",
    localCliExtraArgs: config.localCliExtraArgs ?? "",
    localCliModel: config.localCliModel ?? "",
    localCliPermissionMode: config.localCliPermissionMode ?? "auto-approve",
    localCliPreset: (config.localCliPreset || "claude") as LocalCliPresetId,
    modelApiKey: "",
    modelBaseUrl: config.modelBaseUrl || defaults.modelBaseUrl,
    modelName: config.modelName || defaults.modelName,
    modelProvider: provider,
    name: config.name,
    nameManuallyEdited: true,
    setAsDefault: isDefault
  };
}
