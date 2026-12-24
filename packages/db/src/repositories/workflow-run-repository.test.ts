import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { createInMemoryWorkflowRunRepository } from "../index.js";
import { createWorkflowRunRepository } from "./workflow-run-repository.js";

describe("WorkflowRunRepository", () => {
  const input = {
    taskId: "tsk_task",
    workflowFileId: "wff_task",
    executorAssignments: { plan: { executorType: "model-api" } },
    nodes: [
      { nodeId: "plan", dependsOn: [], sortOrder: 0, status: "queued" as const },
      { nodeId: "code", dependsOn: ["plan"], sortOrder: 1, status: "queued" as const }
    ]
  };

  it("reads reported usage from retained traces without counting costs or duplicating totals", async () => {
    const repository = createInMemoryWorkflowRunRepository();
    const { nodeRuns } = await repository.createWorkflowRunWithNodes(input);
    const finishedAt = "2026-12-20T00:00:00.000Z";
    const base = { id: "usage", kind: "status", status: "succeeded" } as const;
    await repository.updateNodeRunStatus({
      id: nodeRuns[0]!.id, finishedAt, status: "succeeded",
      trace: [{ ...base, title: "Tokens · ↑ 42 · ↓ 9 · $0.2500" }]
    });
    await repository.updateNodeRunStatus({
      id: nodeRuns[1]!.id, finishedAt, status: "succeeded",
      trace: [{ ...base, title: "Tokens · 12", usage: { total: 12, model: "test" } }]
    });
    expect(await repository.listNodeUsage(finishedAt)).toEqual(expect.arrayContaining([
      expect.objectContaining({ total: 51 }), expect.objectContaining({ total: 12, model: "test" })
    ]));
    expect(await repository.listNodeUsage("2026-12-21")).toEqual([]);
  });

  it("counts each execution attempt and review once, ignoring unreported usage", async () => {
    const repository = createInMemoryWorkflowRunRepository();
    const { nodeRuns } = await repository.createWorkflowRunWithNodes(input);
    const finishedAt = "2026-12-20T00:00:00.000Z";
    const base = { kind: "status", status: "succeeded", title: "Review · 123" } as const;
    const first = { ...base, id: "attempt:1:usage", usage: { total: 100, model: "fast" } };
    await repository.updateNodeRunStatus({
      id: nodeRuns[0]!.id, finishedAt, status: "succeeded",
      trace: [
        first, first,
        { ...base, id: "review:1", usage: { total: 23, model: "reviewer" } },
        { ...base, id: "attempt:2:usage", usage: { total: 150, model: "strong" } },
        { ...base, id: "review:2" }
      ]
    });
    expect(await repository.listNodeUsage(finishedAt)).toMatchObject([
      { total: 100, model: "fast" }, { total: 23, model: "reviewer" }, { total: 150, model: "strong" }
    ]);
  });

  it("measures retries, reviews and reruns without treating unknown costs as zero", async () => {
    const repo = createInMemoryWorkflowRunRepository();
    const usage = (id: string) => ({ id, title: "Tokens", kind: "status" as const,
      status: "succeeded" as const, usage: { total: 30, costUsd: 0.125 } });
    const first = await repo.createWorkflowRunWithNodes(input);
    await repo.updateNodeRunStatus({ id: first.nodeRuns[0]!.id, status: "failed", attemptCount: 2,
      trace: [usage("attempt:1:usage"), usage("attempt:1:usage"), usage("review:1"), usage("attempt:2:usage")] });
    const read = async () => (await repo.listDeliveryMetrics([input.taskId])).get(input.taskId);
    expect(await read()).toMatchObject({ runs: 1, retries: 1, tokens: 90, costUsd: 0.375 });
    const next = await repo.createWorkflowRunWithNodes(input);
    await repo.updateNodeRunStatus({ id: next.nodeRuns[0]!.id, status: "succeeded", attemptCount: 1,
      trace: [{ ...usage("attempt:1:usage"), usage: { total: 10 } }] });
    expect(await read()).toMatchObject({ runs: 2, retries: 1, tokens: 100, costUsd: null });
    await repo.updateNodeRunStatus({ id: next.nodeRuns[1]!.id, status: "failed", attemptCount: 1 });
    expect(await read()).toMatchObject({ tokens: null, costUsd: null });
  });

  it("creates the Workflow Run and all Node Runs together", async () => {
    const repository = createInMemoryWorkflowRunRepository();
    const result = await repository.createWorkflowRunWithNodes(input);
    expect(result.workflowRun.executorAssignments).toEqual(input.executorAssignments);
    expect(result.nodeRuns).toMatchObject(input.nodes.map(node => ({
      ...node, workflowRunId: result.workflowRun.id
    })));
    await expect(repository.listWorkflowRunsWithNodes(input.taskId)).resolves.toEqual([result]);
  });

  it("rolls back the Workflow Run and earlier Node Runs if a later insert fails", async () => {
    const sqlite = new Database(":memory:");
    try {
      const repository = createWorkflowRunRepository(sqlite);
      sqlite.exec(`CREATE TRIGGER fail_second_node BEFORE INSERT ON node_runs
        WHEN NEW.node_id = 'code' BEGIN SELECT RAISE(ABORT, 'insert failed'); END;`);
      await expect(repository.createWorkflowRunWithNodes(input)).rejects.toThrow();
      await expect(repository.listWorkflowRuns()).resolves.toEqual([]);
      expect(sqlite.prepare("SELECT id FROM node_runs").all()).toEqual([]);
    } finally {
      sqlite.close();
    }
  });

  it("persists workflow runs and node runs in DAG order", async () => {
    const repository = createInMemoryWorkflowRunRepository();

    const workflowRun = await repository.createWorkflowRun({
      taskId: "tsk_task",
      workflowFileId: "wff_task"
    });
    const firstNode = await repository.createNodeRun({
      dependsOn: [],
      nodeId: "plan",
      sortOrder: 0,
      status: "queued",
      workflowRunId: workflowRun.id
    });
    const secondNode = await repository.createNodeRun({
      dependsOn: ["plan"],
      nodeId: "code",
      sortOrder: 1,
      status: "queued",
      workflowRunId: workflowRun.id
    });

    await repository.updateNodeRunStatus({
      id: firstNode.id,
      output: "planned",
      status: "succeeded"
    });
    await repository.updateNodeRunStatus({
      errorMessage: "Code failed",
      id: secondNode.id,
      status: "failed"
    });
    const completedRun = await repository.updateWorkflowRunStatus({
      id: workflowRun.id,
      status: "succeeded"
    });

    expect(completedRun).toMatchObject({
      id: workflowRun.id,
      status: "succeeded"
    });
    await expect(repository.listWorkflowRuns()).resolves.toMatchObject([
      {
        id: workflowRun.id,
        taskId: "tsk_task",
        workflowFileId: "wff_task"
      }
    ]);
    await expect(repository.listNodeRuns(workflowRun.id)).resolves.toMatchObject([
      {
        nodeId: "plan",
        output: "planned",
        status: "succeeded"
      },
      {
        errorMessage: "Code failed",
        nodeId: "code",
        status: "failed"
      }
    ]);
  });
});
