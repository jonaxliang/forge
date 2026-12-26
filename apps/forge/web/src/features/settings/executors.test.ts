import { describe, expect, it } from "vitest";
import type { DetectedLocalCli, ExecutionSettings, ModelConfig, Project } from "@forge/sdk";
import {
  buildConfiguredExecutorOptions,
  readExecutorOptionValue,
  resolveDefaultExecutorOptionValue
} from "./executors";

const now = "2026-12-26T00:00:00.000Z";

function makeCli(id: DetectedLocalCli["id"], name: string, installed = true): DetectedLocalCli {
  return {
    binary: id,
    description: name,
    docsHint: id,
    id,
    installed,
    name,
    resolvedPath: installed ? `/mock/${id}` : null,
    supportsAutoApprove: true,
    supportsModelFlag: true,
    version: installed ? "1.0" : null
  };
}

function makeSettings(modelConfigs: ModelConfig[], defaultModelConfigId = modelConfigs[0]?.id ?? ""): ExecutionSettings {
  return {
    defaultExecutorType: "local-cli",
    defaultLocalCliPreset: "codex",
    defaultModelConfigId,
    dynamicStrategy: false,
    localCliCommandOverride: "",
    localCliConfigured: modelConfigs.some((item) => item.kind === "local-cli"),
    localCliExtraArgs: "",
    localCliModel: "",
    localCliPermissionMode: "auto-approve",
    maxWorkflowDurationSeconds: 3600,
    modelBaseUrl: "https://api.openai.com/v1",
    modelConfigs,
    modelConfigured: modelConfigs.some((item) => item.kind === "model-api" && item.configured),
    modelName: "gpt-4.1-mini",
    modelProvider: "openai-compatible",
    nodeTimeoutSeconds: 600,
    updatedAt: now
  };
}

describe("configured executor options", () => {
  it("builds options only from ready configured models and excludes unconfigured CLIs or unconfigured APIs", () => {
    const settings = makeSettings([
      {
        apiKeyConfigured: false,
        configured: true,
        createdAt: now,
        id: "mc_codex",
        kind: "local-cli",
        localCliPreset: "codex",
        name: "Codex CLI",
        updatedAt: now
      },
      {
        apiKeyConfigured: false,
        configured: true,
        createdAt: now,
        id: "mc_manual_trae",
        kind: "local-cli",
        localCliCommandOverride: "/opt/traecli",
        localCliPreset: "trae",
        name: "Manual TRAE",
        updatedAt: now
      },
      {
        apiKeyConfigured: false,
        configured: true,
        createdAt: now,
        id: "mc_missing_pi",
        kind: "local-cli",
        localCliPreset: "pi",
        name: "Missing Pi",
        updatedAt: now
      },
      {
        apiKeyConfigured: true,
        configured: true,
        createdAt: now,
        id: "mc_deepseek",
        kind: "model-api",
        modelName: "deepseek-chat",
        modelProvider: "deepseek",
        name: "DeepSeek API",
        updatedAt: now
      },
      {
        apiKeyConfigured: false,
        configured: false,
        createdAt: now,
        id: "mc_unconfigured_api",
        kind: "model-api",
        modelName: "gpt-4.1",
        modelProvider: "openai",
        name: "No Key OpenAI",
        updatedAt: now
      }
    ]);

    const options = buildConfiguredExecutorOptions(settings, [
      makeCli("codex", "Codex CLI", true),
      makeCli("claude", "Claude Code", true),
      makeCli("trae", "TRAE CLI", false),
      makeCli("pi", "Pi Coding Agent", false)
    ]);

    expect(options).toEqual([
      {
        brand: "codex",
        executorType: "local-cli",
        label: "Codex CLI",
        localCliPreset: "codex",
        modelConfigId: "mc_codex",
        value: "model-config:mc_codex"
      },
      {
        brand: "trae",
        executorType: "local-cli",
        label: "Manual TRAE",
        localCliPreset: "trae",
        modelConfigId: "mc_manual_trae",
        value: "model-config:mc_manual_trae"
      },
      {
        brand: "deepseek",
        executorType: "model-api",
        label: "DeepSeek API",
        modelConfigId: "mc_deepseek",
        value: "model-config:mc_deepseek"
      }
    ]);

    expect(readExecutorOptionValue("model-config:mc_codex", options)).toEqual({
      executorType: "local-cli",
      localCliPreset: "codex",
      modelConfigId: "mc_codex"
    });
    expect(readExecutorOptionValue("model-config:mc_deepseek", options)).toEqual({
      executorType: "model-api",
      modelConfigId: "mc_deepseek"
    });
  });

  it("resolves project-matching default option or falls back to configured default", () => {
    const settings = makeSettings(
      [
        {
          apiKeyConfigured: false,
          configured: true,
          createdAt: now,
          id: "mc_codex",
          kind: "local-cli",
          localCliPreset: "codex",
          name: "Codex CLI",
          updatedAt: now
        },
        {
          apiKeyConfigured: true,
          configured: true,
          createdAt: now,
          id: "mc_api",
          kind: "model-api",
          modelName: "gpt-4.1",
          modelProvider: "openai",
          name: "OpenAI API",
          updatedAt: now
        }
      ],
      "mc_codex"
    );
    const options = buildConfiguredExecutorOptions(settings, [makeCli("codex", "Codex CLI", true)]);
    const apiProject: Project = {
      artifactStorageMode: "local-only",
      createdAt: now,
      dbStrategy: "sqlite",
      defaultExecutorType: "model-api",
      id: "proj_api",
      name: "API Project",
      updatedAt: now
    };
    const cliProject: Project = {
      ...apiProject,
      defaultExecutorType: "local-cli",
      defaultLocalCliPreset: "codex",
      id: "proj_cli"
    };

    expect(resolveDefaultExecutorOptionValue(options, apiProject, settings)).toBe("model-config:mc_api");
    expect(resolveDefaultExecutorOptionValue(options, cliProject, settings)).toBe("model-config:mc_codex");
    expect(resolveDefaultExecutorOptionValue([], cliProject, makeSettings([]))).toBe("");
  });
});
