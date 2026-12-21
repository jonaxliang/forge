import { readSseEvent } from "./sse-fixtures.js";
import { describe, expect, it } from "vitest";
import { createInMemoryWorkflowFileRepository } from "@forge/db";
import { createApp } from "../../../src/app.js";
import {
  configureModel,
  createPlanningApp,
  createDecompositionResultForRequirement,
  waitForTaskWorkflowRun,
  generateTasksFromDecompositionResult,
  createTask
} from "./planning-fixtures.js";

describe("Task Workflow API", () => {
  it("rejects starting Task Workflow Runs with non-task Workflow Files", async () => {
    const app = createPlanningApp();
    await configureModel(app);
    const createdTask = await createTask(app);
    const workflowResponse = await app.request("/api/workflow-files/import", {
      body: JSON.stringify({
        source: `
name: Travel guide
version: "1.1"
nodes:
  - id: itinerary
    type: itinerary-design
    exit:
      maxRetries: 1
`
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });
    const workflowBody = (await workflowResponse.json()) as {
      workflowFile: { id: string };
    };

    const response = await app.request(
      `/api/tasks/${createdTask.task.id}/workflow-runs`,
      {
        body: JSON.stringify({
          workflowFileId: workflowBody.workflowFile.id
        }),
        headers: {
          "content-type": "application/json"
        },
        method: "POST"
      }
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: "Task Workflow File must declare scope: task"
    });
  });

  it("passes succeeded dependency Task outputs into downstream Task Workflow executors", async () => {
    const executorInputs: Array<{
      dependencyOutputs: Array<{
        outputs: Array<{ output: string }>;
        taskTitle: string;
      }>;
      taskTitle: string;
    }> = [];
    const app = createPlanningApp({
      requirementPlanner: async () => ({
        kind: "tasks",
        items: [
          {
            body: "Write the draft.",
            id: "draft",
            sortOrder: 0,
            title: "Draft"
          },
          {
            body: "Review the draft.",
            dependsOn: ["draft"],
            id: "review",
            sortOrder: 1,
            title: "Review"
          }
        ],
        summary: "Draft then review."
      }),
      taskWorkflowNodeExecutor: async (input) => {
        executorInputs.push({
          dependencyOutputs: input.taskDependencyOutputs.map((dependency) => ({
            outputs: dependency.outputs.map((output) => ({
              output: output.output
            })),
            taskTitle: dependency.taskTitle
          })),
          taskTitle: input.task.title
        });

        return `Output from ${input.task.title}`;
      }
    });
    await configureModel(app);
    const workflowResponse = await app.request("/api/workflow-files/import", {
      body: JSON.stringify({
        source: `
name: One node task workflow
scope: task
version: "1.1"
artifacts:
  - id: result
    type: markdown
    path: result.md
nodes:
  - id: produce
    type: produce
    outputs:
      - artifact: result
    exit:
      maxRetries: 1
`
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });
    const workflowBody = (await workflowResponse.json()) as {
      workflowFile: { id: string };
    };
    const requirementResponse = await app.request("/api/requirements", {
      body: JSON.stringify({
        body: "Produce draft then review.",
        title: "Draft review flow",
        workflowFileId: workflowBody.workflowFile.id
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });
    const requirementBody = (await requirementResponse.json()) as {
      requirement: { id: string };
    };
    const decompositionBody = await createDecompositionResultForRequirement(
      app,
      requirementBody.requirement.id
    );
    const generatedBody = await generateTasksFromDecompositionResult(
      app,
      decompositionBody.decompositionResult.id
    );
    const [draftTask, reviewTask] = generatedBody.tasks;

    const draftRunResponse = await app.request(
      `/api/tasks/${draftTask.id}/workflow-runs`,
      {
        body: JSON.stringify({
          workflowFileId: workflowBody.workflowFile.id
        }),
        headers: {
          "content-type": "application/json"
        },
        method: "POST"
      }
    );
    const draftRun = (await draftRunResponse.json()) as {
      workflowRun: { id: string };
    };
    await waitForTaskWorkflowRun(
      app,
      draftTask.id,
      (run) => run.workflowRun.status === "succeeded"
    );

    const reviewRunResponse = await app.request(
      `/api/tasks/${reviewTask.id}/workflow-runs`,
      {
        body: JSON.stringify({
          workflowFileId: workflowBody.workflowFile.id
        }),
        headers: {
          "content-type": "application/json"
        },
        method: "POST"
      }
    );
    const reviewRun = (await reviewRunResponse.json()) as {
      workflowRun: { id: string };
    };
    await waitForTaskWorkflowRun(
      app,
      reviewTask.id,
      (run) => run.workflowRun.status === "succeeded"
    );

    expect(draftRun.workflowRun.id).not.toBe(reviewRun.workflowRun.id);
    expect(executorInputs).toEqual([
      {
        dependencyOutputs: [],
        taskTitle: "Draft"
      },
      {
        dependencyOutputs: [
          {
            outputs: [{ output: "Output from Draft" }],
            taskTitle: "Draft"
          }
        ],
        taskTitle: "Review"
      }
    ]);
  });

  it("opens a Server-Sent Events stream for realtime workspace updates", async () => {
    const app = createPlanningApp();

    const response = await app.request("/api/events");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    expect(response.body).not.toBeNull();

    await response.body?.cancel();
  });

  it("publishes Task Workflow status changes to realtime subscribers", async () => {
    const app = createPlanningApp({
      taskWorkflowNodeExecutor: async ({ node }) => `done:${node.id}`
    });
    await configureModel(app);
    const createdTask = await createTask(app);
    const taskWorkflowResponse = await app.request("/api/workflow-files/import", {
      body: JSON.stringify({
        source: `
name: Task implementation
scope: task
version: "1.1"
nodes:
  - id: plan
    type: planning
    exit:
      maxRetries: 1
`
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });
    const taskWorkflowBody = (await taskWorkflowResponse.json()) as {
      workflowFile: { id: string };
    };
    const eventsResponse = await app.request("/api/events");
    const reader = eventsResponse.body!.getReader();

    try {
      const startResponse = await app.request(
        `/api/tasks/${createdTask.task.id}/workflow-runs`,
        {
          body: JSON.stringify({
            workflowFileId: taskWorkflowBody.workflowFile.id
          }),
          headers: {
            "content-type": "application/json"
          },
          method: "POST"
        }
      );

      expect(startResponse.status).toBe(201);
      await expect(readSseEvent(reader, "workflowRun.created")).resolves.toMatchObject({
        workflowRun: {
          status: "running",
          taskId: createdTask.task.id
        }
      });
      await expect(readSseEvent(reader, "nodeRun.created")).resolves.toMatchObject({
        nodeRun: {
          nodeId: "plan",
          status: "queued"
        }
      });
      await expect(readSseEvent(reader, "task.updated")).resolves.toMatchObject({
        task: {
          id: createdTask.task.id,
          status: "running"
        }
      });
    } finally {
      await reader.cancel();
    }
  });

  it("starts a task workflow run and advances queued DAG nodes through the configured executor", async () => {
    const executedNodes: string[] = [];
    const app = createPlanningApp({
      taskWorkflowNodeExecutor: async ({ node }) => {
        executedNodes.push(node.id);
        return `completed:${node.id}`;
      }
    });
    await configureModel(app);
    const createdTask = await createTask(app);
    const taskWorkflowResponse = await app.request("/api/workflow-files/import", {
      body: JSON.stringify({
        source: `
name: Task implementation
scope: task
version: "1.1"
nodes:
  - id: plan
    type: planning
    exit:
      maxRetries: 1
  - id: code
    type: coding
    dependsOn: plan
    exit:
      maxRetries: 1
`
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });
    const taskWorkflowBody = (await taskWorkflowResponse.json()) as {
      workflowFile: { id: string };
    };

    const response = await app.request(
      `/api/tasks/${createdTask.task.id}/workflow-runs`,
      {
        body: JSON.stringify({
          workflowFileId: taskWorkflowBody.workflowFile.id
        }),
        headers: {
          "content-type": "application/json"
        },
        method: "POST"
      }
    );

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({
      nodeRuns: [
        {
          nodeId: "plan",
          status: "running"
        },
        {
          dependsOn: ["plan"],
          nodeId: "code",
          status: "queued"
        }
      ],
      workflowRun: {
        status: "running",
        taskId: createdTask.task.id,
        workflowFileId: taskWorkflowBody.workflowFile.id
      },
      task: {
        id: createdTask.task.id,
        status: "running"
      }
    });

    await waitForTaskWorkflowRun(
      app,
      createdTask.task.id,
      (run) => run.workflowRun.status === "succeeded"
    );
    expect(executedNodes).toEqual(["plan", "code"]);

    const runsResponse = await app.request(
      `/api/tasks/${createdTask.task.id}/workflow-runs`
    );

    expect(runsResponse.status).toBe(200);
    await expect(runsResponse.json()).resolves.toMatchObject({
      workflowRuns: [
        {
          workflowRun: {
            status: "succeeded"
          },
          nodeRuns: [
            {
              nodeId: "plan",
              status: "succeeded"
            },
            {
              nodeId: "code",
              status: "succeeded"
            }
          ]
        }
      ]
    });
  });
});

describe("Task Workflow API validation", () => {
  it("starts legacy stored task workflow files with Model API executors", async () => {
    const workflowFileRepository = createInMemoryWorkflowFileRepository();
    const workflowFile =
      await workflowFileRepository.createWorkflowFileMetadata({
        definition: JSON.stringify({
          name: "Legacy research workflow",
          nodes: [
            {
              dependsOn: [],
              executor: "skill:research",
              exit: { maxRetries: 1 },
              id: "collect",
              outputs: ["research-notes.md"],
              type: "research-collection"
            },
            {
              dependsOn: ["collect"],
              executor: "agent:analyst",
              exit: { maxRetries: 1 },
              id: "analyze",
              outputs: ["analysis.md"],
              type: "research-analysis"
            }
          ],
          scope: "task"
        }),
        name: "Legacy research workflow",
        nodeCount: 2
      });
    const app = createPlanningApp({
      workflowFileRepository,
      taskWorkflowNodeExecutor: async ({ node }) => `completed ${node.id}`
    });
    await configureModel(app);
    const createdTask = await createTask(app);

    const response = await app.request(
      `/api/tasks/${createdTask.task.id}/workflow-runs`,
      {
        body: JSON.stringify({
          nodeExecutorAssignments: ["collect", "analyze"].map((nodeId) => ({
            executorType: "model-api",
            nodeId
          })),
          workflowFileId: workflowFile.id
        }),
        headers: {
          "content-type": "application/json"
        },
        method: "POST"
      }
    );

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({
      nodeRuns: [
        { nodeId: "collect", status: "running" },
        { nodeId: "analyze", status: "queued" }
      ],
      workflowRun: {
        status: "running"
      }
    });
  });

  it("rejects task workflow starts while dependency tasks are unfinished", async () => {
    const app = createPlanningApp({
      requirementPlanner: async ({ requirement }) => ({
        kind: "tasks",
        items: [
          {
            body: "Create the model first.",
            id: "item_model",
            sortOrder: 0,
            title: `Model: ${requirement.title}`
          },
          {
            body: "Build the UI after the model exists.",
            dependsOn: ["item_model"],
            id: "item_ui",
            sortOrder: 1,
            title: `UI: ${requirement.title}`
          }
        ],
        summary: "Split into ordered tasks."
      })
    });
    await configureModel(app);
    const requirementWorkflowResponse = await app.request("/api/workflow-files/import", {
      body: JSON.stringify({
        source: `
name: Requirement split
scope: task
version: "1.1"
nodes:
  - id: split
    type: task-drafting
    exit:
      maxRetries: 1
`
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });
    const requirementWorkflowBody = (await requirementWorkflowResponse.json()) as {
      workflowFile: { id: string };
    };
    const requirementResponse = await app.request("/api/requirements", {
      body: JSON.stringify({
        body: "Turn this into ordered tasks.",
        title: "Ordered work",
        workflowFileId: requirementWorkflowBody.workflowFile.id
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });
    const requirementBody = (await requirementResponse.json()) as {
      requirement: { id: string };
    };
    const decompositionBody = await createDecompositionResultForRequirement(
      app,
      requirementBody.requirement.id
    );
    const generatedBody = await generateTasksFromDecompositionResult(
      app,
      decompositionBody.decompositionResult.id
    );
    const taskWorkflowResponse = await app.request("/api/workflow-files/import", {
      body: JSON.stringify({
        source: `
name: Task implementation
scope: task
version: "1.1"
nodes:
  - id: plan
    type: planning
    exit:
      maxRetries: 1
`
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });
    const taskWorkflowBody = (await taskWorkflowResponse.json()) as {
      workflowFile: { id: string };
    };

    const response = await app.request(
      `/api/tasks/${generatedBody.tasks[1]!.id}/workflow-runs`,
      {
        body: JSON.stringify({
          workflowFileId: taskWorkflowBody.workflowFile.id
        }),
        headers: {
          "content-type": "application/json"
        },
        method: "POST"
      }
    );

    expect(generatedBody.tasks[1]).toMatchObject({
      dependsOn: [generatedBody.tasks[0]!.id]
    });
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error: expect.stringMatching(/dependency/i)
    });
  });

  it("allows workflow run payloads to override the Local CLI preset per Workflow Node", async () => {
    const executedByNode: Array<{ nodeId: string; preset?: string | null; type: string }> = [];
    const app = createPlanningApp({
      taskWorkflowNodeExecutor: async ({ executor, node }) => {
        executedByNode.push({
          nodeId: node.id,
          preset: executor?.localCliPreset,
          type: executor?.executorType ?? ""
        });
        return `done:${node.id}`;
      }
    });
    await configureModel(app);
    const createdTask = await createTask(app);

    const taskWorkflowResponse = await app.request("/api/workflow-files/import", {
      body: JSON.stringify({
        source: `
name: Task implementation
scope: task
version: "1.1"
nodes:
  - id: implement
    type: coding
    exit:
      maxRetries: 1
  - id: review
    type: review
    dependsOn: implement
    exit:
      maxRetries: 1
`
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });
    const taskWorkflowBody = (await taskWorkflowResponse.json()) as {
      workflowFile: { id: string };
    };

    const runResponse = await app.request(
      `/api/tasks/${createdTask.task.id}/workflow-runs`,
      {
        body: JSON.stringify({
          nodeExecutorAssignments: [
            {
              executorType: "local-cli",
              localCliPreset: "claude",
              nodeId: "implement"
            },
            {
              executorType: "local-cli",
              localCliPreset: "codex",
              nodeId: "review"
            }
          ],
          workflowFileId: taskWorkflowBody.workflowFile.id
        }),
        headers: {
          "content-type": "application/json"
        },
        method: "POST"
      }
    );

    expect(runResponse.status).toBe(201);
    await waitForTaskWorkflowRun(
      app,
      createdTask.task.id,
      (run) => run.workflowRun.status === "succeeded"
    );

    expect(executedByNode).toEqual([
      { nodeId: "implement", preset: "claude", type: "local-cli" },
      { nodeId: "review", preset: "codex", type: "local-cli" }
    ]);
  });

  it("rejects importing legacy requirement-scoped workflow files", async () => {
    const app = createPlanningApp();

    const requirementWorkflowResponse = await app.request("/api/workflow-files/import", {
      body: JSON.stringify({
        source: `
name: Requirement workflow
scope: requirement
version: "1.1"
nodes:
  - id: split
    type: task-drafting
    exit:
      maxRetries: 1
`
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });

    expect(requirementWorkflowResponse.status).toBe(400);
    await expect(requirementWorkflowResponse.json()).resolves.toMatchObject({
      error: "Requirement-scoped Workflow Files are no longer supported"
    });
  });

  it("rejects workflow runs for missing tasks", async () => {
    const app = createApp();
    const taskWorkflowResponse = await app.request("/api/workflow-files/import", {
      body: JSON.stringify({
        source: `
name: Task implementation
scope: task
version: "1.1"
nodes:
  - id: plan
    type: planning
    exit:
      maxRetries: 1
`
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });
    const taskWorkflowBody = (await taskWorkflowResponse.json()) as {
      workflowFile: { id: string };
    };

    const startResponse = await app.request("/api/tasks/tsk_missing/workflow-runs", {
      body: JSON.stringify({
        workflowFileId: taskWorkflowBody.workflowFile.id
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });

    expect(startResponse.status).toBe(404);
    await expect(startResponse.json()).resolves.toMatchObject({
      error: "Task not found"
    });

    const listResponse = await app.request("/api/tasks/tsk_missing/workflow-runs");

    expect(listResponse.status).toBe(404);
    await expect(listResponse.json()).resolves.toMatchObject({
      error: "Task not found"
    });
  });
});
