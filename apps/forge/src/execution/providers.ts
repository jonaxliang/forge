import { modelProviderDefaults, type ExecutionSettings, type ModelConfig, type ModelProviderKind } from "@forge/db";
import { type ExecutorAssignment } from "../orchestration/task-workflow-runner.js";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createDeepSeek } from "@ai-sdk/deepseek";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createMistral } from "@ai-sdk/mistral";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { generateText, type LanguageModel } from "ai";
import { type ExecuteLocalCliPromptInput, type LocalCliExecutionResult } from "./local-cli-runner.js";

export type LocalCliPromptExecutor = (
  input: ExecuteLocalCliPromptInput
) => Promise<LocalCliExecutionResult>;

export function applyModelConfigOverride(
  settings: ExecutionSettings,
  config: ModelConfig | undefined
): ExecutionSettings {
  if (!config) {
    return settings;
  }
  if (config.kind === "local-cli") {
    return {
      ...settings,
      defaultExecutorType: "local-cli",
      defaultLocalCliPreset: config.localCliPreset ?? settings.defaultLocalCliPreset,
      localCliCommandOverride: config.localCliCommandOverride ?? "",
      localCliExtraArgs: config.localCliExtraArgs ?? "",
      localCliModel: config.localCliModel ?? "",
      localCliPermissionMode:
        config.localCliPermissionMode ?? settings.localCliPermissionMode
    };
  }
  const provider = config.modelProvider ?? settings.modelProvider;
  const defaults =
    modelProviderDefaults[provider] ?? modelProviderDefaults["openai-compatible"];
  return {
    ...settings,
    defaultExecutorType: "model-api",
    modelApiKey: config.modelApiKey ?? "",
    modelBaseUrl: config.modelBaseUrl?.trim() || defaults.baseUrl,
    modelName: config.modelName?.trim() || defaults.modelName,
    modelProvider: provider
  };
}

export function resolveSettingsForExecutor(
  settings: ExecutionSettings,
  executor?: ExecutorAssignment
): ExecutionSettings {
  if (!executor) {
    return settings;
  }
  const matched = executor.modelConfigId
    ? settings.modelConfigs.find(item => item.id === executor.modelConfigId)
    : executor.executorType === "local-cli" && executor.localCliPreset
      ? settings.modelConfigs.find(item => item.kind === "local-cli" && item.localCliPreset === executor.localCliPreset)
      : undefined;
  if (executor.modelConfigId && !matched) {
    throw new Error("Selected model configuration no longer exists. Select another model.");
  }
  const otherPreset = executor.executorType === "local-cli" && executor.localCliPreset &&
    executor.localCliPreset !== settings.defaultLocalCliPreset && !matched;
  const effective = otherPreset
    ? { ...settings, localCliCommandOverride: "", localCliExtraArgs: "", localCliModel: "",
        localCliPermissionMode: "default" as const }
    : applyModelConfigOverride(settings, matched);
  if (!executor.model) return effective;
  return executor.executorType === "local-cli"
    ? { ...effective, localCliModel: executor.model }
    : { ...effective, modelName: executor.model };
}

export function isModelConfigured(settings: ExecutionSettings) {
  return (
    !modelProviderDefaults[settings.modelProvider].requiresApiKey ||
    settings.modelApiKey.length > 0
  );
}

export async function testModelApiWithProvider(settings: ExecutionSettings) {
  await generateText({
    model: createPlanningLanguageModel(settings),
    prompt: "Reply with exactly: ok",
    system: "You are validating that a model API key and endpoint work.",
    temperature: 0
  });
}

type ProviderOptions = {
  apiKey?: string;
  baseURL?: string;
};

const planningLanguageModelFactories: Record<
  ModelProviderKind,
  (settings: ExecutionSettings) => LanguageModel
> = {
  anthropic: (settings) =>
    createAnthropic(createProviderOptions(settings)).chat(settings.modelName),
  deepseek: (settings) =>
    createDeepSeek(createProviderOptions(settings)).chat(settings.modelName),
  google: (settings) =>
    createGoogleGenerativeAI(createProviderOptions(settings)).chat(settings.modelName),
  groq: (settings) => createGroq(createProviderOptions(settings))(settings.modelName),
  lmstudio: (settings) => createOpenAICompatibleModel(settings, "lmstudio"),
  mistral: (settings) =>
    createMistral(createProviderOptions(settings)).chat(settings.modelName),
  ollama: (settings) => createOpenAICompatibleModel(settings, "ollama"),
  openai: (settings) =>
    createOpenAI(createProviderOptions(settings)).chat(settings.modelName),
  "openai-compatible": (settings) =>
    createOpenAICompatibleModel(settings, "openai-compatible"),
  openrouter: (settings) => createOpenAICompatibleModel(settings, "openrouter")
};

export function createPlanningLanguageModel(settings: ExecutionSettings) {
  return planningLanguageModelFactories[settings.modelProvider](settings);
}

function createProviderOptions(settings: ExecutionSettings): ProviderOptions {
  return {
    ...(settings.modelApiKey ? { apiKey: settings.modelApiKey } : {}),
    ...(settings.modelBaseUrl ? { baseURL: settings.modelBaseUrl } : {})
  };
}

function createOpenAICompatibleModel(
  settings: ExecutionSettings,
  name: string
): LanguageModel {
  const provider = createOpenAICompatible({
    ...createProviderOptions(settings),
    baseURL:
      settings.modelBaseUrl || modelProviderDefaults[settings.modelProvider].baseUrl,
    name
  });

  return provider.chatModel(settings.modelName);
}
