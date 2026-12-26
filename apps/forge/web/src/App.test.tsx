import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { App } from "./App";
import { readStoredTaskBoardRequirementId, readStoredTaskWorkflowSelections } from "./app/preferences";
import { defaultWorkflowTemplates } from "./features/workflows/default-workflow-templates";

describe("App workbench layout", () => {
  it("marks the app shell as a motion scope", () => {
    const markup = renderToStaticMarkup(<App />);

    expect(markup).toContain('data-motion-scope="app-shell"');
    expect(markup).toContain('class="studio-shell"');
  });

  it("marks modal panels as motion scopes", () => {
    const markup = renderToStaticMarkup(
      <App initialWorkbenchAction="project" />
    );

    expect(markup).toContain('data-motion-scope="modal-backdrop"');
    expect(markup).toContain('data-motion-scope="modal-panel"');
    expect(markup).toContain('role="dialog"');
  });

  it("describes SQLite storage without offering unsupported backends", () => {
    const markup = renderToStaticMarkup(
      <App initialWorkbenchAction="project" />
    );

    expect(markup).toContain('data-testid="current-storage-summary"');
    expect(markup).toContain("Forge Server SQLite database");
    expect(markup).toContain("forge-form-primary");
    expect(markup).toContain("forge-form-secondary");
    expect(markup).toContain("forge-form-footnote");
    expect(markup).toContain("forge-dialog__footer");
    expect(markup).not.toContain("settings-setup-note");
    expect(markup).not.toContain('data-testid="artifact-storage-select"');
    expect(markup).not.toContain('data-testid="db-strategy-select"');
    expect(markup).not.toContain('<option value="cloud"');
    expect(markup).not.toContain('<option value="postgres"');
    expect(markup).not.toContain('<option value="mysql"');
  });

  it("guides first-time users to create a Project before showing work forms", () => {
    const markup = renderToStaticMarkup(<App />);

    expect(markup).toContain("Create your first Project");
    expect(markup).toContain("Project name");
    expect(markup).toContain("onboarding-gentle-reminder");
    expect(markup).toContain("first-project-options");
    expect(markup).toContain("Three quick steps");
    expect(markup).toContain("Forge Server SQLite database");
    expect(markup).toContain('class="mascot-cue mascot-cue-guide first-project-mascot" height="96" src="/brand/forge-guide.svg"');
    expect(markup).not.toContain("/brand/mascot/");
    expect(markup).not.toContain("forge-cat-");
    expect(markup).not.toContain("What should Forge help with?");
    expect(markup).not.toContain("Workflow template source");
    expect(markup).not.toContain("Import a Workflow File");
  });

  it("uses the canonical black cat hammer mark and semantic variants across onboarding and dialogs", () => {
    const taskOnboarding = renderToStaticMarkup(<App initialPage="tasks" />);
    const requirementDialog = renderToStaticMarkup(
      <App initialWorkbenchAction="requirement" />
    );

    expect(taskOnboarding).toContain('class="mascot-cue mascot-cue-guide first-project-mascot" height="96" src="/brand/forge-guide.svg"');
    expect(taskOnboarding).not.toContain("/brand/mascot/");
    expect(taskOnboarding).not.toContain("forge-cat-");
    expect(requirementDialog).toContain('class="cat-action-icon" height="24" src="/brand/forge.svg"');
    expect(requirementDialog).not.toContain("/brand/mascot/");
    expect(requirementDialog).not.toContain("forge-cat-");
  });

  it("does not show downstream control room panels before a Project exists", () => {
    const markup = renderToStaticMarkup(<App />);

    expect(markup).not.toContain("Review queue");
    expect(markup).not.toContain("Task Board");
    expect(markup).not.toContain("Recipe map");
  });

  it("counts available Workflow templates on the home progress ribbon", () => {
    const timestamp = "2026-06-14T00:00:00.000Z";
    const markup = renderToStaticMarkup(
      <App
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
            body: "Check the template count.",
            createdAt: timestamp,
            deletedAt: null,
            errorMessage: null,
            id: "req_test",
            projectId: "proj_test",
            status: "init" as const,
            title: "Template count",
            updatedAt: timestamp,
            workflowFileId: "wf_requirement"
          }
        ]}
        initialWorkflowFiles={[
          {
            definition: JSON.stringify({
              name: "Project QA workflow",
              nodes: [
                {
                  dependsOn: [],
                  exit: { maxRetries: 1 },
                  id: "qa",
                  outputs: ["qa.md"],
                  type: "quality-review"
                }
              ]
            }),
            id: "wf_project_qa",
            name: "Project QA workflow",
            nodeCount: 1,
            templateType: "custom",
            createdAt: timestamp
          }
        ]}
      />
    );

    expect(markup).toContain(`<span>Workflow templates</span><strong>${defaultWorkflowTemplates.length + 1}</strong>`);
    expect(markup.match(/class="progress-item progress-item-button"/g)).toHaveLength(4);
    expect(markup).toContain('src="/brand/forge.svg"');
    expect(markup).toContain('id="task-board"');
    expect(markup).toContain('class="progress-item progress-item-button"');
    expect(markup).toContain("<span>Artifacts</span>");
    expect(markup).not.toContain("<span>Recipes</span>");
  });

  it("puts Project switching in the top navigation instead of quick actions", () => {
    const markup = renderToStaticMarkup(<App />);

    expect(markup).toContain("Current Project");
    expect(markup).toContain("No Project");
    expect(markup).not.toContain("Create another Project with its own storage defaults.");
  });

  it("keeps the top Project picker focused on switching and Project Management", () => {
    const markup = renderToStaticMarkup(<App />);

    expect(markup).toContain("project-switcher-control");
    expect(markup).toContain('data-testid="project-switcher-select"');
    expect(markup).toContain(
      'aria-label="Manage Projects" class="project-manage-button"'
    );
    expect(markup).not.toContain('class="project-create-button"');
    expect(markup).not.toContain('aria-label="New Project"');
    expect(markup).not.toContain(">New Project</button>");
  });

  it("renders the Project Management modal with per-project task counts and actions", () => {
    const markup = renderToStaticMarkup(
      <App
        initialProjects={[
          {
            artifactStorageMode: "local-only",
            createdAt: "2026-06-14T00:00:00.000Z",
            dbStrategy: "sqlite",
            id: "proj_alpha",
            name: "Alpha",
            updatedAt: "2026-06-14T00:00:00.000Z"
          },
          {
            artifactStorageMode: "local-only",
            createdAt: "2026-06-15T00:00:00.000Z",
            dbStrategy: "sqlite",
            id: "proj_beta",
            name: "Beta",
            updatedAt: "2026-06-15T00:00:00.000Z"
          }
        ]}
        initialRequirements={[
          {
            body: "Alpha requirement",
            createdAt: "2026-06-14T00:00:00.000Z",
            deletedAt: null,
            errorMessage: null,
            id: "req_alpha_1",
            projectId: "proj_alpha",
            status: "init",
            title: "Alpha Goal",
            updatedAt: "2026-06-14T00:00:00.000Z",
            workflowFileId: "wff_default"
          }
        ]}
        initialTasks={[
          {
            body: "Task 1",
            createdAt: "2026-06-14T00:00:00.000Z",
            deletedAt: null,
            dependsOn: [],
            executorLabel: "Model API",
            executorType: "model-api",
            id: "tsk_alpha_1",
            projectId: "proj_alpha",
            requirementId: "req_alpha_1",
            sourceItemId: "item_1",
            status: "running",
            title: "Run Alpha",
            updatedAt: "2026-06-14T00:00:00.000Z"
          },
          {
            body: "Task 2",
            createdAt: "2026-06-14T00:00:00.000Z",
            deletedAt: null,
            dependsOn: [],
            executorLabel: "Model API",
            executorType: "model-api",
            id: "tsk_alpha_2",
            projectId: "proj_alpha",
            requirementId: "req_alpha_1",
            sourceItemId: "item_2",
            status: "completed",
            title: "Done Alpha",
            updatedAt: "2026-06-14T00:00:00.000Z"
          }
        ]}
        initialWorkbenchAction="projects"
      />
    );

    expect(markup).toContain('data-testid="project-manager-modal"');
    expect(markup).toContain('data-testid="project-manager-open-create"');
    expect(markup).not.toContain('class="project-manager-create-form"');
    expect(markup).not.toContain('data-testid="project-create-dialog"');
    expect(markup).toContain("Alpha");
    expect(markup).toContain("Beta");
    expect(markup).toContain('data-testid="project-task-count-proj_alpha">2</strong>');
    expect(markup).toContain('data-testid="project-requirement-count-proj_alpha">1</strong>');
    expect(markup).toContain('data-testid="project-task-count-proj_beta">0</strong>');
    expect(markup).toContain("1 running");
    expect(markup).toContain("1 completed");
    expect(markup).toContain('aria-label="Rename Project Alpha"');
    expect(markup).toContain('aria-label="Delete Project Beta"');
  });

  it("does not repeat the active Project summary inside the workbench", () => {
    const markup = renderToStaticMarkup(
      <App
        initialProjects={[
          {
            artifactStorageMode: "local-only",
            createdAt: "2026-06-14T00:00:00.000Z",
            dbStrategy: "sqlite",
            id: "proj_test",
            name: "Project",
            updatedAt: "2026-06-14T00:00:00.000Z"
          }
        ]}
      />
    );

    expect(markup).not.toContain("current-project-card");
    expect(markup).toContain("project-switcher");
  });

  it("shows workflow navigation only inside Workflow Mode", () => {
    for (const page of ["tasks", "settings"] as const) {
      const html = renderToStaticMarkup(<App initialPage={page} />);
      expect(html).not.toContain('class="workflow-nav"');
      expect(html).toContain('aria-label="Settings"');
    }
    for (const [page, path] of [
      ["control-room", "/main"], ["requirements", "/requirements"],
      ["artifacts", "/artifacts"], ["workflow-templates", "/workflow-templates"]
    ] as const) {
      const html = renderToStaticMarkup(<App initialPage={page} />);
      expect(html).toContain('aria-label="Workflow pages"');
      expect(html).toContain(`href="${path}" aria-current="page"`);
    }
  });

  it("presents Settings as a top-right gear control", () => {
    const homeMarkup = renderToStaticMarkup(<App />);
    const settingsMarkup = renderToStaticMarkup(<App initialPage="settings" />);

    expect(homeMarkup).toContain('aria-label="Settings"');
    expect(homeMarkup).toContain('class="forge-icon-btn forge-icon-btn--secondary forge-icon-btn--md settings-icon-button"');
    expect(homeMarkup).toContain('class="settings-gear-icon"');
    expect(homeMarkup).not.toContain(">Settings</button>");
    expect(settingsMarkup).toContain(
      'aria-current="page" aria-label="Settings"'
    );
  });

  it("uses the Forge product name and a neutral product description", () => {
    const markup = renderToStaticMarkup(<App />);

    expect(markup).toContain("<h1>Forge</h1>");
    expect(markup).toContain(
      '<p class="brand-tagline">AI work orchestration control plane.</p>'
    );
    expect(markup).not.toContain("shipped AI work");
  });

  it("links the top-left brand lockup to the home page", () => {
    const markup = renderToStaticMarkup(<App initialPage="settings" />);

    expect(markup).toContain(
      '<a class="brand-lockup" aria-label="Home" href="/">'
    );
  });

  it("opens New Project in a modal instead of an inline drawer", () => {
    const markup = renderToStaticMarkup(
      <App initialWorkbenchAction="project" />
    );

    expect(markup).toContain('role="dialog"');
    expect(markup).toContain('id="project-modal-heading"');
    expect(markup).toContain("New Project");
    expect(markup).not.toContain("workbench-drawer");
  });

  it("does not duplicate the idle Project status in the creation modal", () => {
    const markup = renderToStaticMarkup(
      <App initialWorkbenchAction="project" />
    );

    expect(markup).toContain('id="project-modal-heading"');
    expect(markup).not.toContain("No project created yet");
    expect(markup).toContain("Choose a mode");
  });

  it("does not show the idle Requirement status in the creation modal", () => {
    const markup = renderToStaticMarkup(
      <App initialWorkbenchAction="requirement" />
    );

    expect(markup).toContain('id="requirement-modal-heading"');
    expect(markup).not.toContain("No requirement created yet");
  });

  it("does not show the idle Workflow status in template modals", () => {
    const markup = renderToStaticMarkup(
      <App
        initialPage="workflow-templates"
        initialWorkflowTemplateDialog="new"
      />
    );

    expect(markup).toContain('id="workflow-template-modal-heading"');
    expect(markup).not.toContain("No workflow imported yet");
  });

  it("restores the selected Project from local storage after reload", () => {
    const timestamp = "2026-06-14T00:00:00.000Z";
    const originalWindow = globalThis.window;
    const storage = {
      getItem: (key: string) =>
        key === "forge:selected-project-id" ? "proj_b" : null,
      removeItem: () => undefined,
      setItem: () => undefined
    };

    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        localStorage: storage
      }
    });

    try {
      const markup = renderToStaticMarkup(
        <App
          initialProjects={[
            {
              artifactStorageMode: "local-only",
              createdAt: timestamp,
              dbStrategy: "sqlite",
              id: "proj_a",
              name: "Project A",
              updatedAt: timestamp
            },
            {
              artifactStorageMode: "local-only",
              createdAt: timestamp,
              dbStrategy: "sqlite",
              id: "proj_b",
              name: "Project B",
              updatedAt: timestamp
            }
          ]}
          initialRequirements={[
            {
              body: "A body",
              createdAt: timestamp,
              deletedAt: null,
              errorMessage: null,
              id: "req_a",
              projectId: "proj_a",
              status: "init",
              title: "Project A requirement",
              updatedAt: timestamp,
              workflowFileId: "wf_1"
            },
            {
              body: "B body",
              createdAt: timestamp,
              deletedAt: null,
              errorMessage: null,
              id: "req_b",
              projectId: "proj_b",
              status: "init",
              title: "Project B requirement",
              updatedAt: timestamp,
              workflowFileId: "wf_1"
            }
          ]}
        />
      );

      expect(markup).toContain("Project B requirement");
      expect(markup).not.toContain("Project A requirement");
    } finally {
      Object.defineProperty(globalThis, "window", {
        configurable: true,
        value: originalWindow
      });
    }
  });

  it("reads stored Task Workflow template selections from local storage", () => {
    const storage = {
      getItem: (key: string) =>
        key === "forge:task-workflow-selections"
          ? JSON.stringify({ tsk_a: "wf_research" })
          : null,
      removeItem: () => undefined,
      setItem: () => undefined
    };

    expect(readStoredTaskWorkflowSelections(storage)).toEqual({
      tsk_a: "wf_research"
    });
  });

  it("treats empty modelConfigs as unconfigured even when project defaults to local-cli and honors manual CLI path overrides in top nav", () => {
    const timestamp = "2026-12-26T00:00:00.000Z";
    const unconfiguredMarkup = renderToStaticMarkup(
      <App
        initialExecutionSettings={{
          defaultExecutorType: "local-cli",
          defaultLocalCliPreset: "codex",
          defaultModelConfigId: "",
          localCliConfigured: true,
          modelBaseUrl: "https://api.openai.com/v1",
          modelConfigs: [],
          modelConfigured: false,
          modelName: "gpt-4.1-mini",
          modelProvider: "openai-compatible",
          updatedAt: timestamp
        }}
        initialPage="requirements"
        initialProjects={[
          {
            artifactStorageMode: "local-only",
            createdAt: timestamp,
            dbStrategy: "sqlite",
            defaultExecutorType: "local-cli",
            defaultLocalCliPreset: "codex",
            id: "proj_unconfigured",
            name: "Demo",
            updatedAt: timestamp
          }
        ]}
        initialRequirements={[
          {
            body: "Test goal",
            createdAt: timestamp,
            deletedAt: null,
            errorMessage: null,
            id: "req_1",
            projectId: "proj_unconfigured",
            status: "init",
            title: "Demo requirement",
            updatedAt: timestamp,
            workflowFileId: "wf_1"
          }
        ]}
      />
    );

    expect(unconfiguredMarkup).toContain("Model not configured");
    expect(unconfiguredMarkup).not.toContain("status-chip is-ready");

    const manualOverrideMarkup = renderToStaticMarkup(
      <App
        initialExecutionSettings={{
          defaultExecutorType: "local-cli",
          defaultLocalCliPreset: "trae",
          defaultModelConfigId: "mc_trae",
          localCliCommandOverride: "/opt/traecli",
          localCliConfigured: true,
          modelBaseUrl: "https://api.openai.com/v1",
          modelConfigs: [
            {
              apiKeyConfigured: false,
              configured: true,
              createdAt: timestamp,
              id: "mc_trae",
              kind: "local-cli",
              localCliCommandOverride: "/opt/traecli",
              localCliPreset: "trae",
              name: "Manual TRAE",
              updatedAt: timestamp
            }
          ],
          modelConfigured: false,
          modelName: "gpt-4.1-mini",
          modelProvider: "openai-compatible",
          updatedAt: timestamp
        }}
        initialPage="control-room"
        initialProjects={[
          {
            artifactStorageMode: "local-only",
            createdAt: timestamp,
            dbStrategy: "sqlite",
            defaultExecutorType: "local-cli",
            defaultLocalCliPreset: "trae",
            id: "proj_manual",
            name: "Demo",
            updatedAt: timestamp
          }
        ]}
      />
    );

    expect(manualOverrideMarkup).toContain("Manual TRAE");
    expect(manualOverrideMarkup).toContain("forge-beacon--success");
  });

  it("reads the stored Task Board Requirement filter from local storage", () => {
    const storage = {
      getItem: (key: string) =>
        key === "forge:task-board-requirement-id" ? " req_second " : null,
      removeItem: () => undefined,
      setItem: () => undefined
    };

    expect(readStoredTaskBoardRequirementId(storage)).toBe("req_second");
  });
});
