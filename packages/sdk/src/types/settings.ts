import type { LocalCliPermissionMode, LocalCliPresetId } from "@forge/core";

export type { LocalCliPermissionMode, LocalCliPresetId };

export type ExecutorType = "model-api" | "local-cli";

export type ModelProviderKind =
  | "openai-compatible"
  | "openai"
  | "anthropic"
  | "google"
  | "mistral"
  | "groq"
  | "deepseek"
  | "openrouter"
  | "ollama"
  | "lmstudio";

export type DetectedLocalCli = {
  id: LocalCliPresetId;
  name: string;
  description: string;
  binary: string;
  installed: boolean;
  resolvedPath: string | null;
  version: string | null;
  versionIssue?: "timeout" | "start" | "exit" | "empty";
  docsHint: string;
  supportsModelFlag: boolean;
  supportsAutoApprove: boolean;
};

export type LocalCliQuotaWindow = {
  group?: string | null;
  windowDurationMins: number | null;
  usedPercent: number;
  remainingPercent: number;
  resetsAt: number | null;
};

export type LocalCliQuotaCredits = {
  hasCredits: boolean;
  unlimited: boolean;
  balance: string | null;
};

export type LocalCliQuota = {
  presetId: LocalCliPresetId;
  planType: string | null;
  windows: LocalCliQuotaWindow[];
  credits: LocalCliQuotaCredits | null;
  fetchedAt: string;
};

export type LocalCliQuotaMap = Partial<Record<LocalCliPresetId, LocalCliQuota>>;

export type ModelConfig = {
  id: string;
  name: string;
  kind: ExecutorType;
  localCliPreset?: string;
  localCliCommandOverride?: string;
  localCliExtraArgs?: string;
  localCliModel?: string;
  localCliPermissionMode?: LocalCliPermissionMode;
  modelProvider?: ModelProviderKind;
  modelBaseUrl?: string;
  modelName?: string;
  apiKeyConfigured: boolean;
  configured: boolean;
  createdAt: string;
  updatedAt: string;
};

export type CreateModelConfigRequest = {
  name: string;
  kind: ExecutorType;
  localCliPreset?: string;
  localCliCommandOverride?: string;
  localCliExtraArgs?: string;
  localCliModel?: string;
  localCliPermissionMode?: LocalCliPermissionMode;
  modelProvider?: ModelProviderKind;
  modelBaseUrl?: string;
  modelName?: string;
  modelApiKey?: string;
  projectId?: string;
  setAsDefault?: boolean;
};

export type UpdateModelConfigRequest = {
  name?: string;
  localCliPreset?: string;
  localCliCommandOverride?: string;
  localCliExtraArgs?: string;
  localCliModel?: string;
  localCliPermissionMode?: LocalCliPermissionMode;
  modelProvider?: ModelProviderKind;
  modelBaseUrl?: string;
  modelName?: string;
  modelApiKey?: string;
  projectId?: string;
  setAsDefault?: boolean;
};

export type ExecutionSettings = {
  defaultExecutorType: ExecutorType;
  defaultModelConfigId?: string;
  modelConfigs?: ModelConfig[];
  defaultLocalCliPreset?: string;
  localCliCommandOverride?: string;
  localCliExtraArgs?: string;
  localCliModel?: string;
  localCliPermissionMode?: LocalCliPermissionMode;
  localCliConfigured?: boolean;
  nodeTimeoutSeconds?: number;
  dynamicStrategy?: boolean;
  maxWorkflowDurationSeconds?: number;
  modelProvider: ModelProviderKind;
  modelBaseUrl: string;
  modelName: string;
  modelConfigured: boolean;
  updatedAt: string;
};

export type UpdateExecutionSettingsRequest = Partial<{
  defaultExecutorType: ExecutorType;
  defaultModelConfigId: string;
  defaultLocalCliPreset: string;
  localCliCommandOverride: string;
  localCliExtraArgs: string;
  localCliModel: string;
  localCliPermissionMode: LocalCliPermissionMode;
  nodeTimeoutSeconds: number;
  dynamicStrategy: boolean;
  maxWorkflowDurationSeconds: number;
  modelProvider: ModelProviderKind;
  modelBaseUrl: string;
  modelName: string;
  modelApiKey: string;
}>;

export type TestLocalCliRequest = {
  presetId: LocalCliPresetId;
  commandOverride?: string;
  extraArgs?: string;
  model?: string;
  permissionMode?: LocalCliPermissionMode;
};

export type TestModelApiRequest = Partial<
  Pick<
    UpdateExecutionSettingsRequest,
    "modelApiKey" | "modelBaseUrl" | "modelName" | "modelProvider"
  >
> & {
  modelConfigId?: string;
};
