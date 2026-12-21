import { describe, expect, it } from "vitest";
import {
  createInMemoryExecutionRepositories,
  createInMemoryWorkflowRunRepository,
  createInMemoryWorkflowFileRepository
} from "@forge/db";
import { configureModel, createPlanningApp, waitForTaskWorkflowRun, createTask } from "./planning-fixtures.js";

describe("Workflow execution and retry", () => {
  it("protects completed tasks against late cancellation and scopes summaries", async () => {
    const { tasks, requirements, workflowRuns } = createInMemoryExecutionRepositories();
    const app = createPlanningApp({
      requirementRepository: requirements, taskRepository: tasks, workflowRunRepository: workflowRuns
    });
    await configureModel(app);
    const { task } = await createTask(app);
    const run = await workflowRuns.createWorkflowRun({ taskId: task.id, workflowFileId: "wf" });
    await workflowRuns.updateWorkflowRunStatus({ id: run.id, status: "succeeded" });
    await tasks.updateTaskStatus({ id: task.id, status: "completed" });
    const response = await app.request(`/api/tasks/${task.id}/workflow-runs/${run.id}/cancel`, {
      method: "POST"
    });
    expect(response.status).toBe(409);
    expect((await tasks.getTask(task.id))?.status).toBe("completed");
    expect((await workflowRuns.getWorkflowRun(run.id))?.status).toBe("succeeded");
    await expect((await app.request("/api/workflow-runs/latest")).json()).resolves.toMatchObject({
      workflowRunsByTaskId: { [task.id]: [{ workflowRun: { id: run.id }, nodeRuns: [] }] }
    });
    await expect((await app.request("/api/workflow-runs/latest?projectId=other")).json())
      .resolves.toEqual({ workflowRunsByTaskId: {} });
  });

  it("recovers running Task status from existing Workflow Runs after restart", async () => {
    const workflowRunRepository = createInMemoryWorkflowRunRepository();
    const app = createPlanningApp({ workflowRunRepository });
    await configureModel(app);
    const createdTask = await createTask(app);

    await workflowRunRepository.createWorkflowRun({
      taskId: createdTask.task.id,
      workflowFileId: "wff_existing"
    });
    await app.recoverWorkflows();

    await expect((await app.request("/api/tasks")).json()).resolves.toMatchObject({
      tasks: [
        expect.objectContaining({
          id: createdTask.task.id,
          status: "running"
        })
      ]
    });
  });

  it("resumes existing running Model API Workflow Nodes at startup independently of task reads", async () => {
    const workflowRunRepository = createInMemoryWorkflowRunRepository();
    const workflowFileRepository = createInMemoryWorkflowFileRepository();
    const executedNodeIds: string[] = [];
    const app = createPlanningApp({
      taskWorkflowNodeExecutor: async ({ node }) => {
        executedNodeIds.push(node.id);
        return `completed ${node.id}`;
      },
      workflowFileRepository,
      workflowRunRepository
    } as never);
    await configureModel(app);
    const createdTask = await createTask(app);
    const workflowFile = await workflowFileRepository.createWorkflowFileMetadata({
      definition: JSON.stringify({
        name: "Existing travel guide",
        version: "1.1",
        nodes: [
          {
            dependsOn: [],
            exit: { maxRetries: 1 },
            id: "clarify-trip",
            type: "research"
          },
          {
            dependsOn: ["clarify-trip"],
            exit: { maxRetries: 1 },
            id: "design-itinerary",
            type: "writing"
          }
        ]
      }),
      name: "Existing travel guide",
      nodeCount: 2,
      templateType: "custom"
    });
    const workflowRun = await workflowRunRepository.createWorkflowRun({
      taskId: createdTask.task.id,
      workflowFileId: workflowFile.id
    });
    await workflowRunRepository.createNodeRun({
      dependsOn: [],
      nodeId: "clarify-trip",
      sortOrder: 0,
      status: "running",
      workflowRunId: workflowRun.id
    });
    await workflowRunRepository.createNodeRun({
      dependsOn: ["clarify-trip"],
      nodeId: "design-itinerary",
      sortOrder: 1,
      status: "queued",
      workflowRunId: workflowRun.id
    });

    await app.request("/api/tasks");
    expect(executedNodeIds).toEqual([]);
    await Promise.all([app.recoverWorkflows(), app.recoverWorkflows()]);

    await expect(
      waitForTaskWorkflowRun(
        app,
        createdTask.task.id,
        (run) => run.workflowRun.status === "succeeded"
      )
    ).resolves.toMatchObject({
      nodeRuns: [
        { nodeId: "clarify-trip", status: "succeeded" },
        { nodeId: "design-itinerary", status: "succeeded" }
      ],
      workflowRun: {
        status: "succeeded"
      }
    });
    expect(executedNodeIds).toEqual(["clarify-trip", "design-itinerary"]);
  });

  it("rejects task workflow starts when Local CLI is selected but none is installed", async () => {
    const app = createPlanningApp({
      localCliDetector: async () => []
    });
    await configureModel(app);
    const createdTask = await createTask(app);
    await app.request("/api/execution-settings", {
      body: JSON.stringify({
        defaultExecutorType: "local-cli",
        defaultLocalCliPreset: ""
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "PATCH"
    });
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
      `/api/tasks/${createdTask.task.id}/workflow-runs`,
      {
        body: JSON.stringify({
          nodeExecutorAssignments: [
            {
              executorType: "local-cli",
              nodeId: "plan"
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

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      error: expect.stringMatching(/No Local CLI preset/i)
    });
  });

  it("executes Model API Task Workflow nodes and advances dependencies", async () => {
    const executedNodeIds: string[] = [];
    const app = createPlanningApp({
      taskWorkflowNodeExecutor: async ({ node }) => {
        executedNodeIds.push(node.id);
        return `completed ${node.id}`;
      }
    } as never);
    await configureModel(app);
    const createdTask = await createTask(app);

    const taskWorkflowResponse = await app.request("/api/workflow-files/import", {
      body: JSON.stringify({
        source: `
name: Model-only task workflow
scope: task
version: "1.1"
nodes:
  - id: collect
    type: research
    exit:
      maxRetries: 1
  - id: analyze
    type: analysis
    dependsOn: collect
    exit:
      maxRetries: 0
  - id: brief
    type: writing
    dependsOn: analyze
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
          nodeExecutorAssignments: ["collect", "analyze", "brief"].map((nodeId) => ({
            executorType: "model-api",
            nodeId
          })),
          workflowFileId: taskWorkflowBody.workflowFile.id
        }),
        headers: {
          "content-type": "application/json"
        },
        method: "POST"
      }
    );

    const startBody = await response.json();

    expect(response.status, JSON.stringify(startBody)).toBe(201);
    expect(startBody).toMatchObject({
      nodeRuns: [
        { nodeId: "collect", status: "running" },
        { nodeId: "analyze", status: "queued" },
        { nodeId: "brief", status: "queued" }
      ],
      workflowRun: {
        status: "running"
      }
    });

    await expect(
      waitForTaskWorkflowRun(
        app,
        createdTask.task.id,
        (run) => run.workflowRun.status === "succeeded"
      )
    ).resolves.toMatchObject({
      nodeRuns: [
        { nodeId: "collect", status: "succeeded" },
        { nodeId: "analyze", status: "succeeded" },
        { nodeId: "brief", status: "succeeded" }
      ],
      workflowRun: {
        status: "succeeded"
      }
    });
    expect(executedNodeIds).toEqual(["collect", "analyze", "brief"]);
  });

  it("retries a failed Model API Workflow Node without rerunning succeeded dependencies", async () => {
    const attemptsByNodeId = new Map<string, number>();
    const executedNodeIds: string[] = [];
    const app = createPlanningApp({
      taskWorkflowNodeExecutor: async ({ node }) => {
        executedNodeIds.push(node.id);
        attemptsByNodeId.set(node.id, (attemptsByNodeId.get(node.id) ?? 0) + 1);

        if (node.id === "analyze" && attemptsByNodeId.get(node.id) === 1) {
          throw new Error("analysis failed");
        }

        return `completed ${node.id}`;
      }
    } as never);
    await configureModel(app);
    const createdTask = await createTask(app);
    const taskWorkflowResponse = await app.request("/api/workflow-files/import", {
      body: JSON.stringify({
        source: `
name: Retryable model workflow
scope: task
version: "1.1"
nodes:
  - id: collect
    type: research
    exit:
      maxRetries: 1
  - id: analyze
    type: analysis
    dependsOn: collect
    exit:
      maxRetries: 0
  - id: brief
    type: writing
    dependsOn: analyze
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

    const startResponse = await app.request(
      `/api/tasks/${createdTask.task.id}/workflow-runs`,
      {
        body: JSON.stringify({
          nodeExecutorAssignments: ["collect", "analyze", "brief"].map((nodeId) => ({
            executorType: "model-api",
            nodeId
          })),
          workflowFileId: taskWorkflowBody.workflowFile.id
        }),
        headers: {
          "content-type": "application/json"
        },
        method: "POST"
      }
    );
    expect(startResponse.status).toBe(201);

    const failedRun = await waitForTaskWorkflowRun(
      app,
      createdTask.task.id,
      (run) => run.workflowRun.status === "failed"
    );
    const failedNodeRun = failedRun.nodeRuns.find(
      (nodeRun) => nodeRun.nodeId === "analyze"
    );
    expect(failedNodeRun).toMatchObject({
      status: "failed"
    });

    const retryResponse = await app.request(
      `/api/tasks/${createdTask.task.id}/workflow-runs/${failedRun.workflowRun.id}/node-runs/${failedNodeRun!.id}/retry`,
      {
        method: "POST"
      }
    );

    expect(retryResponse.status).toBe(200);
    await expect(retryResponse.json()).resolves.toMatchObject({
      nodeRuns: [
        { nodeId: "collect", status: "succeeded" },
        { nodeId: "analyze", status: "running" },
        { nodeId: "brief", status: "queued" }
      ],
      task: {
        id: createdTask.task.id,
        status: "running"
      },
      workflowRun: {
        id: failedRun.workflowRun.id,
        status: "running"
      }
    });

    await expect(
      waitForTaskWorkflowRun(
        app,
        createdTask.task.id,
        (run) => run.workflowRun.status === "succeeded"
      )
    ).resolves.toMatchObject({
      nodeRuns: [
        { nodeId: "collect", status: "succeeded" },
        { nodeId: "analyze", status: "succeeded" },
        { nodeId: "brief", status: "succeeded" }
      ],
      workflowRun: {
        status: "succeeded"
      }
    });
    expect(executedNodeIds).toEqual(["collect", "analyze", "analyze", "brief"]);
  });
});
