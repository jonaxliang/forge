import { localCliPermissionModes, localCliPresetIds, type LocalCliPresetId } from "@forge/core";
import {
  executorTypes,
  modelProviderDefaults,
  modelProviderKinds,
  type ExecutionSettings,
  type ModelConfig
} from "@forge/db";
import { type Hono } from "hono";
import { z } from "zod";
import { getErrorMessage } from "../shared/errors.js";
import { applyModelConfigOverride, isModelConfigured } from "../execution/providers.js";
import { type Services } from "../server/services.js";

const updateExecutionSettingsSchema = z.object({
  dynamicStrategy: z.boolean().optional(),
  defaultExecutorType: z.enum(executorTypes).optional(),
  defaultLocalCliPreset: z.string().trim().optional(),
  defaultModelConfigId: z.string().trim().optional(),
  localCliCommandOverride: z.string().trim().optional(),
  localCliExtraArgs: z.string().trim().optional(),
  localCliModel: z.string().trim().optional(),
  localCliPermissionMode: z.enum(localCliPermissionModes).optional(),
  maxWorkflowDurationSeconds: z.number().int().min(30).max(86400).optional(),
  modelApiKey: z.string().trim().optional(),
  modelBaseUrl: z.string().trim().min(1).optional(),
  modelName: z.string().trim().min(1).optional(),
  modelProvider: z.enum(modelProviderKinds).optional(),
  nodeTimeoutSeconds: z.number().int().min(10).max(86400).optional()
});

const testModelApiSchema = updateExecutionSettingsSchema.extend({
  modelConfigId: z.string().trim().min(1).optional()
});

const createModelConfigSchema = z.object({
  kind: z.enum(executorTypes),
  localCliCommandOverride: z.string().trim().optional(),
  localCliExtraArgs: z.string().trim().optional(),
  localCliModel: z.string().trim().optional(),
  localCliPermissionMode: z.enum(localCliPermissionModes).optional(),
  localCliPreset: z.string().trim().optional(),
  modelApiKey: z.string().trim().optional(),
  modelBaseUrl: z.string().trim().min(1).optional(),
  modelName: z.string().trim().min(1).optional(),
  modelProvider: z.enum(modelProviderKinds).optional(),
  name: z.string().trim().min(1),
  projectId: z.string().trim().min(1).optional(),
  setAsDefault: z.boolean().optional()
});

const updateModelConfigSchema = z.object({
  localCliCommandOverride: z.string().trim().optional(),
  localCliExtraArgs: z.string().trim().optional(),
  localCliModel: z.string().trim().optional(),
  localCliPermissionMode: z.enum(localCliPermissionModes).optional(),
  localCliPreset: z.string().trim().optional(),
  modelApiKey: z.string().trim().optional(),
  modelBaseUrl: z.string().trim().min(1).optional(),
  modelName: z.string().trim().min(1).optional(),
  modelProvider: z.enum(modelProviderKinds).optional(),
  name: z.string().trim().min(1).optional(),
  projectId: z.string().trim().min(1).optional(),
  setAsDefault: z.boolean().optional()
});

const setDefaultModelConfigSchema = z.object({
  projectId: z.string().trim().min(1).optional()
});

const testLocalCliSchema = z.object({
  commandOverride: z.string().trim().optional(),
  extraArgs: z.string().trim().optional(),
  model: z.string().trim().optional(),
  permissionMode: z.enum(localCliPermissionModes).optional(),
  presetId: z.enum(localCliPresetIds)
});

function isModelConfigReady(config: ModelConfig): boolean {
  if (config.kind === "local-cli") {
    return Boolean(config.localCliPreset?.trim() || config.localCliCommandOverride?.trim());
  }
  const provider = config.modelProvider ?? "openai-compatible";
  const defaults =
    modelProviderDefaults[provider] ?? modelProviderDefaults["openai-compatible"];
  return !defaults.requiresApiKey || Boolean(config.modelApiKey?.trim());
}

function serializeModelConfig(config: ModelConfig) {
  return {
    apiKeyConfigured: Boolean(config.modelApiKey?.trim()),
    configured: isModelConfigReady(config),
    createdAt: config.createdAt,
    id: config.id,
    kind: config.kind,
    ...(config.kind === "local-cli"
      ? {
          localCliCommandOverride: config.localCliCommandOverride ?? "",
          localCliExtraArgs: config.localCliExtraArgs ?? "",
          localCliModel: config.localCliModel ?? "",
          localCliPermissionMode: config.localCliPermissionMode ?? "auto-approve",
          localCliPreset: config.localCliPreset ?? "custom"
        }
      : {
          modelBaseUrl: config.modelBaseUrl ?? "",
          modelName: config.modelName ?? "",
          modelProvider: config.modelProvider ?? "openai-compatible"
        }),
    name: config.name,
    updatedAt: config.updatedAt
  };
}

function serializeExecutionSettings(settings: ExecutionSettings) {
  const hasModelConfigs = settings.modelConfigs.length > 0;
  return {
    defaultExecutorType: settings.defaultExecutorType,
    defaultLocalCliPreset: settings.defaultLocalCliPreset,
    defaultModelConfigId: settings.defaultModelConfigId,
    localCliCommandOverride: settings.localCliCommandOverride,
    localCliConfigured: settings.modelConfigs.some((item) => item.kind === "local-cli"),
    localCliExtraArgs: settings.localCliExtraArgs,
    localCliModel: settings.localCliModel,
    localCliPermissionMode: settings.localCliPermissionMode,
    maxWorkflowDurationSeconds: settings.maxWorkflowDurationSeconds,
    modelBaseUrl: settings.modelBaseUrl,
    modelConfigs: settings.modelConfigs.map(serializeModelConfig),
    modelConfigured: hasModelConfigs
      ? settings.modelConfigs.some((item) => item.kind === "model-api" && isModelConfigReady(item))
      : false,
    modelName: settings.modelName,
    modelProvider: settings.modelProvider,
    nodeTimeoutSeconds: settings.nodeTimeoutSeconds,
    dynamicStrategy: settings.dynamicStrategy,
    updatedAt: settings.updatedAt
  };
}

function createTransientModelSettings(
  current: ExecutionSettings,
  input: z.infer<typeof updateExecutionSettingsSchema>
): ExecutionSettings {
  const nextModelProvider = input.modelProvider ?? current.modelProvider;
  const providerChanged =
    input.modelProvider !== undefined && input.modelProvider !== current.modelProvider;
  const providerDefaults = modelProviderDefaults[nextModelProvider];
  const nextModelApiKey = input.modelApiKey?.trim();
  const nextModelBaseUrl =
    input.modelBaseUrl?.trim() ??
    (providerChanged ? providerDefaults.baseUrl : current.modelBaseUrl);
  const connectionChanged =
    providerChanged || nextModelBaseUrl !== current.modelBaseUrl;

  return {
    ...current,
    modelApiKey: nextModelApiKey
      ? nextModelApiKey
      : connectionChanged
        ? ""
        : current.modelApiKey,
    modelBaseUrl: nextModelBaseUrl,
    modelName:
      input.modelName?.trim() ??
      (providerChanged ? providerDefaults.modelName : current.modelName),
    modelProvider: nextModelProvider
  };
}

const scanCliSchema = z.object({
  presetId: z.enum(localCliPresetIds).optional(),
  includeVersion: z.enum(["true", "false"]).optional(),
  refresh: z.enum(["true", "false"]).optional()
});

const quotaCliSchema = z.object({
  presetId: z.enum(localCliPresetIds).optional(),
  refresh: z.enum(["true", "false"]).optional()
});

function validateCliReply(result: { stdout: string; exitCode: number }) {
  if (result.exitCode !== 0 || result.stdout.trim().toLowerCase() !== "ok") {
    throw new Error(result.stdout.trim() ? "CLI did not return the expected reply (ok)." : "CLI returned no output.");
  }
}

export function registerSettingsRoutes(api: Hono, { executionSettings, projects, detectLocalClis, readLocalCliQuotas, runLocalCliPrompt, testModelApi }: Services) {
  api.get("/local-clis", async (c) => {
    const query = scanCliSchema.safeParse(c.req.query());
    if (!query.success) return c.json({ error: "Invalid CLI scan options" }, 400);
    const { presetId, includeVersion, refresh } = query.data;
    const detected = await detectLocalClis({
      presetId, includeVersion: includeVersion !== "false", refresh: refresh === "true"
    });
    return c.json({ localClis: detected.filter(cli => !presetId || cli.id === presetId) });
  });

  api.get("/local-clis/quota", async (c) => {
    const query = quotaCliSchema.safeParse(c.req.query());
    if (!query.success) return c.json({ error: "Invalid CLI quota options" }, 400);
    const { presetId, refresh } = query.data;
    const quotas = await readLocalCliQuotas({
      presetId,
      refresh: refresh === "true"
    });
    return c.json({ quotas });
  });

  api.post("/local-clis/test", async (c) => {
    const payload = testLocalCliSchema.safeParse(
      await c.req.json().catch(() => null)
    );

    if (!payload.success) {
      return c.json({ error: "Invalid Local CLI test payload", ok: false }, 400);
    }

    try {
      const result = await runLocalCliPrompt({
        commandOverride: payload.data.commandOverride,
        extraArgs: payload.data.extraArgs,
        model: payload.data.model,
        permissionMode: payload.data.permissionMode,
        presetId: payload.data.presetId,
        prompt: "Reply with exactly: ok",
        timeoutMs: 30_000
      });
      validateCliReply(result);

      return c.json({
        durationMs: result.durationMs,
        ok: true,
        output: result.stdout.slice(0, 300)
      });
    } catch (error) {
      return c.json({ error: getErrorMessage(error), ok: false }, 400);
    }
  });

  api.get("/execution-settings", async (c) => {
    return c.json({
      executionSettings: serializeExecutionSettings(
        await executionSettings.getExecutionSettings()
      )
    });
  });

  api.patch("/execution-settings", async (c) => {
    const payload = updateExecutionSettingsSchema.safeParse(
      await c.req.json().catch(() => null)
    );

    if (!payload.success) {
      return c.json({ error: "Invalid execution settings payload" }, 400);
    }

    return c.json({
      executionSettings: serializeExecutionSettings(
        await executionSettings.updateExecutionSettings(payload.data)
      )
    });
  });

  api.post("/execution-settings/model/test", async (c) => {
    const payload = testModelApiSchema.safeParse(
      await c.req.json().catch(() => null)
    );

    if (!payload.success) {
      return c.json({ error: "Invalid model API test payload", ok: false }, 400);
    }

    const currentSettings = await executionSettings.getExecutionSettings();
    const baseSettings = payload.data.modelConfigId
      ? applyModelConfigOverride(
          currentSettings,
          currentSettings.modelConfigs.find(
            (item) => item.id === payload.data.modelConfigId
          )
        )
      : currentSettings;
    const settings = createTransientModelSettings(baseSettings, payload.data);

    try {
      if (!isModelConfigured(settings)) {
        throw new Error("Model API key is required for this provider");
      }

      await testModelApi(settings);

      return c.json({ ok: true });
    } catch (error) {
      return c.json({ error: getErrorMessage(error), ok: false }, 400);
    }
  });

  api.post("/execution-settings/models", async (c) => {
    const payload = createModelConfigSchema.safeParse(
      await c.req.json().catch(() => null)
    );

    if (!payload.success) {
      return c.json({ error: "Invalid model configuration payload" }, 400);
    }

    try {
      const { projectId, ...createInput } = payload.data;
      const result = await executionSettings.createModelConfig(createInput);

      if (
        projectId &&
        result.executionSettings.defaultModelConfigId === result.modelConfig.id
      ) {
        await projects
          .updateProject({
            defaultExecutorType: result.modelConfig.kind,
            defaultLocalCliPreset:
              result.modelConfig.kind === "local-cli"
                ? result.modelConfig.localCliPreset ?? null
                : null,
            id: projectId
          })
          .catch(() => undefined);
      }

      return c.json(
        {
          executionSettings: serializeExecutionSettings(result.executionSettings),
          modelConfig: serializeModelConfig(result.modelConfig)
        },
        201
      );
    } catch (error) {
      return c.json({ error: getErrorMessage(error) }, 400);
    }
  });

  api.patch("/execution-settings/models/:id", async (c) => {
    const payload = updateModelConfigSchema.safeParse(
      await c.req.json().catch(() => null)
    );

    if (!payload.success) {
      return c.json({ error: "Invalid model configuration update payload" }, 400);
    }

    try {
      const { projectId, ...updateInput } = payload.data;
      const result = await executionSettings.updateModelConfig({
        ...updateInput,
        id: c.req.param("id")
      });

      if (
        projectId &&
        result.executionSettings.defaultModelConfigId === result.modelConfig.id
      ) {
        await projects
          .updateProject({
            defaultExecutorType: result.modelConfig.kind,
            defaultLocalCliPreset:
              result.modelConfig.kind === "local-cli"
                ? result.modelConfig.localCliPreset ?? null
                : null,
            id: projectId
          })
          .catch(() => undefined);
      }

      return c.json({
        executionSettings: serializeExecutionSettings(result.executionSettings),
        modelConfig: serializeModelConfig(result.modelConfig)
      });
    } catch (error) {
      const message = getErrorMessage(error);
      return c.json(
        { error: message },
        message.includes("not found") ? 404 : 400
      );
    }
  });

  api.delete("/execution-settings/models/:id", async (c) => {
    try {
      const updated = await executionSettings.deleteModelConfig(c.req.param("id"));
      return c.json({
        executionSettings: serializeExecutionSettings(updated)
      });
    } catch (error) {
      const message = getErrorMessage(error);
      return c.json(
        { error: message },
        message.includes("not found") ? 404 : 400
      );
    }
  });

  api.post("/execution-settings/models/:id/default", async (c) => {
    const payload = setDefaultModelConfigSchema.safeParse(
      await c.req.json().catch(() => ({}))
    );

    if (!payload.success) {
      return c.json({ error: "Invalid default model payload" }, 400);
    }

    try {
      const updated = await executionSettings.setDefaultModelConfig(
        c.req.param("id")
      );
      const activeConfig = updated.modelConfigs.find(
        (item) => item.id === updated.defaultModelConfigId
      );

      let updatedProject = null;
      if (payload.data.projectId && activeConfig) {
        updatedProject = await projects
          .updateProject({
            defaultExecutorType: activeConfig.kind,
            defaultLocalCliPreset:
              activeConfig.kind === "local-cli"
                ? activeConfig.localCliPreset ?? null
                : null,
            id: payload.data.projectId
          })
          .catch(() => null);
      }

      return c.json({
        executionSettings: serializeExecutionSettings(updated),
        ...(updatedProject ? { project: updatedProject } : {})
      });
    } catch (error) {
      const message = getErrorMessage(error);
      return c.json(
        { error: message },
        message.includes("not found") ? 404 : 400
      );
    }
  });

  api.post("/execution-settings/models/:id/test", async (c) => {
    const current = await executionSettings.getExecutionSettings();
    const target = current.modelConfigs.find(
      (item) => item.id === c.req.param("id")
    );

    if (!target) {
      return c.json(
        { error: "Model configuration was not found", ok: false },
        404
      );
    }

    try {
      if (target.kind === "local-cli") {
        const presetId = (target.localCliPreset?.trim() || "custom") as LocalCliPresetId;
        const result = await runLocalCliPrompt({
          commandOverride: target.localCliCommandOverride || undefined,
          extraArgs: target.localCliExtraArgs || undefined,
          model: target.localCliModel || undefined,
          permissionMode: target.localCliPermissionMode ?? "auto-approve",
          presetId,
          prompt: "Reply with exactly: ok",
          timeoutMs: 30_000
        });
        validateCliReply(result);
        return c.json({
          durationMs: result.durationMs,
          ok: true,
          output: result.stdout.slice(0, 300)
        });
      }

      const transient = applyModelConfigOverride(current, target);
      if (!isModelConfigured(transient)) {
        throw new Error("Model API key is required for this provider");
      }
      const startedAt = Date.now();
      await testModelApi(transient);
      return c.json({
        durationMs: Date.now() - startedAt,
        ok: true,
        output: "ok"
      });
    } catch (error) {
      return c.json({ error: getErrorMessage(error), ok: false }, 400);
    }
  });
}
