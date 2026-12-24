import type { Task } from "@forge/sdk";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { App } from "../../../web/src/App";
import { TaskBoard } from "../../../web/src/features/tasks/TaskBoard";
import { getMessages } from "../../../web/src/i18n";

describe("Workflow Runs", () => {
  it.each(["en", "zh"] as const)("links only visible dependencies and identifies runs in %s", locale => {
    const timestamp = "2026-06-14T00:00:00.000Z";
    const dates = { createdAt: timestamp, updatedAt: timestamp };
    const task: Task = {
      ...dates, id: "b", title: "Publish", body: "", dependsOn: ["a", "c", "hidden", "missing"],
      projectId: "p", requirementId: "r", sourceItemId: "i", deletedAt: null,
      executorLabel: "Model API", executorType: "model-api", status: "init"
    };
    const visible = [task, { ...task, id: "a", title: "Build", dependsOn: [] },
      { ...task, id: "c", title: "Check", dependsOn: [] }];
    const run = (taskId: string, id: string, updatedAt = timestamp) => ({
      nodeRuns: [],
      workflowRun: {
        ...dates, updatedAt, id, taskId, workflowFileId: "wf", executorAssignments: {}, status: "succeeded" as const
      }
    });
    const t = getMessages(locale);
    const markup = renderToStaticMarkup(
      <TaskBoard compact detailId="b" t={t} onDetail={vi.fn()}
        visibleTaskBoardTasks={visible}
        projectTasks={[...visible, { ...task, id: "hidden", title: "Prepare" }]}
        projectRequirements={[{
          ...dates, id: "r", projectId: "p", title: "Release", body: "", status: "tasks_generated",
          workflowMode: "dynamic", workflowFileId: "wf", deletedAt: null, errorMessage: null
        }]}
        workflowRunsByTaskId={{
          c: [run("c", "passed")],
          b: [run("b", "old"), run("b", "latest", "2026-06-14T00:01:00.000Z")]
        }}
        taskWorkflowFiles={[]} getSelectedTaskWorkflowId={() => ""}
        handleSelectTaskWorkflow={vi.fn()} handleOpenWorkflowRunExecutorDialog={vi.fn()}
        setWorkflowRunDetailDialog={vi.fn()}
      />
    );
    const dependencies = markup.split('class="task-dependencies">')[1].split("</dd>")[0];
    expect(dependencies).toContain(">Build</button>");
    expect(dependencies).toContain(">Check</button>");
    expect(dependencies).toContain("<span>Prepare</span>");
    expect(dependencies).toContain("<span>missing</span>");
    expect(dependencies.match(/forge-status-badge__label">[^<]+/g)?.map(label => label.split(">")[1]))
      .toEqual(locale === "zh" ? ["未满足", "已满足", "未满足", "未满足"] : ["Unmet", "Met", "Unmet", "Unmet"]);
    expect(markup).toContain(`disabled="">${t.workspace.rerunWorkflow}</button>`);
    expect(markup).toContain(locale === "zh"
      ? 'aria-label="查看详情 · 最新运行 · latest"' : 'aria-label="View details · Latest run · latest"');
    expect(markup).toContain(locale === "zh"
      ? 'aria-label="查看详情 · 历史运行 · old"' : 'aria-label="View details · History · old"');
  });

  it("renders Node Run id and status in separate layout targets", () => {
    const timestamp = "2026-06-14T00:00:00.000Z";
    const markup = renderToStaticMarkup(
      <App
        initialTaskDetailId="tsk_a"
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
            status: "init",
            title: "Requirement",
            updatedAt: timestamp,
            workflowFileId: "wf_1"
          }
        ]}
        initialTasks={[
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
            status: "init",
            title: "Task",
            updatedAt: timestamp
          }
        ]}
        initialWorkflowRunsByTaskId={{
          tsk_a: [
            {
              nodeRuns: [
                {
                  createdAt: timestamp,
                  dependsOn: [],
                  errorMessage: null,
                  id: "ndr_a",
                  nodeId: "write_travel_guide",
                  output: null,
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
                taskId: "tsk_a",
                updatedAt: timestamp,
                workflowFileId: "wf_2"
              }
            }
          ]
        }}
      />
    );

    expect(markup).toContain('class="node-run-id"');
    expect(markup).toContain('class="node-run-status"');
  });

  it("folds previous Workflow Runs while keeping the latest run expanded", () => {
    const timestamp = "2026-06-14T00:00:00.000Z";
    const markup = renderToStaticMarkup(
      <App
        initialTaskDetailId="tsk_a"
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
            status: "init",
            title: "Requirement",
            updatedAt: timestamp,
            workflowFileId: "wf_1"
          }
        ]}
        initialTasks={[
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
            status: "init",
            title: "Task",
            updatedAt: timestamp
          }
        ]}
        initialWorkflowRunsByTaskId={{
          tsk_a: [
            {
              nodeRuns: [
                {
                  createdAt: timestamp,
                  dependsOn: [],
                  errorMessage: "failed",
                  id: "ndr_old",
                  nodeId: "old-failed-node",
                  output: null,
                  sortOrder: 0,
                  status: "failed",
                  updatedAt: "2026-06-14T00:01:00.000Z",
                  workflowRunId: "wfr_old"
                }
              ],
              workflowRun: {
                createdAt: timestamp,
                executorAssignments: {},
                id: "wfr_old",
                status: "failed",
                taskId: "tsk_a",
                updatedAt: "2026-06-14T00:01:00.000Z",
                workflowFileId: "wf_2"
              }
            },
            {
              nodeRuns: [
                {
                  createdAt: timestamp,
                  dependsOn: [],
                  errorMessage: null,
                  id: "ndr_latest",
                  nodeId: "latest-succeeded-node",
                  output: "done",
                  sortOrder: 0,
                  status: "succeeded",
                  updatedAt: "2026-06-14T00:02:00.000Z",
                  workflowRunId: "wfr_latest"
                }
              ],
              workflowRun: {
                createdAt: timestamp,
                executorAssignments: {},
                id: "wfr_latest",
                status: "succeeded",
                taskId: "tsk_a",
                updatedAt: "2026-06-14T00:02:00.000Z",
                workflowFileId: "wf_2"
              }
            }
          ]
        }}
      />
    );

    expect(markup).toContain("View details");
    expect(markup).toContain("run-group-summary");
    expect(markup).toContain("run-group-timestamp");
    expect(markup).toContain("Latest run");
    expect(markup).toContain("History");
    expect(markup).toContain("latest-succeeded-node");
    expect(markup).not.toContain("old-failed-node");
    expect(markup).toContain(
      "Node details are folded. Open details to inspect this run."
    );
  });

  it("labels the action as rerunning the Workflow when a Task already has runs", () => {
    const timestamp = "2026-06-14T00:00:00.000Z";
    const markup = renderToStaticMarkup(
      <App
        initialTaskDetailId="tsk_a"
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
            status: "failed",
            title: "Task",
            updatedAt: timestamp
          }
        ]}
        initialWorkflowFiles={[
          {
            createdAt: timestamp,
            definition: JSON.stringify({
              name: "Task workflow",
              nodes: [
                {
                  dependsOn: [],
                  exit: { maxRetries: 1 },
                  id: "write",
                  outputs: ["artifact.md"],
                  type: "writing"
                }
              ]
            }),
            id: "wf_2",
            name: "Task workflow",
            nodeCount: 1,
            templateType: "custom"
          }
        ]}
        initialWorkflowRunsByTaskId={{
          tsk_a: [
            {
              nodeRuns: [
                {
                  createdAt: timestamp,
                  dependsOn: [],
                  errorMessage: null,
                  id: "ndr_a",
                  nodeId: "write",
                  output: "done",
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
                taskId: "tsk_a",
                updatedAt: timestamp,
                workflowFileId: "wf_2"
              }
            }
          ]
        }}
      />
    );

    expect(markup).toContain(">Rerun Workflow</button>");
    expect(markup).not.toContain(">Start Run</button>");
  });

  it("opens Workflow Run details instead of summarizing the current Workflow Node on Task cards", () => {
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
            status: "running",
            title: "Task",
            updatedAt: timestamp
          }
        ]}
        initialWorkflowFiles={[
          {
            definition: JSON.stringify({
              name: "Travel Guide",
              version: "1",
              inputs: [{ id: "task", description: "Approved travel guide task" }],
              skills: [
                {
                  id: "destination-research",
                  ref: "skill:destination-research"
                }
              ],
              artifacts: [
                {
                  id: "trip-brief",
                  type: "doc",
                  description: "Trip brief"
                }
              ],
              nodes: [
                {
                  id: "clarify-trip",
                  type: "analysis",
                  dependsOn: [],
                  uses: ["skill:destination-research"],
                  inputs: ["task"],
                  instruction: {
                    text: "Extract destination, dates, budget, travelers, and constraints."
                  },
                  outputs: [{ artifact: "trip-brief" }],
                  exit: {
                    maxRetries: 1,
                    criteria: ["Trip constraints are explicit."]
                  }
                },
                {
                  id: "design-itinerary",
                  type: "generation",
                  dependsOn: ["clarify-trip"],
                  uses: ["skill:destination-research"],
                  inputs: ["trip-brief"],
                  instruction: {
                    text: "Create the day-by-day itinerary."
                  },
                  outputs: [{ artifact: "draft-itinerary" }],
                  exit: {
                    maxRetries: 1,
                    criteria: ["Itinerary covers each travel day."]
                  }
                }
              ]
            }),
            id: "wf_2",
            name: "Travel Guide",
            nodeCount: 2,
            templateType: "custom",
            createdAt: timestamp
          }
        ]}
        initialWorkflowRunsByTaskId={{
          tsk_a: [
            {
              nodeRuns: [
                {
                  createdAt: timestamp,
                  dependsOn: [],
                  errorMessage: null,
                  id: "ndr_a",
                  nodeId: "clarify-trip",
                  output: null,
                  sortOrder: 0,
                  status: "running",
                  updatedAt: timestamp,
                  workflowRunId: "wfr_a"
                },
                {
                  createdAt: timestamp,
                  dependsOn: ["clarify-trip"],
                  errorMessage: null,
                  id: "ndr_b",
                  nodeId: "design-itinerary",
                  output: null,
                  sortOrder: 1,
                  status: "queued",
                  updatedAt: timestamp,
                  workflowRunId: "wfr_a"
                }
              ],
              workflowRun: {
                createdAt: timestamp,
                executorAssignments: {},
                id: "wfr_a",
                status: "running",
                taskId: "tsk_a",
                updatedAt: timestamp,
                workflowFileId: "wf_2"
              }
            }
          ]
        }}
        initialWorkflowRunDetailDialog={{
          taskId: "tsk_a",
          workflowRunId: "wfr_a"
        }}
      />
    );

    expect(markup).not.toContain('class="task-current-node"');
    expect(markup).not.toContain("run-group-summary");
    expect(markup).not.toContain("run-group-timestamp");
    expect(markup).toContain("Workflow Run details");
    expect(markup).toContain("Current node 1 / 2");
    expect(markup).toContain("clarify-trip");
    expect(markup).toContain("design-itinerary");
    expect(markup).toContain("Inputs");
    expect(markup).toContain("Outputs");
    expect(markup).toContain("Depends on");
    expect(markup).toContain("Execution trace");
    expect(markup).toContain("Process details have not been captured yet.");
  });

  it("shows a retry action for failed Workflow Nodes in the detail dialog", () => {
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
            status: "failed",
            title: "Task",
            updatedAt: timestamp
          }
        ]}
        initialWorkflowFiles={[
          {
            createdAt: timestamp,
            definition: JSON.stringify({
              name: "Travel Guide",
              version: "1",
              nodes: [
                {
                  dependsOn: [],
                  exit: { maxRetries: 1, criteria: ["Research is complete."] },
                  id: "clarify-trip",
                  inputs: [],
                  outputs: [],
                  type: "analysis"
                },
                {
                  dependsOn: ["clarify-trip"],
                  exit: { maxRetries: 1, criteria: ["Itinerary is complete."] },
                  id: "design-itinerary",
                  inputs: [],
                  outputs: [],
                  type: "generation"
                },
                {
                  dependsOn: ["design-itinerary"],
                  exit: { maxRetries: 1, criteria: ["Guide is localized."] },
                  id: "localize-guide",
                  inputs: [],
                  outputs: [],
                  type: "writing"
                }
              ]
            }),
            id: "wf_2",
            name: "Travel Guide",
            nodeCount: 3,
            templateType: "custom"
          }
        ]}
        initialWorkflowRunsByTaskId={{
          tsk_a: [
            {
              nodeRuns: [
                {
                  createdAt: timestamp,
                  dependsOn: [],
                  errorMessage: null,
                  id: "ndr_a",
                  nodeId: "clarify-trip",
                  output: "done",
                  sortOrder: 0,
                  status: "succeeded",
                  updatedAt: timestamp,
                  workflowRunId: "wfr_a"
                },
                {
                  createdAt: timestamp,
                  dependsOn: ["clarify-trip"],
                  errorMessage: "analysis failed",
                  id: "ndr_b",
                  nodeId: "design-itinerary",
                  output: null,
                  sortOrder: 1,
                  status: "failed",
                  updatedAt: timestamp,
                  workflowRunId: "wfr_a"
                },
                {
                  createdAt: timestamp,
                  dependsOn: ["design-itinerary"],
                  errorMessage: null,
                  id: "ndr_c",
                  nodeId: "localize-guide",
                  output: null,
                  sortOrder: 2,
                  status: "queued",
                  updatedAt: timestamp,
                  workflowRunId: "wfr_a"
                }
              ],
              workflowRun: {
                createdAt: timestamp,
                executorAssignments: {},
                id: "wfr_a",
                status: "failed",
                taskId: "tsk_a",
                updatedAt: timestamp,
                workflowFileId: "wf_2"
              }
            }
          ]
        }}
        initialWorkflowRunDetailDialog={{
          taskId: "tsk_a",
          workflowRunId: "wfr_a"
        }}
      />
    );

    expect(markup).toContain("Retry node");
    expect(markup).toContain("workflow-run-detail-retry-panel");
    expect(markup).toContain("workflow-run-detail-header");
    expect(markup).toContain("workflow-run-detail-body");
    expect(markup).toContain("Current node 2 / 3");
  });
});
