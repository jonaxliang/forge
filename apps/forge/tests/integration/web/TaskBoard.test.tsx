import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { App } from "../../../web/src/App";
import { applyRealtimeTaskEvent, applyRealtimeWorkflowRunEvent } from "../../../web/src/features/tasks/task-state";
import { getTaskRunOrder, getVisibleTaskBoardTasks } from "../../../web/src/features/tasks/board";
import { formatManagementTimestamp } from "../../../web/src/shared/time";

describe("Task Board", () => {
  it("separates direct threads from workflow and legacy tasks in the same project", () => {
    const timestamp = "2026-06-14T00:00:00.000Z";
    const project = {
      id: "project", name: "Project", createdAt: timestamp, updatedAt: timestamp,
      artifactStorageMode: "local-only", dbStrategy: "sqlite"
    } as const;
    const base = {
      projectId: project.id, requirementId: "req", body: "Inspect output",
      createdAt: timestamp, updatedAt: timestamp, deletedAt: null, dependsOn: [],
      executorLabel: "Model API", executorType: "model-api" as const, status: "init" as const
    };
    const workflow = { ...base, id: "w", sourceItemId: "item", title: "Planned work", mode: "workflow" as const };
    const legacy = { ...base, id: "l", sourceItemId: "old", title: "Legacy work" };
    const direct = {
      ...base, id: "d", sourceItemId: "d", requirementId: "direct:project",
      title: "Direct conversation", mode: "direct" as const
    };
    const props = { initialProjects: [project], initialTasks: [workflow, legacy, direct] };
    const threads = renderToStaticMarkup(<App {...props} initialPage="tasks" />);
    expect(threads).toContain(direct.title);
    expect(threads).not.toContain(workflow.title);
    expect(threads).not.toContain(legacy.title);

    const board = renderToStaticMarkup(<App {...props} initialPage="control-room" />);
    expect(board).toContain(workflow.title);
    expect(board).toContain(legacy.title);
    expect(board).not.toContain(direct.title);
  });

  it("keeps workflow template summaries out of the home workspace", () => {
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
        initialRequirements={[
          {
            body: "Body",
            createdAt: "2026-06-14T00:00:00.000Z",
            deletedAt: null,
            errorMessage: null,
            id: "req_test",
            projectId: "proj_test",
            status: "init",
            title: "Requirement",
            updatedAt: "2026-06-14T00:00:00.000Z",
            workflowFileId: "wf_1"
          }
        ]}
        initialWorkflowFiles={[
          {
            createdAt: "2026-06-14T00:00:00.000Z",
            definition: JSON.stringify({
              name: "Requirement split",
              scope: "requirement",
              nodes: [
                {
                  dependsOn: [],
                  exit: { maxRetries: 1 },
                  id: "split",
                  outputs: ["tasks.md"],
                  type: "task-drafting"
                }
              ],
            }),
            id: "wf_1",
            name: "Requirement split",
            nodeCount: 2,
          },
          {
            createdAt: "2026-06-14T00:00:00.000Z",
            definition: JSON.stringify({
              name: "Task run",
              nodes: [
                {
                  dependsOn: [],
                  exit: { maxRetries: 1 },
                  id: "code",
                  outputs: ["diff.patch"],
                  type: "code-change"
                }
              ],
            }),
            id: "wf_2",
            name: "Task run",
            nodeCount: 3,
          },
          {
            createdAt: "2026-06-14T00:00:00.000Z",
            definition: JSON.stringify({
              name: "Review",
              nodes: [
                {
                  dependsOn: [],
                  exit: { maxRetries: 1 },
                  id: "review",
                  outputs: ["review.md"],
                  type: "human-review"
                }
              ],
            }),
            id: "wf_3",
            name: "Review",
            nodeCount: 1,
          },
          {
            createdAt: "2026-06-14T00:00:00.000Z",
            definition: JSON.stringify({
              name: "Deploy",
              nodes: [
                {
                  dependsOn: [],
                  exit: { maxRetries: 1 },
                  id: "deploy",
                  outputs: ["release.md"],
                  type: "deployment"
                }
              ],
            }),
            id: "wf_4",
            name: "Deploy",
            nodeCount: 4,
          },
          {
            createdAt: "2026-06-14T00:00:00.000Z",
            definition: JSON.stringify({
              name: "Hidden fourth",
              nodes: [
                {
                  dependsOn: [],
                  exit: { maxRetries: 1 },
                  id: "draft",
                  outputs: ["draft.md"],
                  type: "writing-draft"
                }
              ],
            }),
            id: "wf_5",
            name: "Hidden fourth",
            nodeCount: 5,
          }
        ]}
      />
    );

    expect(markup).not.toContain("Template list");
    expect(markup).not.toContain("workspace-template-section");
    expect(markup).not.toContain("需求拆解模板");
    expect(markup).not.toContain("Deploy");
    expect(markup).not.toContain("Hidden fourth");
    expect(markup).toContain("studio-footer");
    expect(markup).toContain("AI work orchestration control plane");
    expect(markup).not.toContain(">requirement<");
  });

  it("does not replace the removed home template list with an empty state", () => {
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
        initialRequirements={[
          {
            body: "Body",
            createdAt: "2026-06-14T00:00:00.000Z",
            deletedAt: null,
            errorMessage: null,
            id: "req_test",
            projectId: "proj_test",
            status: "init",
            title: "Requirement",
            updatedAt: "2026-06-14T00:00:00.000Z",
            workflowFileId: "wf_requirement"
          }
        ]}
        initialWorkflowFiles={[
          {
            createdAt: "2026-06-14T00:00:00.000Z",
            definition: JSON.stringify({
              name: "Requirement split",
              nodes: [
                {
                  dependsOn: [],
                  exit: { maxRetries: 1 },
                  id: "split",
                  outputs: ["tasks.md"],
                  type: "task-drafting"
                }
              ],
            }),
            id: "wf_requirement",
            name: "Requirement split",
            nodeCount: 2,
          },
          {
            createdAt: "2026-06-14T00:00:00.000Z",
            definition: JSON.stringify({
              name: "Research Analysis",
              nodes: [
                {
                  dependsOn: [],
                  exit: { maxRetries: 1 },
                  id: "analyze",
                  outputs: ["analysis.md"],
                  type: "research-analysis"
                }
              ],
            }),
            id: "wf_research",
            name: "Research Analysis",
            nodeCount: 3,
          },
          {
            createdAt: "2026-06-14T00:00:00.000Z",
            definition: JSON.stringify({
              name: "自主测试任务完成",
              nodes: [
                {
                  dependsOn: [],
                  exit: { maxRetries: 1 },
                  id: "write_travel_guide",
                  outputs: ["travel-guide.md"],
                  type: "coding"
                }
              ],
            }),
            id: "wf_travel",
            name: "自主测试任务完成",
            nodeCount: 1,
          }
        ]}
      />
    );

    expect(markup).not.toContain("Template list");
    expect(markup).not.toContain("workspace-template-section");
    expect(markup).not.toContain("需求拆解模板");
    expect(markup).not.toContain("调研分析模板");
    expect(markup).not.toContain("旅行指南编写测试模板");
    expect(markup).not.toContain("No recipe preview");
    expect(markup).toContain("studio-footer");
  });

  it("places the general footer below the Task Board", () => {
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
        initialRequirements={[
          {
            body: "Body",
            createdAt: "2026-06-14T00:00:00.000Z",
            deletedAt: null,
            errorMessage: null,
            id: "req_test",
            projectId: "proj_test",
            status: "init",
            title: "Requirement",
            updatedAt: "2026-06-14T00:00:00.000Z",
            workflowFileId: "wf_1"
          }
        ]}
        initialWorkflowFiles={[
          {
            createdAt: "2026-06-14T00:00:00.000Z",
            definition: "name: Task run",
            id: "wf_1",
            name: "Task run",
            nodeCount: 3,
          }
        ]}
      />
    );

    expect(markup).not.toContain("workspace-aside");
    expect(markup).not.toContain("workspace-template-section");
    expect(markup).toContain("studio-footer");
    expect(markup.indexOf('class="task-board"')).toBeLessThan(
      markup.indexOf("studio-footer")
    );
  });

  it("omits empty lanes until the board is opened", () => {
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
        initialRequirements={[
          {
            body: "Body",
            createdAt: "2026-06-14T00:00:00.000Z",
            deletedAt: null,
            errorMessage: null,
            id: "req_test",
            projectId: "proj_test",
            status: "init",
            title: "Requirement",
            updatedAt: "2026-06-14T00:00:00.000Z",
            workflowFileId: "wf_1"
          }
        ]}
      />
    );

    expect(markup).not.toContain('class="task-column"');
    expect(markup).not.toContain("mascot-cue-lane");
  });

  it("orders Tasks for run-all by dependency before dependent work", () => {
    expect(
      getTaskRunOrder([
        { dependsOn: ["task_a"], id: "task_b" },
        { dependsOn: [], id: "task_a" },
        { dependsOn: ["task_b"], id: "task_c" }
      ])
    ).toEqual(["task_a", "task_b", "task_c"]);
  });

  it("scopes generated work to the selected Project", () => {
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
        initialTasks={[
          {
            body: "A task body",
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
            title: "Project A task",
            updatedAt: timestamp
          },
          {
            body: "B task body",
            createdAt: timestamp,
            deletedAt: null,
            dependsOn: [],
            executorLabel: "Model API",
            executorType: "model-api",
            id: "tsk_b",
            projectId: "proj_b",
            requirementId: "req_b",
            sourceItemId: "item_b",
            status: "init",
            title: "Project B task",
            updatedAt: timestamp
          }
        ]}
      />
    );

    expect(markup).toContain("Project A requirement");
    expect(markup).toContain("Project A task");
    expect(markup).not.toContain("Project B requirement");
    expect(markup).not.toContain("Project B task");
  });

  it("filters Task Board tasks by Requirement", () => {
    const timestamp = "2026-06-14T00:00:00.000Z";
    const tasks = [
      {
        body: "First body",
        createdAt: timestamp,
        deletedAt: null,
        dependsOn: [],
        executorLabel: "Model API",
        executorType: "model-api" as const,
        id: "tsk_first",
        projectId: "proj_test",
        requirementId: "req_first",
        sourceItemId: "item_first",
        status: "init" as const,
        title: "First task",
        updatedAt: timestamp
      },
      {
        body: "Second body",
        createdAt: timestamp,
        deletedAt: null,
        dependsOn: [],
        executorLabel: "Model API",
        executorType: "model-api" as const,
        id: "tsk_second",
        projectId: "proj_test",
        requirementId: "req_second",
        sourceItemId: "item_second",
        status: "failed" as const,
        title: "Second task",
        updatedAt: timestamp
      }
    ];

    expect(getVisibleTaskBoardTasks(tasks, "")).toEqual(tasks);
    expect(getVisibleTaskBoardTasks(tasks, "req_first")).toEqual([tasks[0]]);
    expect(getVisibleTaskBoardTasks(tasks, "req_missing")).toEqual([]);
  });

  it("formats management timestamps in the requested local time zone", () => {
    expect(
      formatManagementTimestamp("2026-06-23T06:21:00.000Z", "Asia/Shanghai")
    ).toBe("2026-06-23 14:21");
  });

  it("applies realtime Task updates to the Task Board state", () => {
    const timestamp = "2026-06-14T00:00:00.000Z";
    const task = {
      body: "First body",
      createdAt: timestamp,
      deletedAt: null,
      dependsOn: [],
      executorLabel: "Model API",
      executorType: "model-api" as const,
      id: "tsk_first",
      projectId: "proj_test",
      requirementId: "req_first",
      sourceItemId: "item_first",
      status: "init" as const,
      title: "First task",
      updatedAt: timestamp
    };

    expect(
      applyRealtimeTaskEvent([task], {
        task: {
          ...task,
          status: "running",
          updatedAt: "2026-06-14T00:01:00.000Z"
        },
        type: "task.updated"
      })
    ).toEqual([
      {
        ...task,
        status: "running",
        updatedAt: "2026-06-14T00:01:00.000Z"
      }
    ]);
  });

  it("applies realtime Workflow Run and Node Run updates to the Task Board state", () => {
    const timestamp = "2026-06-14T00:00:00.000Z";
    const workflowRun = {
      createdAt: timestamp,
      executorAssignments: {},
      id: "wfr_first",
      status: "running" as const,
      taskId: "tsk_first",
      updatedAt: timestamp,
      workflowFileId: "wf_task"
    };
    const nodeRun = {
      createdAt: timestamp,
      dependsOn: [],
      errorMessage: null,
      id: "ndr_plan",
      nodeId: "plan",
      output: null,
      sortOrder: 0,
      status: "queued" as const,
      updatedAt: timestamp,
      workflowRunId: workflowRun.id
    };
    const currentRuns = {
      tsk_first: [
        {
          nodeRuns: [nodeRun],
          workflowRun
        }
      ]
    };

    const afterWorkflowRun = applyRealtimeWorkflowRunEvent(currentRuns, {
      type: "workflowRun.updated",
      workflowRun: {
        ...workflowRun,
        status: "succeeded",
        updatedAt: "2026-06-14T00:01:00.000Z"
      }
    });

    expect(afterWorkflowRun.tsk_first[0]?.workflowRun.status).toBe("succeeded");

    const afterNodeRun = applyRealtimeWorkflowRunEvent(afterWorkflowRun, {
      nodeRun: {
        ...nodeRun,
        status: "succeeded",
        updatedAt: "2026-06-14T00:02:00.000Z"
      },
      type: "nodeRun.updated",
      workflowRun: afterWorkflowRun.tsk_first[0]!.workflowRun
    });

    expect(afterNodeRun.tsk_first[0]?.nodeRuns).toEqual([
      {
        ...nodeRun,
        status: "succeeded",
        updatedAt: "2026-06-14T00:02:00.000Z"
      }
    ]);
  });

  it("lists requirements before opening the global board", () => {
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
            body: "First body",
            createdAt: timestamp,
            deletedAt: null,
            errorMessage: null,
            id: "req_first",
            projectId: "proj_test",
            status: "init",
            title: "First Requirement",
            updatedAt: timestamp,
            workflowFileId: "wf_1"
          },
          {
            body: "Second body",
            createdAt: timestamp,
            deletedAt: null,
            errorMessage: null,
            id: "req_second",
            projectId: "proj_test",
            status: "init",
            title: "Second Requirement",
            updatedAt: timestamp,
            workflowFileId: "wf_1"
          }
        ]}
      />
    );

    expect(markup).not.toContain('class="task-board-toolbar"');
    expect(markup).toContain('class="workflow-choices"');
    expect(markup).toContain("Requirement");
    expect(markup).toContain("First Requirement");
    expect(markup).toContain("Second Requirement");
  });

  it("restores the Task Board Requirement filter from local storage after reload", () => {
    const timestamp = "2026-06-14T00:00:00.000Z";
    const originalWindow = globalThis.window;
    const storage = {
      getItem: (key: string) =>
        key === "forge:task-board-requirement-id" ? "req_second" : null,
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
              id: "proj_test",
              name: "Project",
              updatedAt: timestamp
            }
          ]}
          initialRequirements={[
            {
              body: "First body",
              createdAt: timestamp,
              deletedAt: null,
              errorMessage: null,
              id: "req_first",
              projectId: "proj_test",
              status: "init",
              title: "First Requirement",
              updatedAt: timestamp,
              workflowFileId: "wf_1"
            },
            {
              body: "Second body",
              createdAt: timestamp,
              deletedAt: null,
              errorMessage: null,
              id: "req_second",
              projectId: "proj_test",
              status: "init",
              title: "Second Requirement",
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
              projectId: "proj_test",
              requirementId: "req_first",
              sourceItemId: "item_first",
              status: "init",
              title: "First task",
              updatedAt: timestamp
            },
            {
              body: "Second task body",
              createdAt: timestamp,
              deletedAt: null,
              dependsOn: [],
              executorLabel: "Model API",
              executorType: "model-api",
              id: "tsk_second",
              projectId: "proj_test",
              requirementId: "req_second",
              sourceItemId: "item_second",
              status: "init",
              title: "Second task",
              updatedAt: timestamp
            }
          ]}
        />
      );

      expect(markup).toContain("Second task");
      expect(markup).not.toContain("First task");
    } finally {
      Object.defineProperty(globalThis, "window", {
        configurable: true,
        value: originalWindow
      });
    }
  });

  it("scopes the default batch action to the selected requirement", () => {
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
            body: "First task",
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
            title: "First task",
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
      />
    );

    expect(markup).toContain(">Run tasks for this requirement</button>");
    expect(markup).not.toContain(">Run all</button>");
  });

  it("does not show Workflow template controls for a running Task", () => {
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
              nodeRuns: [],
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
      />
    );

    expect(markup).not.toContain("Task Workflow Template");
    expect(markup).not.toContain(">Rerun Workflow</button>");
    expect(markup).not.toContain(">Start Run</button>");
  });
});
