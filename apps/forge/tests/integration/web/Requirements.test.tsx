import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { App } from "../../../web/src/App";
import { getPathForPage, resolvePageFromPath } from "../../../web/src/app/routes";
import { formatManagementTimestamp } from "../../../web/src/shared/time";

describe("Requirements", () => {
  it("shows Requirements as read-only records until editing starts", () => {
    const timestamp = "2026-06-14T00:00:00.000Z";
    const projects = [
      {
        artifactStorageMode: "local-only" as const,
        createdAt: timestamp,
        dbStrategy: "sqlite" as const,
        id: "proj_test",
        name: "Project",
        updatedAt: timestamp
      }
    ];
    const requirements = [
      {
        body: "Build the requirements page.",
        createdAt: timestamp,
        deletedAt: null,
        errorMessage: null,
        id: "req_test",
        projectId: "proj_test",
        status: "init" as const,
        title: "Requirements page",
        updatedAt: timestamp,
        workflowFileId: "wf_1"
      }
    ];
    const homeMarkup = renderToStaticMarkup(
      <App initialProjects={projects} initialRequirements={requirements} />
    );
    const pageMarkup = renderToStaticMarkup(
      <App
        initialPage="requirements"
        initialProjects={projects}
        initialRequirements={requirements}
      />
    );

    expect(homeMarkup).toContain("View all Requirements");
    expect(homeMarkup).toContain("Delete Requirement");
    expect(homeMarkup).not.toContain("More Requirement actions");
    const finished = renderToStaticMarkup(
      <App initialProjects={projects} initialRequirements={[{ ...requirements[0]!, status: "completed" }]} />
    );
    expect(finished).toContain("All Requirements are complete");
    expect(finished).not.toContain("<h3>Requirements page</h3>");
    expect(pageMarkup).toContain("All Requirements");
    expect(pageMarkup).toContain("<h3>Requirements page</h3>");
    expect(pageMarkup).toContain("Build the requirements page.");
    const ordered = renderToStaticMarkup(
      <App initialPage="requirements" initialProjects={projects} initialRequirements={[
        { ...requirements[0]!, updatedAt: "2026-06-16T00:00:00.000Z" },
        { ...requirements[0]!, id: "new", title: "Newest goal", createdAt: "2026-06-15T00:00:00.000Z" }
      ]} />
    );
    expect(ordered).toMatch(/<h3>Newest goal<\/h3>[\s\S]*<h3>Requirements page<\/h3>/);
    expect(pageMarkup).toContain("Edit");
    expect(pageMarkup).toContain("Delete");
    expect(pageMarkup).not.toContain(
      '<button class="button-secondary" type="button">Home</button>'
    );
    expect(pageMarkup).not.toContain('aria-label="Rename Requirements page"');
    expect(pageMarkup).not.toContain("Save name");
    expect(pageMarkup).not.toContain("No requirement created yet");
  });

  it("shows management parameters for each Requirement", () => {
    const timestamp = "2026-06-14T00:00:00.000Z";
    const projects = [
      {
        artifactStorageMode: "local-only" as const,
        createdAt: timestamp,
        dbStrategy: "sqlite" as const,
        id: "proj_test",
        name: "Project",
        updatedAt: timestamp
      }
    ];
    const requirements = [
      {
        body: "Implement real Requirement management.",
        createdAt: timestamp,
        deletedAt: null,
        errorMessage: null,
        id: "req_manage",
        projectId: "proj_test",
        status: "tasks_generated" as const,
        title: "Requirement management",
        updatedAt: "2026-06-15T08:30:00.000Z",
        workflowFileId: "wf_requirement"
      }
    ];

    const markup = renderToStaticMarkup(
      <App
        initialDecompositionResults={[
          {
            createdAt: timestamp,
            id: "dec_manage",
            items: [
              {
                body: "Update the Requirement list.",
                dependsOn: [],
                executorLabel: "Model API",
                executorType: "model-api",
                id: "item_list",
                sortOrder: 0,
                title: "Requirement list"
              },
              {
                body: "Update the Requirement editor.",
                dependsOn: [],
                executorLabel: "Model API",
                executorType: "model-api",
                id: "item_editor",
                sortOrder: 1,
                title: "Requirement editor"
              }
            ],
            projectId: "proj_test",
            requirementId: "req_manage",
            summary: "Two manageable Task entries.",
            updatedAt: timestamp
          }
        ]}
        initialPage="requirements"
        initialProjects={projects}
        initialRequirements={requirements}
        initialTasks={[
          {
            body: "Update the Requirement list.",
            createdAt: timestamp,
            deletedAt: null,
            dependsOn: [],
            executorLabel: "Model API",
            executorType: "model-api",
            id: "task_list",
            projectId: "proj_test",
            requirementId: "req_manage",
            sourceItemId: "item_list",
            status: "running",
            title: "Requirement list",
            updatedAt: timestamp
          },
          {
            body: "Update the Requirement editor.",
            createdAt: timestamp,
            deletedAt: null,
            dependsOn: [],
            executorLabel: "Model API",
            executorType: "model-api",
            id: "task_editor",
            projectId: "proj_test",
            requirementId: "req_manage",
            sourceItemId: "item_editor",
            status: "completed",
            title: "Requirement editor",
            updatedAt: timestamp
          }
        ]}
        initialWorkflowFiles={[
          {
            createdAt: timestamp,
            definition: JSON.stringify({ name: "Requirement workflow", nodes: [] }),
            id: "wf_requirement",
            name: "Requirement workflow",
            nodeCount: 2,
            templateType: "custom"
          }
        ]}
      />
    );

    expect(markup).toContain('class="requirement-management-summary"');
    expect(markup).toContain('class="requirement-management-metrics"');
    expect(markup).not.toContain("Requirement ID");
    expect(markup).not.toContain("req_manage");
    expect(markup).toContain("Project");
    expect(markup).not.toContain("Workflow File");
    expect(markup).not.toContain("Requirement workflow");
    expect(markup).toContain("Created");
    expect(markup).toContain(formatManagementTimestamp(timestamp));
    expect(markup).toContain("Updated");
    expect(markup).toContain(
      formatManagementTimestamp("2026-06-15T08:30:00.000Z")
    );
    expect(markup).toContain("Decomposition items");
    expect(markup).toContain("2 items");
    expect(markup).toContain("Linked Tasks");
    expect(markup).toContain("2 Tasks");
    expect(markup).toContain("Next action");
    expect(markup).toContain("Track generated Tasks");
  });

  it("shows no next action for a completed Requirement", () => {
    const timestamp = "2026-06-14T00:00:00.000Z";
    const markup = renderToStaticMarkup(
      <App
        initialPage="requirements"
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
            body: "Accepted body.",
            createdAt: timestamp,
            deletedAt: null,
            errorMessage: null,
            id: "req_done",
            projectId: "proj_test",
            status: "completed",
            title: "Accepted Requirement",
            updatedAt: timestamp,
            workflowFileId: "wf_requirement"
          }
        ]}
      />
    );

    expect(markup).toContain("Next action");
    expect(markup).toContain("No next action");
    expect(markup).not.toContain("Review accepted output");
  });

  it("shows current Requirement status and task generation from the home page", () => {
    const timestamp = "2026-06-14T00:00:00.000Z";
    const projects = [
      {
        artifactStorageMode: "local-only" as const,
        createdAt: timestamp,
        dbStrategy: "sqlite" as const,
        id: "proj_test",
        name: "Project",
        updatedAt: timestamp
      }
    ];
    const requirements = [
      {
        body: "Turn the approved requirement into executable Tasks.",
        createdAt: timestamp,
        deletedAt: null,
        errorMessage: null,
        id: "req_ready",
        projectId: "proj_test",
        status: "ready_to_generate_tasks" as const,
        title: "Approved requirement",
        updatedAt: timestamp,
        workflowFileId: "wf_1"
      }
    ];

    const markup = renderToStaticMarkup(
      <App
        initialDecompositionResults={[
          {
            createdAt: timestamp,
            id: "dec_ready",
            items: [
              {
                body: "Create the first executable Task.",
                dependsOn: [],
                executorLabel: "Model API",
                executorType: "model-api",
                id: "item_first",
                sortOrder: 0,
                title: "First generated Task"
              }
            ],
            projectId: "proj_test",
            requirementId: "req_ready",
            summary: "Ready to generate Tasks.",
            updatedAt: timestamp
          }
        ]}
        initialProjects={projects}
        initialRequirements={requirements}
      />
    );

    expect(markup).toContain("Current Requirement");
    expect(markup).toContain("Approved requirement");
    expect(markup).toContain('class="requirement-current-status"');
    expect(markup).toContain("Ready to generate Tasks");
    expect(markup).toContain("Generate Tasks");
    expect(markup).toContain('class="workflow-focus"');
    expect(markup).toContain('class="workflow-actions"');
    const actions = markup.split('class="workflow-actions"')[1].split("</div>")[0];
    expect(actions.match(/forge-btn--ember/g)).toHaveLength(1);
    expect(actions).toMatch(/forge-btn--secondary forge-btn--md"[^>]*>Edit</);
    expect(actions).toMatch(/forge-btn--secondary forge-btn--md"[^>]*>Reset Requirement</);
    expect(actions).toMatch(/forge-btn--danger forge-btn--md"[^>]*>Delete Requirement</);
    expect(markup).toContain('aria-pressed="true"');
    expect(markup).toContain("Goal");
  });

  it("opens a dialog to edit the current Requirement details from the home page", () => {
    const timestamp = "2026-06-14T00:00:00.000Z";
    const projects = [
      {
        artifactStorageMode: "local-only" as const,
        createdAt: timestamp,
        dbStrategy: "sqlite" as const,
        id: "proj_test",
        name: "Project",
        updatedAt: timestamp
      }
    ];
    const requirements = [
      {
        body: "Keep the visible Requirement name current.",
        createdAt: timestamp,
        deletedAt: null,
        errorMessage: null,
        id: "req_current",
        projectId: "proj_test",
        status: "init" as const,
        title: "Current editable requirement",
        updatedAt: timestamp,
        workflowFileId: "wf_1"
      }
    ];

    const readOnlyMarkup = renderToStaticMarkup(
      <App initialProjects={projects} initialRequirements={requirements} />
    );
    const editingMarkup = renderToStaticMarkup(
      <App
        initialEditingRequirementId="req_current"
        initialProjects={projects}
        initialRequirements={requirements}
      />
    );

    expect(readOnlyMarkup).toContain(
      'aria-label="Edit Current editable requirement"'
    );
    expect(readOnlyMarkup).not.toContain("Rename");
    expect(editingMarkup).toContain('role="dialog"');
    expect(editingMarkup).toContain("requirement-name-dialog");
    expect(editingMarkup).not.toContain('class="compact-record-rename-form"');
    expect(editingMarkup).toContain("Requirement name");
    expect(editingMarkup).toContain('value="Current editable requirement"');
    expect(editingMarkup).toContain("Requirement description");
    expect(editingMarkup).toContain("Keep the visible Requirement name current.");
    expect(editingMarkup).toContain("Save Requirement");
    expect(editingMarkup).toContain("Cancel");
  });

  it("opens a clarification answer dialog for Requirements that need more input", () => {
    const timestamp = "2026-06-14T00:00:00.000Z";
    const projects = [
      {
        artifactStorageMode: "local-only" as const,
        createdAt: timestamp,
        dbStrategy: "sqlite" as const,
        id: "proj_test",
        name: "Project",
        updatedAt: timestamp
      }
    ];
    const requirements = [
      {
        body: "Write an LLM Wiki material.",
        createdAt: timestamp,
        deletedAt: null,
        errorMessage:
          "Need target reader details.\n- Who is the target reader?\n- Which output format is expected?",
        id: "req_clarify",
        projectId: "proj_test",
        status: "decomposition_failed" as const,
        title: "LLM Wiki material",
        updatedAt: timestamp,
        workflowFileId: "wf_1"
      }
    ];

    const readOnlyMarkup = renderToStaticMarkup(
      <App initialProjects={projects} initialRequirements={requirements} />
    );
    const dialogMarkup = renderToStaticMarkup(
      <App
        initialClarificationRequirementId="req_clarify"
        initialProjects={projects}
        initialRequirements={requirements}
      />
    );

    expect(readOnlyMarkup).toContain("Answer questions");
    expect(readOnlyMarkup).not.toContain(">Start requirement</button>");
    expect(readOnlyMarkup).toContain("Answer clarification for LLM Wiki material");
    expect(readOnlyMarkup).toContain("Need target reader details.");
    expect(dialogMarkup).toContain("clarification-dialog");
    expect(dialogMarkup).toContain("/brand/forge-listen.svg");
    expect(dialogMarkup).toContain("Who is the target reader?");
    expect(dialogMarkup).toContain("Which output format is expected?");
    expect(dialogMarkup).toContain("Your answers");
    expect(dialogMarkup).toContain("Submit answers and decompose");
    expect(dialogMarkup).not.toContain("Save answers");
  });

  it("shows legacy Requirement statuses instead of empty badges", () => {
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
            body: "Legacy requirement status from an existing database.",
            createdAt: timestamp,
            deletedAt: null,
            errorMessage: null,
            id: "req_legacy",
            projectId: "proj_test",
            status: "open" as never,
            title: "Legacy requirement",
            updatedAt: timestamp,
            workflowFileId: "wf_1"
          }
        ]}
      />
    );

    expect(markup).toContain('class="requirement-current-status"');
    expect(markup).toContain("Open");
    expect(markup).toContain(">Start requirement</button>");
  });

  it("shows a planning action for open Requirements without generated Tasks", () => {
    const timestamp = "2026-06-14T00:00:00.000Z";
    const projects = [
      {
        artifactStorageMode: "local-only" as const,
        createdAt: timestamp,
        dbStrategy: "sqlite" as const,
        id: "proj_test",
        name: "Project",
        updatedAt: timestamp
      }
    ];
    const requirements = [
      {
        body: "Write a research report about LLM Wiki.",
        createdAt: timestamp,
        deletedAt: null,
        errorMessage: null,
        id: "req_test",
        projectId: "proj_test",
        status: "init" as const,
        title: "LLM Wiki research report",
        updatedAt: timestamp,
        workflowFileId: "wf_1"
      }
    ];

    const markup = renderToStaticMarkup(
      <App
        initialExecutionSettings={{
          defaultExecutorType: "model-api",
          modelBaseUrl: "https://api.openai.com/v1",
          modelConfigured: true,
          modelName: "gpt-5",
          modelProvider: "openai",
          updatedAt: timestamp
        }}
        initialPage="requirements"
        initialProjects={projects}
        initialRequirements={requirements}
      />
    );

    expect(markup).toContain(">Start requirement</button>");
    expect(markup).not.toContain("Decompose Requirement");
    expect(markup).not.toContain("Start Auto-Loop");
    expect(markup).toContain("LLM Wiki research report");
  });

  it("shows Requirement actions directly with confirmation hints", () => {
    const timestamp = "2026-06-14T00:00:00.000Z";
    const requirements = [
      {
        body: "Reset or remove this requirement.",
        createdAt: timestamp,
        deletedAt: null,
        errorMessage: null,
        id: "req_actions",
        projectId: "proj_test",
        status: "tasks_generated" as const,
        title: "Requirement actions",
        updatedAt: timestamp,
        workflowFileId: "wf_requirement"
      }
    ];

    const markup = renderToStaticMarkup(
      <App initialPage="requirements" initialRequirements={requirements} />
    );

    expect(markup).not.toContain("More Requirement actions");
    expect(markup).toContain("Reset Requirement");
    expect(markup).toContain("Delete Requirement");
    expect(markup).toContain("Reset this Requirement?");
    expect(markup).toContain("Delete this Requirement?");
  });

  it("guides users to create a Project when opening Requirements with no Project", () => {
    const markup = renderToStaticMarkup(<App initialPage="requirements" />);

    expect(markup).toContain("Create a Project to manage Requirements");
    expect(markup).toContain("New Project");
    expect(markup).not.toContain("Create a Requirement to describe your goal.");
  });

  it("resolves the Requirements page route", () => {
    expect(resolvePageFromPath("/requirements")).toBe("requirements");
    expect(getPathForPage("requirements")).toBe("/requirements");
  });

  it("shows Requirement acceptance as blocked until all linked Tasks finish", () => {
    const timestamp = "2026-06-14T00:00:00.000Z";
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
          }
        ]}
        initialRequirements={[
          {
            body: "Body",
            createdAt: timestamp,
            deletedAt: null,
            errorMessage: null,
            id: "req_a",
            projectId: "proj_a",
            status: "tasks_generated",
            title: "Requirement",
            updatedAt: timestamp,
            workflowFileId: "wf_1"
          }
        ]}
        initialTasks={[
          {
            body: "First task body",
            createdAt: timestamp,
            deletedAt: null,
            dependsOn: [],
            executorLabel: "Model API",
            executorType: "model-api",
            id: "tsk_first",
            projectId: "proj_a",
            requirementId: "req_a",
            sourceItemId: "item_first",
            status: "init",
            title: "First task",
            updatedAt: timestamp
          },
          {
            body: "Task body",
            createdAt: timestamp,
            deletedAt: null,
            dependsOn: [],
            executorLabel: "Model API",
            executorType: "model-api",
            id: "tsk_a",
            projectId: "proj_a",
            requirementId: "req_a",
            sourceItemId: "item_a",
            status: "pending_acceptance",
            title: "Task",
            updatedAt: timestamp
          }
        ]}
      />
    );

    expect(markup).toContain("1 Task unfinished");
    expect(markup).not.toContain(">Accept</button>");
    expect(markup).not.toContain(">Accept Task</button>");
  });

  it("reviews the final Task Artifact from Requirement acceptance", () => {
    const timestamp = "2026-06-14T00:00:00.000Z";
    const markup = renderToStaticMarkup(
      <App
        initialRequirementAcceptanceDialog="req_a"
        initialProjects={[
          {
            artifactStorageMode: "local-only",
            createdAt: timestamp,
            dbStrategy: "sqlite",
            id: "proj_a",
            name: "Project A",
            updatedAt: timestamp
          }
        ]}
        initialRequirements={[
          {
            body: "Body",
            createdAt: timestamp,
            deletedAt: null,
            errorMessage: null,
            id: "req_a",
            projectId: "proj_a",
            status: "tasks_generated",
            title: "Requirement",
            updatedAt: timestamp,
            workflowFileId: "wf_1"
          }
        ]}
        initialTasks={[
          {
            body: "First task body",
            createdAt: timestamp,
            deletedAt: null,
            dependsOn: [],
            executorLabel: "Model API",
            executorType: "model-api",
            id: "tsk_first",
            projectId: "proj_a",
            requirementId: "req_a",
            sourceItemId: "item_first",
            status: "pending_acceptance",
            title: "First task",
            updatedAt: timestamp
          },
          {
            body: "Final task body",
            createdAt: timestamp,
            deletedAt: null,
            dependsOn: [],
            executorLabel: "Model API",
            executorType: "model-api",
            id: "tsk_final",
            projectId: "proj_a",
            requirementId: "req_a",
            sourceItemId: "item_final",
            status: "pending_acceptance",
            title: "Final task",
            updatedAt: timestamp
          }
        ]}
        initialWorkflowFiles={[
          {
            createdAt: timestamp,
            definition: JSON.stringify({
              name: "Artifact review workflow",
              version: "1.1",
              artifacts: [
                {
                  description: "Final acceptance packet",
                  id: "final-packet",
                  path: "final-packet.md",
                  type: "markdown"
                }
              ],
              nodes: [
                {
                  dependsOn: [],
                  exit: { maxRetries: 1 },
                  id: "produce",
                  outputs: [{ artifact: "final-packet" }],
                  type: "writing"
                }
              ]
            }),
            id: "wf_2",
            name: "Artifact review workflow",
            nodeCount: 1,
            templateType: "custom"
          }
        ]}
        initialWorkflowRunsByTaskId={{
          tsk_final: [
            {
              nodeRuns: [
                {
                  createdAt: timestamp,
                  dependsOn: [],
                  errorMessage: null,
                  id: "ndr_a",
                  nodeId: "produce",
                  output:
                    "好的，收到。\n\n以下是最终版Markdown文档：\n\n```markdown\n# Final packet content\n\n- Ready for review\n```",
                  sortOrder: 0,
                  status: "succeeded",
                  updatedAt: timestamp,
                  workflowRunId: "wfr_a"
                }
              ],
              workflowRun: {
                createdAt: timestamp,
                executorAssignments: {},
                id: "wfr_a",
                status: "succeeded",
                taskId: "tsk_final",
                updatedAt: timestamp,
                workflowFileId: "wf_2"
              }
            }
          ]
        }}
      />
    );

    expect(markup).toContain(">Accept</button>");
    expect(markup).toContain("Review final Artifact");
    expect(markup).toContain("final-packet.md");
    expect(markup).toContain("artifact-file-button-md");
    expect(markup).toContain("artifact-file-extension");
    expect(markup).toContain("Final acceptance packet");
    expect(markup).toContain("# Final packet content");
    expect(markup).not.toContain("好的，收到");
    expect(markup).not.toContain("以下是最终版Markdown文档");
    expect(markup).toContain(">View node Artifacts</button>");
    expect(markup).toContain(">Accept output</button>");
    expect(markup).toContain(">Reject and rerun</button>");
    expect(markup).not.toContain(">Accept Task</button>");
    expect(markup).not.toContain("Task Workflow Template");
  });

  it("renders editable decomposition result executor controls before Tasks are generated", () => {
    const timestamp = "2026-06-15T08:30:00.000Z";
    const markup = renderToStaticMarkup(
      <App
        initialDecompositionResults={[
          {
            createdAt: timestamp,
            id: "dcr_exec",
            items: [
              {
                body: "Implement executor assignment.",
                dependsOn: [],
                executorLabel: "Model API",
                executorType: "model-api",
                id: "item_executor_assignment",
                sortOrder: 0,
                title: "Executor assignment"
              }
            ],
            projectId: "proj_test",
            requirementId: "req_exec",
            summary: "Review the executor assignment before generating Tasks.",
            updatedAt: timestamp
          }
        ]}
        initialExecutionSettings={{
          defaultExecutorType: "model-api",
          defaultModelConfigId: "mc_api",
          modelBaseUrl: "https://api.openai.com/v1",
          modelConfigs: [
            {
              apiKeyConfigured: true,
              configured: true,
              createdAt: timestamp,
              id: "mc_api",
              kind: "model-api",
              modelName: "gpt-4.1-mini",
              modelProvider: "openai",
              name: "Model API",
              updatedAt: timestamp
            }
          ],
          modelConfigured: true,
          modelName: "gpt-4.1-mini",
          modelProvider: "openai",
          updatedAt: timestamp
        }}
        initialPage="requirements"
        initialProjects={[
          {
            artifactStorageMode: "local-only",
            createdAt: timestamp,
            dbStrategy: "sqlite",
            id: "proj_test",
            name: "Forge Ops",
            updatedAt: timestamp
          }
        ]}
        initialRequirements={[
          {
            body: "Make generated Tasks editable.",
            createdAt: timestamp,
            deletedAt: null,
            errorMessage: null,
            id: "req_exec",
            projectId: "proj_test",
            status: "ready_to_generate_tasks",
            title: "Editable executors",
            updatedAt: timestamp,
            workflowFileId: "wf_requirement"
          }
        ]}
      />
    );

    expect(markup).toContain("Decomposition result");
    expect(markup).toContain("Save decomposition");
    expect(markup).toContain("Executor assignment");
    expect(markup).toContain("Executor");
    expect(markup).toContain("Model API");
  });

  it("renders a progress action for an async Requirement decomposition", () => {
    const timestamp = "2026-06-15T08:30:00.000Z";
    const markup = renderToStaticMarkup(
      <App
        initialPage="requirements"
        initialProjects={[
          {
            artifactStorageMode: "local-only",
            createdAt: timestamp,
            dbStrategy: "sqlite",
            id: "proj_test",
            name: "Forge Ops",
            updatedAt: timestamp
          }
        ]}
        initialRequirements={[
          {
            body: "Decompose through a selected agent.",
            createdAt: timestamp,
            deletedAt: null,
            errorMessage: null,
            id: "req_async",
            projectId: "proj_test",
            status: "decomposing",
            title: "Async decomposition",
            updatedAt: timestamp,
            workflowFileId: "wf_requirement"
          }
        ]}
      />
    );

    expect(markup).toContain("Decomposing");
    expect(markup).toContain("View progress");
    expect(markup).toContain("View decomposition progress");
  });

  it("renders isolated requirement worktree controls for syncing and applying changes", () => {
    const timestamp = "2026-06-15T08:30:00.000Z";
    const markup = renderToStaticMarkup(
      <App
        initialPage="requirements"
        initialProjects={[
          {
            artifactStorageMode: "local-only",
            createdAt: timestamp,
            dbStrategy: "sqlite",
            id: "proj_test",
            name: "Forge Ops",
            updatedAt: timestamp,
            workspacePath: "/tmp/forge-repo"
          }
        ]}
        initialRequirements={[
          {
            body: "Deliver feature inside an isolated worktree.",
            createdAt: timestamp,
            deletedAt: null,
            errorMessage: null,
            id: "req_isolated",
            isolated: true,
            projectId: "proj_test",
            status: "tasks_generated",
            title: "Isolated Requirement",
            updatedAt: timestamp,
            workflowFileId: "wf_requirement",
            workspace: {
              base: "abcdef1234567890",
              path: "/tmp/.forge/worktrees/req-demo",
              root: "/tmp/forge-repo",
              verifiedTree: "1234567890abcdef"
            }
          }
        ]}
        initialTasks={[
          {
            body: "Build feature",
            createdAt: timestamp,
            deletedAt: null,
            dependsOn: [],
            executorLabel: "Codex CLI",
            executorType: "local-cli",
            id: "tsk_isolated_1",
            projectId: "proj_test",
            requirementId: "req_isolated",
            sourceItemId: "item_1",
            status: "pending_acceptance",
            title: "Build feature",
            updatedAt: timestamp
          }
        ]}
      />
    );

    expect(markup).toContain("Requirement worktree");
    expect(markup).toContain("abcdef12");
    expect(markup).toContain("View file changes");
    expect(markup).toContain("Sync &amp; re-verify");
    expect(markup).toContain("Apply to project");
  });
});
