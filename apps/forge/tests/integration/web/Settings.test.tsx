import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { App } from "../../../web/src/App";
import { ModelConfigSettingsPanel } from "../../../web/src/features/settings/ModelConfigSettingsPanel";
import { getModelSettingsForProviderChange } from "../../../web/src/features/settings/model-settings";
import { shouldShowModelConfigurationStatus } from "../../../web/src/features/settings/status";

describe("Settings", () => {
  it("shows the active Project name editor in basic settings", () => {
    const markup = renderToStaticMarkup(
      <App
        initialPage="settings"
        initialProjects={[
          {
            artifactStorageMode: "local-only",
            createdAt: "2026-06-14T00:00:00.000Z",
            dbStrategy: "sqlite",
            id: "proj_test",
            name: "Forge Ops",
            updatedAt: "2026-06-14T00:00:00.000Z"
          }
        ]}
      />
    );

    expect(markup).toContain("Project name");
    expect(markup).toContain('for="settings-project-name"');
    expect(markup).toContain('aria-describedby="project-name-help"');
    expect(markup).toContain('for="settings-language"');
    expect(markup).toContain('value="Forge Ops"');
    expect(markup).toContain("Save Project name");
  });

  it("shows an actionable create-project prompt instead of a disabled rename input when no Project exists", () => {
    const basicMarkup = renderToStaticMarkup(<App initialPage="settings" />);
    const automationMarkup = renderToStaticMarkup(
      <App initialPage="settings" initialSettingsSection="integrations" />
    );

    expect(basicMarkup).toContain("No Projects yet. Create a Project before editing its name.");
    expect(basicMarkup).toContain("New Project");
    expect(basicMarkup).not.toContain('id="settings-project-name"');
    expect(basicMarkup).not.toContain("Save Project name");

    expect(automationMarkup).toContain("No Projects yet. Create a Project to configure automation rules.");
    expect(automationMarkup).toContain("New Project");
  });

  it("shows Model not configured in the top bar instead of a placeholder model name when no model is configured", () => {
    const markup = renderToStaticMarkup(
      <App
        initialExecutionSettings={{
          defaultExecutorType: "model-api",
          defaultModelConfigId: "",
          localCliConfigured: false,
          modelBaseUrl: "https://api.openai.com/v1",
          modelConfigs: [],
          modelConfigured: false,
          modelName: "gpt-4.1-mini",
          modelProvider: "openai-compatible",
          updatedAt: "2026-06-15T00:00:00.000Z"
        }}
        initialPage="settings"
        initialSettingsSection="model"
      />
    );

    expect(markup).toContain("Model not configured");
    expect(markup).not.toContain('aria-label="gpt-4.1-mini"');
  });

  it("does not repeat the settings page eyebrow inside the active settings panel", () => {
    const markup = renderToStaticMarkup(<App initialPage="settings" />);

    expect(markup.match(/Workspace preferences/g) ?? []).toHaveLength(1);
  });

  it("offers one add action when there are no configured models", () => {
    const markup = renderToStaticMarkup(<App initialPage="settings" initialSettingsSection="model" />);
    expect(markup).toContain('data-testid="model-config-empty"');
    expect(markup.match(/\+ Add model/g)).toHaveLength(1);
  });

  it("shows the extension library with Skill metadata in settings", () => {
    const markup = renderToStaticMarkup(
      <App
        initialPage="settings"
        initialSettingsSection="skills"
        initialSkills={[
          {
            body: "# Code Review",
            createdAt: "2026-06-14T00:00:00.000Z",
            description: "Reviews code changes.",
            files: [{ content: "# Code Review", path: "SKILL.md" }],
            id: "skl_code_review",
            name: "Code Review",
            projectId: "proj_test",
            ref: "skill:code-review",
            sourceConfigured: true,
            sourceUrl: "https://github.com/acme/forge-skills/tree/main/code-review",
            updatedAt: "2026-06-14T00:00:00.000Z"
          }
        ]}
      />
    );

    expect(markup).toContain("Extension library");
    expect(markup).toContain("MCP");
    expect(markup).toContain("Plugin");
    expect(markup).toContain("Upload zip");
    expect(markup).toContain("Import from link");
    expect(markup).toContain("View Skill");
    expect(markup).toContain("Update from source");
    expect(markup).toContain("Linked source");
    expect(markup).toContain("https://github.com/acme/forge-skills/tree/main/code-review");
    expect(markup).toContain("Copy URL");
    expect(markup).toContain("Project");
    expect(markup).toContain("1 file");
    expect(markup).toContain("Updated");
    expect(markup).toContain("Delete Skill");
    expect(markup).toContain("Code Review");
    expect(markup).toContain("skill:code-review");
    expect(markup).not.toContain("Skill body");
  });

  it("shows a ZIP upload source label without copy controls for ZIP uploaded Skills", () => {
    const markup = renderToStaticMarkup(
      <App
        initialPage="settings"
        initialSettingsSection="skills"
        initialSkills={[
          {
            body: "# Zip Skill",
            createdAt: "2026-06-14T00:00:00.000Z",
            description: "Uploaded archive.",
            files: [
              { content: "# Zip Skill", path: "SKILL.md" },
              { content: "notes", path: "references/notes.md" }
            ],
            id: "skl_zip",
            name: "Zip Skill",
            projectId: null,
            ref: "skill:zip-skill",
            sourceConfigured: false,
            sourceUrl: null,
            updatedAt: "2026-06-14T00:00:00.000Z"
          }
        ]}
      />
    );

    expect(markup).toContain("ZIP upload");
    expect(markup).toContain("Global");
    expect(markup).toContain("2 files");
    expect(markup).not.toContain("Copy URL");
  });

  it("shows a zip-only Skill upload modal from the upload zip action", () => {
    const markup = renderToStaticMarkup(
      <App
        initialPage="settings"
        initialSettingsSection="skills"
        initialSkillUploadDialogOpen
      />
    );

    expect(markup).toContain("Skill zip");
    expect(markup).toContain("Choose zip");
    expect(markup).not.toContain("Skill source URL");
    expect(markup).not.toContain("GitHub tree, GitHub archive, raw SKILL.md, or zip URL");
    expect(markup).toContain("Confirm upload");
    expect(markup).not.toContain("Skill name");
    expect(markup).not.toContain("Skill ref");
    expect(markup).not.toContain("Skill body");
  });

  it("shows a link-only Skill import modal from the import link action", () => {
    const markup = renderToStaticMarkup(
      <App
        initialPage="settings"
        initialSettingsSection="skills"
        initialSkillUploadDialogOpen
        initialSkillUploadMode="url"
      />
    );

    expect(markup).toContain("Skill source URL");
    expect(markup).toContain("GitHub tree, GitHub archive, raw SKILL.md, or zip URL");
    expect(markup).toContain("Import from link");
    expect(markup).not.toContain("Skill zip");
    expect(markup).not.toContain("Choose zip");
    expect(markup).not.toContain("Skill body");
  });

  it("shows a Skill file directory without inline preview content", () => {
    const markup = renderToStaticMarkup(
      <App
        initialSkillContentDialogOpen
        initialPage="settings"
        initialSelectedSkillId="skl_code_review"
        initialSettingsSection="skills"
        initialSkills={[
          {
            body: "# Code Review\n\nReview changes for behavioral regressions.",
            createdAt: "2026-06-14T00:00:00.000Z",
            description: "Reviews code changes.",
            files: [
              {
                content: "# Code Review\n\nReview changes for behavioral regressions.",
                path: "SKILL.md"
              },
              {
                content: "Use the repository review checklist.",
                path: "references/checklist.md"
              }
            ],
            id: "skl_code_review",
            name: "Code Review",
            projectId: "proj_test",
            ref: "skill:code-review",
            sourceConfigured: false,
            updatedAt: "2026-06-14T00:00:00.000Z"
          }
        ]}
      />
    );

    expect(markup).toContain("File tree");
    expect(markup).toContain("SKILL.md");
    expect(markup).toContain("references/checklist.md");
    expect(markup).not.toContain("Review changes for behavioral regressions.");
    expect(markup).not.toContain("Use the repository review checklist.");
  });

  it("shows the model configuration warning when a saved Requirement is blocked", () => {
    const timestamp = "2026-06-14T00:00:00.000Z";
    const markup = renderToStaticMarkup(
      <App
        initialExecutionSettings={{
          defaultExecutorType: "model-api",
          modelBaseUrl: "https://api.openai.com/v1",
          modelConfigured: false,
          modelName: "gpt-4.1-mini",
          modelProvider: "openai-compatible",
          updatedAt: timestamp
        }}
        initialProjects={[
          {
            artifactStorageMode: "local-only",
            createdAt: timestamp,
            dbStrategy: "sqlite",
            id: "proj_test",
            name: "Project",
            updatedAt: timestamp
          }
        ]}
        initialRequirements={[
          {
            body: "Plan the requested work.",
            createdAt: timestamp,
            deletedAt: null,
            errorMessage: null,
            id: "req_test",
            projectId: "proj_test",
            status: "init",
            title: "Plan work",
            updatedAt: timestamp,
            workflowFileId: "wf_requirement"
          }
        ]}
      />
    );

    expect(markup).toContain("persistent-status-bar-danger");
    expect(markup).toContain("Model planning is not configured");
  });

  it("shows one settings section at a time behind a left navigation", () => {
    const markup = renderToStaticMarkup(<App initialPage="settings" />);

    expect(markup).toContain('aria-label="Settings sections"');
    expect(markup).toContain('aria-pressed="true"');
    expect(markup).toContain("Basic settings");
    expect(markup).toContain("Model settings");
    expect(markup).toContain("Language");
    expect(markup).not.toContain("Model base URL");
    expect(markup).not.toContain("Local bridge");
  });

  it("lets the settings page fill the available shell width", () => {
    const styles = readFileSync(
      new URL("../../../web/src/styles/base/settings.css", import.meta.url),
      "utf8"
    );
    const settingsPageRule = styles.match(/\.settings-page\s*\{[^}]+\}/)?.[0];

    expect(settingsPageRule).toContain("width: 100%");
    expect(settingsPageRule).not.toContain("max-width");
  });

  it("renders unified model settings listing configured CLI and API models with add modal", () => {
    const markup = renderToStaticMarkup(
      <App
        initialExecutionSettings={{
          defaultExecutorType: "model-api",
          defaultModelConfigId: "mc_api_1",
          modelBaseUrl: "https://api.deepseek.com",
          modelConfigs: [
            {
              apiKeyConfigured: true,
              configured: true,
              createdAt: "2026-06-15T00:00:00.000Z",
              id: "mc_api_1",
              kind: "model-api",
              modelBaseUrl: "https://api.deepseek.com",
              modelName: "deepseek-chat",
              modelProvider: "deepseek",
              name: "DeepSeek Chat",
              updatedAt: "2026-06-15T00:00:00.000Z"
            },
            {
              apiKeyConfigured: false,
              configured: true,
              createdAt: "2026-06-15T00:00:00.000Z",
              id: "mc_cli_1",
              kind: "local-cli",
              localCliPermissionMode: "auto-approve",
              localCliPreset: "claude",
              name: "Claude Code",
              updatedAt: "2026-06-15T00:00:00.000Z"
            }
          ],
          modelConfigured: true,
          modelName: "deepseek-chat",
          modelProvider: "deepseek",
          updatedAt: "2026-06-15T00:00:00.000Z"
        }}
        initialPage="settings"
        initialSettingsSection="model"
      />
    );

    expect(markup).toContain("Model settings");
    expect(markup).toContain("Configured models");
    expect(markup).toContain("DeepSeek Chat");
    expect(markup).toContain("Claude Code");
    expect(markup).toContain("+ Add model");
    expect(markup).not.toContain("Local bridge");
    expect(markup).not.toContain("Agent Binding");
    expect(markup).not.toContain("settings-agent-proxy-panel");
    expect(markup).not.toContain("forgecli bridge bind --server");
    expect(markup).not.toContain("Language");
  });

  it("renders unified add model modal for both Local CLI and Model API", () => {
    const cliMarkup = renderToStaticMarkup(
      <App
        initialModelEditorKind="local-cli"
        initialPage="settings"
        initialSettingsSection="model"
      />
    );
    const apiMarkup = renderToStaticMarkup(
      <App
        initialModelEditorKind="model-api"
        initialPage="settings"
        initialSettingsSection="model"
      />
    );

    expect(cliMarkup).toContain("settings-local-cli");
    expect(cliMarkup).toContain(">Local CLI<");
    expect(cliMarkup).toContain(">Model API<");
    expect(cliMarkup).not.toContain("settings-model-api-panel");
    expect(apiMarkup).toContain("settings-model-api-panel");
    expect(apiMarkup).toContain("Save configuration");
    expect(apiMarkup).toContain("Test connection");
    expect(apiMarkup).not.toContain("Local bridge");
  });

  it("shows API key storage helper and configured status for saved model API configs", () => {
    const markup = renderToStaticMarkup(
      <App
        initialExecutionSettings={{
          defaultExecutorType: "model-api",
          modelBaseUrl: "https://api.deepseek.com",
          modelConfigured: true,
          modelName: "deepseek-chat",
          modelProvider: "deepseek",
          updatedAt: "2026-06-15T00:00:00.000Z"
        }}
        initialModelEditorKind="model-api"
        initialPage="settings"
        initialSettingsSection="model"
      />
    );

    expect(markup).toContain("DeepSeek");
    expect(markup).toContain("API Key saved");
    expect(markup).toContain('class="settings-title-helper"');
    expect(markup).not.toContain('class="form-helper">API keys are stored');
  });

  it("renders selectable mainstream model providers in model settings add modal", () => {
    const markup = renderToStaticMarkup(
      <App
        initialModelEditorKind="model-api"
        initialPage="settings"
        initialSettingsSection="model"
      />
    );

    expect(markup).toContain("OpenAI");
    expect(markup).toContain("Anthropic");
    expect(markup).toContain("Google Gemini");
    expect(markup).toContain("DeepSeek");
    expect(markup).not.toContain("<select value=\"openai-compatible\" disabled");
  });

  it("updates model defaults when the selected provider changes", () => {
    expect(getModelSettingsForProviderChange("anthropic")).toEqual({
      modelBaseUrl: "https://api.anthropic.com/v1",
      modelName: "claude-sonnet-4-20250514",
      modelProvider: "anthropic"
    });
  });

  it("keeps the model configuration warning visible after saved Requirements reload", () => {
    expect(
      shouldShowModelConfigurationStatus({
        modelConfigured: false,
        requirementCount: 1
      })
    ).toBe(true);
    expect(
      shouldShowModelConfigurationStatus({
        modelConfigured: true,
        requirementCount: 1
      })
    ).toBe(false);
    expect(
      shouldShowModelConfigurationStatus({
        modelConfigured: false,
        requirementCount: 0
      })
    ).toBe(false);
  });

  it("renders a compact plan quota row only for configured CLI models with a subscription plan", () => {
    const timestamp = "2026-12-26T00:00:00.000Z";
    const markup = renderToStaticMarkup(
      <ModelConfigSettingsPanel
        locale="zh"
        detectingLocalClis={false}
        selectedProject={null}
        onRefreshLocalClis={async () => undefined}
        onExecutionSettingsUpdated={() => undefined}
        localClis={[
          {
            id: "codex",
            name: "Codex CLI",
            description: "OpenAI Codex CLI",
            binary: "codex",
            installed: true,
            resolvedPath: "/usr/local/bin/codex",
            version: "0.180.0",
            docsHint: "codex exec --json -",
            supportsModelFlag: true,
            supportsAutoApprove: true
          },
          {
            id: "agy",
            name: "Antigravity CLI",
            description: "Google Antigravity CLI",
            binary: "agy",
            installed: true,
            resolvedPath: "/usr/local/bin/agy",
            version: "1.6.4",
            docsHint: "agy --output-format stream-json -p=<prompt>",
            supportsModelFlag: true,
            supportsAutoApprove: true
          },
          {
            id: "claude",
            name: "Claude Code",
            description: "Anthropic Claude Code CLI",
            binary: "claude",
            installed: true,
            resolvedPath: "/usr/local/bin/claude",
            version: "1.0.0",
            docsHint: "claude -p",
            supportsModelFlag: true,
            supportsAutoApprove: true
          }
        ]}
        executionSettings={{
          defaultExecutorType: "local-cli",
          defaultModelConfigId: "mc_codex",
          modelBaseUrl: "https://api.openai.com/v1",
          modelConfigured: true,
          modelName: "gpt-4.1-mini",
          modelProvider: "openai",
          updatedAt: timestamp,
          modelConfigs: [
            {
              id: "mc_codex",
              name: "Codex CLI",
              kind: "local-cli",
              localCliPreset: "codex",
              localCliPermissionMode: "auto-approve",
              apiKeyConfigured: false,
              configured: true,
              createdAt: timestamp,
              updatedAt: timestamp
            },
            {
              id: "mc_agy",
              name: "Antigravity CLI",
              kind: "local-cli",
              localCliPreset: "agy",
              localCliPermissionMode: "auto-approve",
              apiKeyConfigured: false,
              configured: true,
              createdAt: timestamp,
              updatedAt: timestamp
            },
            {
              id: "mc_claude",
              name: "Claude Code",
              kind: "local-cli",
              localCliPreset: "claude",
              localCliPermissionMode: "auto-approve",
              apiKeyConfigured: false,
              configured: true,
              createdAt: timestamp,
              updatedAt: timestamp
            },
            {
              id: "mc_api",
              name: "OpenAI API",
              kind: "model-api",
              modelProvider: "openai",
              modelName: "gpt-4.1",
              modelBaseUrl: "https://api.openai.com/v1",
              apiKeyConfigured: true,
              configured: true,
              createdAt: timestamp,
              updatedAt: timestamp
            }
          ]
        }}
        initialLocalCliQuotas={{
          codex: {
            presetId: "codex",
            planType: "pro",
            windows: [
              { windowDurationMins: 10080, usedPercent: 2, remainingPercent: 98, resetsAt: null }
            ],
            credits: { hasCredits: true, unlimited: false, balance: "25795.84" },
            fetchedAt: timestamp
          },
          agy: {
            presetId: "agy",
            planType: null,
            windows: [
              { group: "Gemini Models", windowDurationMins: 300, usedPercent: 14, remainingPercent: 86, resetsAt: null },
              { group: "Gemini Models", windowDurationMins: 10080, usedPercent: 9, remainingPercent: 91, resetsAt: null },
              { group: "Claude and GPT models", windowDurationMins: 300, usedPercent: 0, remainingPercent: 100, resetsAt: null }
            ],
            credits: null,
            fetchedAt: timestamp
          }
        }}
      />
    );

    expect(markup).toContain('data-testid="model-config-quota-mc_codex"');
    expect(markup).toContain("Pro Plan");
    expect(markup).toContain("周额度");
    expect(markup).toContain("剩余 98%");
    expect(markup).toContain("Credits 25,796");
    expect(markup).toContain('data-testid="model-config-quota-mc_agy"');
    expect(markup).toContain("Gemini");
    expect(markup).toContain("86%");
    expect(markup).toContain("Claude/GPT");
    expect(markup).not.toContain('data-testid="model-config-quota-mc_claude"');
    expect(markup).not.toContain('data-testid="model-config-quota-mc_api"');
  });
});
