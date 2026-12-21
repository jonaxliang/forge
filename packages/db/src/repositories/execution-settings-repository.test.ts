import { describe, expect, it } from "vitest";
import { createInMemoryExecutionSettingsRepository } from "../index.js";

describe("ExecutionSettingsRepository", () => {
  it("persists model and local execution settings", async () => {
    const repository = createInMemoryExecutionSettingsRepository();

    const defaults = await repository.getExecutionSettings();

    expect(defaults).toMatchObject({
      defaultExecutorType: "model-api",
      id: "default",
      modelApiKey: "",
      modelBaseUrl: "https://api.openai.com/v1",
      modelName: "gpt-4.1-mini",
      modelProvider: "openai-compatible"
    });

    const updated = await repository.updateExecutionSettings({
      defaultExecutorType: "local-cli",
      defaultLocalCliPreset: "codex",
      modelApiKey: "secret-key",
      modelBaseUrl: "https://models.example/v1",
      modelName: "planner-model"
    });

    expect(updated).toMatchObject({
      defaultExecutorType: "local-cli",
      defaultLocalCliPreset: "codex",
      modelApiKey: "secret-key",
      modelBaseUrl: "https://models.example/v1",
      modelName: "planner-model"
    });
    await expect(repository.getExecutionSettings()).resolves.toEqual(updated);
  });

  it("clears a stored model API key when the provider endpoint changes", async () => {
    const repository = createInMemoryExecutionSettingsRepository();

    await repository.updateExecutionSettings({
      modelApiKey: "secret-key",
      modelBaseUrl: "https://models.example/v1"
    });
    const updated = await repository.updateExecutionSettings({
      modelApiKey: "",
      modelBaseUrl: "https://attacker.example/v1"
    });

    expect(updated).toMatchObject({
      modelApiKey: "",
      modelBaseUrl: "https://attacker.example/v1"
    });
  });
});
