import type Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { initializeSqliteSchema } from "../migrations/sqlite.js";
import { nextTimestamp } from "../timestamp.js";
import { executionSettings } from "../schema/index.js";
import { modelProviderDefaults } from "../model-providers.js";
import type { ExecutorType, ModelProviderKind } from "../domain.js";
import type {
  CreateModelConfigInput,
  ExecutionSettings,
  ExecutionSettingsRepository,
  ModelConfig,
  UpdateModelConfigInput
} from "../contracts.js";
import { toExecutionSettings } from "../mappers/execution-settings-record.js";

async function ensureExecutionSettings(
  db: BetterSQLite3Database
): Promise<ExecutionSettings> {
  const existing = await db
    .select()
    .from(executionSettings)
    .where(eq(executionSettings.id, "default"))
    .get();

  if (existing) {
    return toExecutionSettings(existing);
  }

  const now = new Date().toISOString();
  const settings: ExecutionSettings = {
    createdAt: now,
    defaultExecutorType: "model-api",
    defaultLocalCliPreset: "",
    defaultModelConfigId: "",
    id: "default",
    localCliCommandOverride: "",
    localCliExtraArgs: "",
    localCliModel: "",
    localCliPermissionMode: "auto-approve",
    maxWorkflowDurationSeconds: 3600,
    modelApiKey: "",
    modelBaseUrl: modelProviderDefaults["openai-compatible"].baseUrl,
    modelConfigs: [],
    modelName: modelProviderDefaults["openai-compatible"].modelName,
    modelProvider: "openai-compatible",
    nodeTimeoutSeconds: 600,
    dynamicStrategy: false,
    updatedAt: now
  };

  await db
    .insert(executionSettings)
    .values({
      createdAt: settings.createdAt,
      defaultExecutorType: settings.defaultExecutorType,
      defaultLocalCliPreset: settings.defaultLocalCliPreset,
      defaultModelConfigId: settings.defaultModelConfigId,
      id: settings.id,
      localCliCommandOverride: settings.localCliCommandOverride,
      localCliExtraArgs: settings.localCliExtraArgs,
      localCliModel: settings.localCliModel,
      localCliPermissionMode: settings.localCliPermissionMode,
      maxWorkflowDurationSeconds: settings.maxWorkflowDurationSeconds,
      modelApiKey: settings.modelApiKey,
      modelBaseUrl: settings.modelBaseUrl,
      modelConfigsJson: "[]",
      modelName: settings.modelName,
      modelProvider: settings.modelProvider,
      nodeTimeoutSeconds: settings.nodeTimeoutSeconds,
      dynamicStrategy: settings.dynamicStrategy,
      updatedAt: settings.updatedAt
    })
    .run();

  return settings;
}

function applyModelConfigToLegacyFields(
  settings: ExecutionSettings,
  config: ModelConfig
): ExecutionSettings {
  if (config.kind === "local-cli") {
    return {
      ...settings,
      defaultExecutorType: "local-cli",
      defaultLocalCliPreset: config.localCliPreset ?? "",
      defaultModelConfigId: config.id,
      localCliCommandOverride: config.localCliCommandOverride ?? "",
      localCliExtraArgs: config.localCliExtraArgs ?? "",
      localCliModel: config.localCliModel ?? "",
      localCliPermissionMode: config.localCliPermissionMode ?? "auto-approve"
    };
  }

  const provider = config.modelProvider ?? "openai-compatible";
  const defaults = modelProviderDefaults[provider];

  return {
    ...settings,
    defaultExecutorType: "model-api",
    defaultModelConfigId: config.id,
    modelApiKey: config.modelApiKey ?? "",
    modelBaseUrl: config.modelBaseUrl?.trim() || defaults.baseUrl,
    modelName: config.modelName?.trim() || defaults.modelName,
    modelProvider: provider
  };
}

async function persistExecutionSettings(
  db: BetterSQLite3Database,
  updated: ExecutionSettings
): Promise<ExecutionSettings> {
  await db
    .update(executionSettings)
    .set({
      defaultExecutorType: updated.defaultExecutorType,
      defaultLocalCliPreset: updated.defaultLocalCliPreset,
      defaultModelConfigId: updated.defaultModelConfigId,
      localCliCommandOverride: updated.localCliCommandOverride,
      localCliExtraArgs: updated.localCliExtraArgs,
      localCliModel: updated.localCliModel,
      localCliPermissionMode: updated.localCliPermissionMode,
      maxWorkflowDurationSeconds: updated.maxWorkflowDurationSeconds,
      modelApiKey: updated.modelApiKey,
      modelBaseUrl: updated.modelBaseUrl,
      modelConfigsJson: JSON.stringify(updated.modelConfigs),
      modelName: updated.modelName,
      modelProvider: updated.modelProvider,
      nodeTimeoutSeconds: updated.nodeTimeoutSeconds,
      dynamicStrategy: updated.dynamicStrategy,
      updatedAt: updated.updatedAt
    })
    .where(eq(executionSettings.id, updated.id))
    .run();

  return updated;
}

function buildModelConfigName(input: {
  kind: ExecutorType;
  localCliPreset?: string;
  modelName?: string;
  modelProvider?: ModelProviderKind;
  name?: string;
}): string {
  const trimmed = input.name?.trim();
  if (trimmed) {
    return trimmed;
  }
  if (input.kind === "local-cli") {
    return input.localCliPreset?.trim() || "Custom CLI";
  }
  return input.modelName?.trim() || input.modelProvider || "Model API";
}

export function createExecutionSettingsRepository(
  sqlite: Database.Database
): ExecutionSettingsRepository {
  const db = drizzle(sqlite);
  initializeSqliteSchema(db, sqlite);

  return {
    async getExecutionSettings() {
      return ensureExecutionSettings(db);
    },

    async updateExecutionSettings(input) {
      const current = await ensureExecutionSettings(db);
      const updatedAt = nextTimestamp(current.updatedAt);
      const nextModelApiKey = input.modelApiKey?.trim();
      const defaultExecutorType =
        input.defaultExecutorType ?? current.defaultExecutorType;
      const modelProvider = input.modelProvider ?? current.modelProvider;
      const providerChanged =
        input.modelProvider !== undefined && input.modelProvider !== current.modelProvider;
      const providerDefaults = modelProviderDefaults[modelProvider];
      const modelBaseUrl =
        input.modelBaseUrl?.trim() ??
        (providerChanged ? providerDefaults.baseUrl : current.modelBaseUrl);
      const modelConnectionChanged =
        providerChanged || modelBaseUrl !== current.modelBaseUrl;
      const nextApiKey = nextModelApiKey
        ? nextModelApiKey
        : modelConnectionChanged
          ? ""
          : current.modelApiKey;
      const nextModelName =
        input.modelName?.trim() ??
        (providerChanged ? providerDefaults.modelName : current.modelName);
      const nextLocalCliPreset =
        input.defaultLocalCliPreset === undefined
          ? current.defaultLocalCliPreset
          : input.defaultLocalCliPreset.trim();
      const nextLocalCliCommandOverride =
        input.localCliCommandOverride === undefined
          ? current.localCliCommandOverride
          : input.localCliCommandOverride.trim();
      const nextLocalCliExtraArgs =
        input.localCliExtraArgs === undefined
          ? current.localCliExtraArgs
          : input.localCliExtraArgs.trim();
      const nextLocalCliModel =
        input.localCliModel === undefined
          ? current.localCliModel
          : input.localCliModel.trim();
      const nextLocalCliPermissionMode =
        input.localCliPermissionMode ?? current.localCliPermissionMode;

      const nextModelConfigs = [...current.modelConfigs];
      let nextDefaultModelConfigId =
        input.defaultModelConfigId !== undefined
          ? input.defaultModelConfigId.trim()
          : current.defaultModelConfigId;

      const touchedApi =
        input.modelProvider !== undefined ||
        input.modelBaseUrl !== undefined ||
        input.modelName !== undefined ||
        input.modelApiKey !== undefined;
      if (touchedApi) {
        const existingApiIndex = nextModelConfigs.findIndex(
          (item) =>
            item.kind === "model-api" &&
            (item.id === nextDefaultModelConfigId || item.id === "mc_legacy_api")
        );
        if (existingApiIndex >= 0) {
          const existing = nextModelConfigs[existingApiIndex]!;
          nextModelConfigs[existingApiIndex] = {
            ...existing,
            modelApiKey: nextApiKey,
            modelBaseUrl,
            modelName: nextModelName,
            modelProvider,
            updatedAt
          };
        } else if (nextApiKey || !providerDefaults.requiresApiKey) {
          const createdApi: ModelConfig = {
            createdAt: updatedAt,
            id: `mc_${randomUUID()}`,
            kind: "model-api",
            modelApiKey: nextApiKey,
            modelBaseUrl,
            modelName: nextModelName,
            modelProvider,
            name: buildModelConfigName({
              kind: "model-api",
              modelName: nextModelName,
              modelProvider
            }),
            updatedAt
          };
          nextModelConfigs.push(createdApi);
          if (!nextDefaultModelConfigId || defaultExecutorType === "model-api") {
            nextDefaultModelConfigId = createdApi.id;
          }
        }
      }

      const touchedCli =
        input.defaultLocalCliPreset !== undefined ||
        input.localCliCommandOverride !== undefined ||
        input.localCliExtraArgs !== undefined ||
        input.localCliModel !== undefined ||
        input.localCliPermissionMode !== undefined;
      if (touchedCli && (nextLocalCliPreset || nextLocalCliCommandOverride)) {
        const existingCliIndex = nextModelConfigs.findIndex(
          (item) =>
            item.kind === "local-cli" &&
            (item.localCliPreset === nextLocalCliPreset ||
              item.id === nextDefaultModelConfigId ||
              item.id === "mc_legacy_cli")
        );
        if (existingCliIndex >= 0) {
          const existing = nextModelConfigs[existingCliIndex]!;
          nextModelConfigs[existingCliIndex] = {
            ...existing,
            localCliCommandOverride: nextLocalCliCommandOverride,
            localCliExtraArgs: nextLocalCliExtraArgs,
            localCliModel: nextLocalCliModel,
            localCliPermissionMode: nextLocalCliPermissionMode,
            localCliPreset: nextLocalCliPreset || existing.localCliPreset || "custom",
            updatedAt
          };
        } else {
          const createdCli: ModelConfig = {
            createdAt: updatedAt,
            id: `mc_${randomUUID()}`,
            kind: "local-cli",
            localCliCommandOverride: nextLocalCliCommandOverride,
            localCliExtraArgs: nextLocalCliExtraArgs,
            localCliModel: nextLocalCliModel,
            localCliPermissionMode: nextLocalCliPermissionMode,
            localCliPreset: nextLocalCliPreset || "custom",
            name: buildModelConfigName({
              kind: "local-cli",
              localCliPreset: nextLocalCliPreset || "custom"
            }),
            updatedAt
          };
          nextModelConfigs.push(createdCli);
          if (!nextDefaultModelConfigId || defaultExecutorType === "local-cli") {
            nextDefaultModelConfigId = createdCli.id;
          }
        }
      }

      const updated: ExecutionSettings = {
        ...current,
        defaultExecutorType,
        defaultLocalCliPreset: nextLocalCliPreset,
        defaultModelConfigId: nextDefaultModelConfigId,
        localCliCommandOverride: nextLocalCliCommandOverride,
        localCliExtraArgs: nextLocalCliExtraArgs,
        localCliModel: nextLocalCliModel,
        localCliPermissionMode: nextLocalCliPermissionMode,
        maxWorkflowDurationSeconds:
          input.maxWorkflowDurationSeconds ?? current.maxWorkflowDurationSeconds,
        modelApiKey: nextApiKey,
        modelBaseUrl,
        modelConfigs: nextModelConfigs,
        modelName: nextModelName,
        modelProvider,
        nodeTimeoutSeconds:
          input.nodeTimeoutSeconds ?? current.nodeTimeoutSeconds,
        dynamicStrategy: input.dynamicStrategy ?? current.dynamicStrategy,
        updatedAt
      };

      return persistExecutionSettings(db, updated);
    },

    async createModelConfig(input: CreateModelConfigInput) {
      const current = await ensureExecutionSettings(db);
      const now = nextTimestamp(current.updatedAt);

      let modelConfig: ModelConfig;
      if (input.kind === "local-cli") {
        const preset = input.localCliPreset?.trim() || "claude";
        modelConfig = {
          createdAt: now,
          id: `mc_${randomUUID()}`,
          kind: "local-cli",
          localCliCommandOverride: input.localCliCommandOverride?.trim() ?? "",
          localCliExtraArgs: input.localCliExtraArgs?.trim() ?? "",
          localCliModel: input.localCliModel?.trim() ?? "",
          localCliPermissionMode: input.localCliPermissionMode ?? "auto-approve",
          localCliPreset: preset,
          name: buildModelConfigName({
            kind: "local-cli",
            localCliPreset: preset,
            name: input.name
          }),
          updatedAt: now
        };
      } else {
        const provider = input.modelProvider ?? "openai-compatible";
        const defaults = modelProviderDefaults[provider];
        const modelName = input.modelName?.trim() || defaults.modelName;
        const modelBaseUrl = input.modelBaseUrl?.trim() || defaults.baseUrl;
        modelConfig = {
          createdAt: now,
          id: `mc_${randomUUID()}`,
          kind: "model-api",
          modelApiKey: input.modelApiKey?.trim() ?? "",
          modelBaseUrl,
          modelName,
          modelProvider: provider,
          name: buildModelConfigName({
            kind: "model-api",
            modelName,
            modelProvider: provider,
            name: input.name
          }),
          updatedAt: now
        };
      }

      const nextConfigs = [...current.modelConfigs, modelConfig];
      const shouldBeDefault =
        Boolean(input.setAsDefault) ||
        !current.defaultModelConfigId ||
        !current.modelConfigs.some((item) => item.id === current.defaultModelConfigId);

      let updated: ExecutionSettings = {
        ...current,
        modelConfigs: nextConfigs,
        updatedAt: now
      };
      if (shouldBeDefault) {
        updated = applyModelConfigToLegacyFields(updated, modelConfig);
      }

      const saved = await persistExecutionSettings(db, updated);
      return {
        executionSettings: saved,
        modelConfig
      };
    },

    async updateModelConfig(input: UpdateModelConfigInput) {
      const current = await ensureExecutionSettings(db);
      const existingIndex = current.modelConfigs.findIndex(
        (item) => item.id === input.id
      );

      if (existingIndex === -1) {
        throw new Error("Model configuration was not found");
      }

      const existing = current.modelConfigs[existingIndex]!;
      const now = nextTimestamp(current.updatedAt);

      let updatedConfig: ModelConfig;
      if (existing.kind === "local-cli") {
        const preset =
          input.localCliPreset === undefined
            ? existing.localCliPreset ?? "claude"
            : input.localCliPreset.trim() || "custom";
        updatedConfig = {
          ...existing,
          localCliCommandOverride:
            input.localCliCommandOverride === undefined
              ? existing.localCliCommandOverride ?? ""
              : input.localCliCommandOverride.trim(),
          localCliExtraArgs:
            input.localCliExtraArgs === undefined
              ? existing.localCliExtraArgs ?? ""
              : input.localCliExtraArgs.trim(),
          localCliModel:
            input.localCliModel === undefined
              ? existing.localCliModel ?? ""
              : input.localCliModel.trim(),
          localCliPermissionMode:
            input.localCliPermissionMode ??
            existing.localCliPermissionMode ??
            "auto-approve",
          localCliPreset: preset,
          name: buildModelConfigName({
            kind: "local-cli",
            localCliPreset: preset,
            name: input.name ?? existing.name
          }),
          updatedAt: now
        };
      } else {
        const currentProvider = existing.modelProvider ?? "openai-compatible";
        const nextProvider = input.modelProvider ?? currentProvider;
        const providerChanged =
          input.modelProvider !== undefined && input.modelProvider !== currentProvider;
        const defaults = modelProviderDefaults[nextProvider];
        const nextBaseUrl =
          input.modelBaseUrl === undefined
            ? providerChanged
              ? defaults.baseUrl
              : existing.modelBaseUrl ?? defaults.baseUrl
            : input.modelBaseUrl.trim() || defaults.baseUrl;
        const nextModelName =
          input.modelName === undefined
            ? providerChanged
              ? defaults.modelName
              : existing.modelName ?? defaults.modelName
            : input.modelName.trim() || defaults.modelName;
        const connectionChanged =
          providerChanged || nextBaseUrl !== (existing.modelBaseUrl ?? "");
        const trimmedApiKey = input.modelApiKey?.trim();
        const nextApiKey = trimmedApiKey
          ? trimmedApiKey
          : connectionChanged
            ? ""
            : existing.modelApiKey ?? "";

        updatedConfig = {
          ...existing,
          modelApiKey: nextApiKey,
          modelBaseUrl: nextBaseUrl,
          modelName: nextModelName,
          modelProvider: nextProvider,
          name: buildModelConfigName({
            kind: "model-api",
            modelName: nextModelName,
            modelProvider: nextProvider,
            name: input.name ?? existing.name
          }),
          updatedAt: now
        };
      }

      const nextConfigs = current.modelConfigs.map((item) =>
        item.id === updatedConfig.id ? updatedConfig : item
      );
      const isDefault =
        Boolean(input.setAsDefault) ||
        current.defaultModelConfigId === updatedConfig.id;

      let updated: ExecutionSettings = {
        ...current,
        modelConfigs: nextConfigs,
        updatedAt: now
      };
      if (isDefault) {
        updated = applyModelConfigToLegacyFields(updated, updatedConfig);
      }

      const saved = await persistExecutionSettings(db, updated);
      return {
        executionSettings: saved,
        modelConfig: updatedConfig
      };
    },

    async deleteModelConfig(id: string) {
      const current = await ensureExecutionSettings(db);
      const exists = current.modelConfigs.some((item) => item.id === id);

      if (!exists) {
        throw new Error("Model configuration was not found");
      }

      const now = nextTimestamp(current.updatedAt);
      const remaining = current.modelConfigs.filter((item) => item.id !== id);
      let updated: ExecutionSettings = {
        ...current,
        modelConfigs: remaining,
        updatedAt: now
      };

      if (current.defaultModelConfigId === id) {
        const fallback = remaining[0];
        if (fallback) {
          updated = applyModelConfigToLegacyFields(updated, fallback);
        } else {
          const defaults = modelProviderDefaults["openai-compatible"];
          updated = {
            ...updated,
            defaultExecutorType: "model-api",
            defaultLocalCliPreset: "",
            defaultModelConfigId: "",
            localCliCommandOverride: "",
            localCliExtraArgs: "",
            localCliModel: "",
            modelApiKey: "",
            modelBaseUrl: defaults.baseUrl,
            modelName: defaults.modelName,
            modelProvider: "openai-compatible"
          };
        }
      }

      return persistExecutionSettings(db, updated);
    },

    async setDefaultModelConfig(id: string) {
      const current = await ensureExecutionSettings(db);
      const target = current.modelConfigs.find((item) => item.id === id);

      if (!target) {
        throw new Error("Model configuration was not found");
      }

      const now = nextTimestamp(current.updatedAt);
      const updated = applyModelConfigToLegacyFields(
        {
          ...current,
          updatedAt: now
        },
        target
      );

      return persistExecutionSettings(db, updated);
    }
  };
}
