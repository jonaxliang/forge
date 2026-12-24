import { normalizeExecutorType } from "./values.js";
import { type ExecutionSettingsRow } from "../schema/index.js";
import { modelProviderDefaults } from "../model-providers.js";
import type { LocalCliPermissionMode, ModelProviderKind } from "../domain.js";
import type { ExecutionSettings, ModelConfig } from "../contracts.js";

function parseModelConfigs(row: ExecutionSettingsRow): {
  defaultModelConfigId: string;
  modelConfigs: ModelConfig[];
} {
  const raw = row.modelConfigsJson?.trim() ?? "";

  if (raw !== "") {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const modelConfigs = parsed
          .filter(
            (item): item is ModelConfig =>
              Boolean(item) &&
              typeof item === "object" &&
              typeof item.id === "string" &&
              typeof item.name === "string" &&
              (item.kind === "local-cli" || item.kind === "model-api")
          )
          .map((item) => ({
            ...item,
            createdAt: item.createdAt || row.createdAt,
            updatedAt: item.updatedAt || row.updatedAt
          }));
        const storedDefault = row.defaultModelConfigId?.trim() ?? "";
        const defaultModelConfigId = modelConfigs.some(
          (item) => item.id === storedDefault
        )
          ? storedDefault
          : modelConfigs[0]?.id ?? "";
        return { defaultModelConfigId, modelConfigs };
      }
    } catch {
      // Fall through to legacy backfill if JSON is malformed.
    }
  }

  const migrated: ModelConfig[] = [];
  const provider = (row.modelProvider as ModelProviderKind) || "openai-compatible";
  const providerDefaults =
    modelProviderDefaults[provider] ?? modelProviderDefaults["openai-compatible"];
  const hasApiConfig =
    Boolean(row.modelApiKey?.trim()) || !providerDefaults.requiresApiKey;

  if (hasApiConfig) {
    migrated.push({
      createdAt: row.createdAt,
      id: "mc_legacy_api",
      kind: "model-api",
      modelApiKey: row.modelApiKey,
      modelBaseUrl: row.modelBaseUrl || providerDefaults.baseUrl,
      modelName: row.modelName || providerDefaults.modelName,
      modelProvider: provider,
      name: row.modelName?.trim() || provider,
      updatedAt: row.updatedAt
    });
  }

  const cliPreset = row.defaultLocalCliPreset?.trim() ?? "";
  const cliCommandOverride = row.localCliCommandOverride?.trim() ?? "";
  if (cliPreset || cliCommandOverride) {
    migrated.push({
      createdAt: row.createdAt,
      id: "mc_legacy_cli",
      kind: "local-cli",
      localCliCommandOverride: cliCommandOverride,
      localCliExtraArgs: row.localCliExtraArgs ?? "",
      localCliModel: row.localCliModel ?? "",
      localCliPermissionMode:
        (row.localCliPermissionMode as LocalCliPermissionMode | null) ??
        "auto-approve",
      localCliPreset: cliPreset || "custom",
      name: cliPreset || "Custom CLI",
      updatedAt: row.updatedAt
    });
  }

  const defaultExecutorType = normalizeExecutorType(
    row.defaultExecutorType,
    row.defaultLocalCliPreset
  );
  const preferred =
    migrated.find((item) => item.kind === defaultExecutorType) ?? migrated[0];

  return {
    defaultModelConfigId: preferred?.id ?? "",
    modelConfigs: migrated
  };
}

export function toExecutionSettings(row: ExecutionSettingsRow): ExecutionSettings {
  const { defaultModelConfigId, modelConfigs } = parseModelConfigs(row);

  return {
    createdAt: row.createdAt,
    defaultExecutorType: normalizeExecutorType(
      row.defaultExecutorType,
      row.defaultLocalCliPreset
    ),
    defaultLocalCliPreset: row.defaultLocalCliPreset ?? "",
    defaultModelConfigId,
    id: "default",
    localCliCommandOverride: row.localCliCommandOverride ?? "",
    localCliExtraArgs: row.localCliExtraArgs ?? "",
    localCliModel: row.localCliModel ?? "",
    localCliPermissionMode:
      (row.localCliPermissionMode as LocalCliPermissionMode | null) ??
      "auto-approve",
    maxWorkflowDurationSeconds: row.maxWorkflowDurationSeconds ?? 3600,
    modelApiKey: row.modelApiKey,
    modelBaseUrl: row.modelBaseUrl,
    modelConfigs,
    modelName: row.modelName,
    modelProvider: row.modelProvider as ModelProviderKind,
    nodeTimeoutSeconds: row.nodeTimeoutSeconds ?? 600,
    dynamicStrategy: row.dynamicStrategy,
    updatedAt: row.updatedAt
  };
}
