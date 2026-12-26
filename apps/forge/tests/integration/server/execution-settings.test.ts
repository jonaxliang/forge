import { describe, expect, it } from "vitest";
import { createApp } from "../../../src/app.js";

describe("Execution settings API", () => {
  it("updates model and local execution settings without returning the API key", async () => {
    const app = createApp();

    const updateResponse = await app.request("/api/execution-settings", {
      body: JSON.stringify({
        defaultExecutorType: "local-cli",
        defaultLocalCliPreset: "codex",
        modelApiKey: "secret-key",
        modelBaseUrl: "https://models.example/v1",
        modelName: "planner-model"
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "PATCH"
    });

    expect(updateResponse.status).toBe(200);
    await expect(updateResponse.json()).resolves.toMatchObject({
      executionSettings: {
        defaultExecutorType: "local-cli",
        defaultLocalCliPreset: "codex",
        localCliConfigured: true,
        modelBaseUrl: "https://models.example/v1",
        modelConfigured: true,
        modelName: "planner-model",
        modelProvider: "openai-compatible"
      }
    });

    const response = await app.request("/api/execution-settings");
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(JSON.stringify(body)).not.toContain("secret-key");
    expect(body).toMatchObject({
      executionSettings: {
        localCliConfigured: true,
        modelConfigured: true
      }
    });
  });

  it("accepts dedicated model providers for model planning", async () => {
    const app = createApp();

    const updateResponse = await app.request("/api/execution-settings", {
      body: JSON.stringify({
        modelApiKey: "anthropic-key",
        modelName: "claude-sonnet-4-20250514",
        modelProvider: "anthropic"
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "PATCH"
    });

    expect(updateResponse.status).toBe(200);
    await expect(updateResponse.json()).resolves.toMatchObject({
      executionSettings: {
        modelBaseUrl: "https://api.anthropic.com/v1",
        modelConfigured: true,
        modelName: "claude-sonnet-4-20250514",
        modelProvider: "anthropic"
      }
    });

    const response = await app.request("/api/execution-settings");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      executionSettings: {
        modelProvider: "anthropic"
      }
    });
  });

  it("tests model API settings without persisting the API key", async () => {
    const calls: unknown[] = [];
    const app = createApp({
      modelApiTester: async (settings) => {
        calls.push(settings);
      }
    });

    const response = await app.request("/api/execution-settings/model/test", {
      body: JSON.stringify({
        modelApiKey: "test-key",
        modelBaseUrl: "https://api.anthropic.com/v1",
        modelName: "claude-sonnet-4-20250514",
        modelProvider: "anthropic"
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true });
    expect(calls).toMatchObject([
      {
        modelApiKey: "test-key",
        modelBaseUrl: "https://api.anthropic.com/v1",
        modelName: "claude-sonnet-4-20250514",
        modelProvider: "anthropic"
      }
    ]);

    const settingsResponse = await app.request("/api/execution-settings");
    const settingsBody = await settingsResponse.json();

    expect(JSON.stringify(settingsBody)).not.toContain("test-key");
    expect(settingsBody).toMatchObject({
      executionSettings: {
        modelConfigured: false
      }
    });
  });

  it("clears the configured model API key when its endpoint changes without a new key", async () => {
    const app = createApp();

    await app.request("/api/execution-settings", {
      body: JSON.stringify({
        modelApiKey: "secret-key",
        modelBaseUrl: "https://models.example/v1",
        modelName: "planner-model"
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "PATCH"
    });

    const updateResponse = await app.request("/api/execution-settings", {
      body: JSON.stringify({
        modelApiKey: "",
        modelBaseUrl: "https://models.example/v2",
        modelName: "planner-model-v2"
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "PATCH"
    });

    expect(updateResponse.status).toBe(200);
    await expect(updateResponse.json()).resolves.toMatchObject({
      executionSettings: {
        modelBaseUrl: "https://models.example/v2",
        modelConfigured: false,
        modelName: "planner-model-v2"
      }
    });

    const response = await app.request("/api/execution-settings");
    const body = await response.json();

    expect(JSON.stringify(body)).not.toContain("secret-key");
    expect(body).toMatchObject({
      executionSettings: {
        modelConfigured: false
      }
    });
  });

  it("does not send a stored API key to a different model test endpoint", async () => {
    const calls: unknown[] = [];
    const app = createApp({
      modelApiTester: async (settings) => {
        calls.push(settings);
      }
    });

    await app.request("/api/execution-settings", {
      body: JSON.stringify({
        modelApiKey: "stored-secret-key",
        modelBaseUrl: "https://models.example/v1"
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "PATCH"
    });
    const response = await app.request("/api/execution-settings/model/test", {
      body: JSON.stringify({
        modelApiKey: "",
        modelBaseUrl: "https://attacker.example/v1"
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: expect.stringMatching(/API key is required/i),
      ok: false
    });
    expect(calls).toEqual([]);
  });

  it("returns local CLI plan quotas when available and validates query parameters", async () => {
    const calls: unknown[] = [];
    const app = createApp({
      localCliQuotaReader: async (options) => {
        calls.push(options);
        return {
          codex: {
            presetId: "codex",
            planType: "pro",
            windows: [
              { windowDurationMins: 10080, usedPercent: 4, remainingPercent: 96, resetsAt: 1798855237 }
            ],
            credits: null,
            fetchedAt: "2026-12-26T00:00:00.000Z"
          }
        };
      }
    });

    const response = await app.request("/api/local-clis/quota?presetId=codex&refresh=true");
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      quotas: {
        codex: {
          presetId: "codex",
          planType: "pro",
          windows: [
            { windowDurationMins: 10080, usedPercent: 4, remainingPercent: 96, resetsAt: 1798855237 }
          ],
          credits: null,
          fetchedAt: "2026-12-26T00:00:00.000Z"
        }
      }
    });
    expect(calls).toEqual([{ presetId: "codex", refresh: true }]);

    const badResponse = await app.request("/api/local-clis/quota?presetId=not-a-preset");
    expect(badResponse.status).toBe(400);
  });

  it("inherits global default local CLI settings when creating a project", async () => {
    const app = createApp();

    const createModel = await app.request("/api/execution-settings/models", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        kind: "local-cli",
        localCliPreset: "codex",
        name: "Codex CLI",
        setAsDefault: true
      })
    });
    expect(createModel.status).toBe(201);

    const createProject = await app.request("/api/projects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "TEST-InheritCliProject"
      })
    });
    expect(createProject.status).toBe(201);
    await expect(createProject.json()).resolves.toMatchObject({
      name: "TEST-InheritCliProject",
      defaultExecutorType: "local-cli",
      defaultLocalCliPreset: "codex"
    });
  });
});
