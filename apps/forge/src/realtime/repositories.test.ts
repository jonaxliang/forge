import { createInMemoryExecutionRepositories } from "@forge/db";
import { expect, it, vi } from "vitest";
import { createRealtimeTaskRepository, createRealtimeWorkflowRunRepository } from "./repositories.js";

it("publishes only committed tasks, including single and bulk deletions", async () => {
  const db = createInMemoryExecutionRepositories();
  const publish = vi.fn();
  const tasks = createRealtimeTaskRepository(db.tasks, publish);
  const requirement = await db.requirements.createRequirement({
    title: "Request", body: "Split this", workflowFileId: "wf", projectId: null
  });
  const batch = {
    requirementId: requirement.id, projectId: null,
    items: ["a", "b"].map((id, sortOrder) => ({
      id, sortOrder, body: id, title: id, executorType: "model-api" as const, executorLabel: "Model API"
    }))
  };
  const { tasks: [first, second] } = await tasks.generateTasks(batch);
  await expect(tasks.generateTasks(batch)).rejects.toThrow();
  expect(publish).toHaveBeenCalledTimes(2);
  await tasks.deleteTask(first!.id);
  expect(publish).toHaveBeenLastCalledWith({ type: "task.deleted", taskId: first!.id });
  await tasks.deleteTasksForRequirement(requirement.id);
  expect(publish).toHaveBeenLastCalledWith({
    type: "tasks.deleted", requirementId: requirement.id, taskIds: [second!.id]
  });
});

it("looks up only the parent run when publishing node progress", async () => {
  const db = createInMemoryExecutionRepositories();
  const list = vi.spyOn(db.workflowRuns, "listWorkflowRuns");
  const publish = vi.fn();
  const runs = createRealtimeWorkflowRunRepository(db.workflowRuns, publish);
  const workflowRun = await runs.createWorkflowRun({ taskId: "task", workflowFileId: "wf" });
  const node = await runs.createNodeRun({
    workflowRunId: workflowRun.id, nodeId: "work", sortOrder: 0, status: "running", dependsOn: []
  });
  const nodeRun = await runs.updateNodeRunStatus({ id: node.id, status: "running", output: "partial" });
  expect(publish).toHaveBeenLastCalledWith({ type: "nodeRun.updated", nodeRun, workflowRun });
  expect(list).not.toHaveBeenCalled();
});

it("publishes the parent and ordered nodes only after the whole run commits", async () => {
  const db = createInMemoryExecutionRepositories();
  const publish = vi.fn();
  const runs = createRealtimeWorkflowRunRepository(db.workflowRuns, publish);
  const input = {
    taskId: "task", workflowFileId: "wf",
    nodes: ["first", "second"].map((nodeId, sortOrder) => ({
      nodeId, sortOrder, dependsOn: sortOrder ? ["first"] : [], status: "queued" as const
    }))
  };
  vi.spyOn(db.workflowRuns, "createWorkflowRunWithNodes").mockRejectedValueOnce(new Error("rollback"));
  await expect(runs.createWorkflowRunWithNodes(input)).rejects.toThrow("rollback");
  expect(publish).not.toHaveBeenCalled();
  const { workflowRun, nodeRuns } = await runs.createWorkflowRunWithNodes(input);
  expect(publish.mock.calls).toEqual([
    [{ type: "workflowRun.created", workflowRun }],
    ...nodeRuns.map(nodeRun => [{ type: "nodeRun.created", workflowRun, nodeRun }])
  ]);
});
