import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { DetectedLocalCli, ExecutionSettings, ModelConfig } from "@forge/sdk";
import { findModelChoice, useTaskModels, type ModelChoice } from "./task-models";

const now = "2026-12-26T00:00:00.000Z";

function makeCli(id: DetectedLocalCli["id"], name: string, installed = true): DetectedLocalCli {
  return {
    binary: id,
    description: name,
    docsHint: `${id} exec`,
    id,
    installed,
    name,
    resolvedPath: installed ? `/mock/${id}` : null,
    supportsAutoApprove: true,
    supportsModelFlag: true,
    version: installed ? "1.0" : null
  };
}

function makeSettings(modelConfigs: ModelConfig[], overrides: Partial<ExecutionSettings> = {}): ExecutionSettings {
  return {
    defaultExecutorType: "local-cli",
    defaultLocalCliPreset: "codex",
    defaultModelConfigId: modelConfigs[0]?.id ?? "",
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
    updatedAt: now,
    ...overrides
  };
}

function evaluateTaskModels(
  executionSettings: ExecutionSettings | null,
  localClis: DetectedLocalCli[],
  isZh = true
) {
  let result: ReturnType<typeof useTaskModels> | null = null;
  function Probe() {
    result = useTaskModels(executionSettings, localClis, isZh);
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return result!;
}

describe("useTaskModels", () => {
  it("returns only configured modelConfigs and excludes unconfigured local CLIs and fallback Model API", () => {
    const localClis = [
      makeCli("codex", "Codex CLI"),
      makeCli("agy", "Antigravity CLI"),
      makeCli("claude", "Claude Code"),
      makeCli("opencode", "OpenCode"),
      makeCli("pi", "Pi Coding Agent")
    ];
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
        id: "mc_agy",
        kind: "local-cli",
        localCliPreset: "agy",
        name: "Antigravity CLI",
        updatedAt: now
      }
    ]);

    const { modelChoices } = evaluateTaskModels(settings, localClis);
    expect(modelChoices.map((choice) => choice.label)).toEqual([
      "Codex CLI",
      "Antigravity CLI"
    ]);
    expect(modelChoices.every((choice) => choice.ready)).toBe(true);
  });

  it("returns an empty list when no models are configured even if local CLIs are installed", () => {
    const localClis = [makeCli("codex", "Codex CLI"), makeCli("claude", "Claude Code")];
    expect(evaluateTaskModels(makeSettings([]), localClis).modelChoices).toEqual([]);
    expect(evaluateTaskModels(null, localClis).modelChoices).toEqual([]);
  });

  it("marks configured models ready based on binary availability, command override, or API key", () => {
    const settings = makeSettings([
      {
        apiKeyConfigured: false,
        configured: true,
        createdAt: now,
        id: "mc_manual",
        kind: "local-cli",
        localCliCommandOverride: "/custom/trae",
        localCliPreset: "trae",
        name: "Manual TRAE",
        updatedAt: now
      },
      {
        apiKeyConfigured: false,
        configured: true,
        createdAt: now,
        id: "mc_missing",
        kind: "local-cli",
        localCliPreset: "pi",
        name: "Missing Pi",
        updatedAt: now
      },
      {
        apiKeyConfigured: true,
        configured: true,
        createdAt: now,
        id: "mc_api",
        kind: "model-api",
        modelName: "deepseek-chat",
        modelProvider: "deepseek",
        name: "DeepSeek API",
        updatedAt: now
      }
    ]);

    const { modelChoices } = evaluateTaskModels(settings, [makeCli("pi", "Pi", false)]);
    expect(modelChoices.map((c: ModelChoice) => [c.id, c.ready])).toEqual([
      ["model-config:mc_manual", true],
      ["model-config:mc_missing", false],
      ["model-config:mc_api", true]
    ]);
  });

  it("matches legacy local-cli and model-api choice ids to configured models", () => {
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
    ]);

    const { modelChoices, buildCollaboratorsPayload } = evaluateTaskModels(settings, [
      makeCli("codex", "Codex CLI")
    ]);
    expect(findModelChoice(modelChoices, "local-cli:codex")?.id).toBe("model-config:mc_codex");
    expect(findModelChoice(modelChoices, "model-api")?.id).toBe("model-config:mc_api");
    expect(buildCollaboratorsPayload(["local-cli:codex"])).toEqual([
      expect.objectContaining({
        executorType: "local-cli",
        id: "model-config:mc_codex",
        localCliPreset: "codex",
        modelConfigId: "mc_codex"
      })
    ]);
  });
});
