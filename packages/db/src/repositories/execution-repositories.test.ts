import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { createInMemoryExecutionRepositories, TaskGenerationConflictError } from "../index.js";
import { createRequirementRepository } from "./requirement-repository.js";
import { createTaskRepository } from "./task-repository.js";
import { createWorkflowRunRepository } from "./workflow-run-repository.js";

const input = { title: "Test", body: "Test", projectId: "p", workflowFileId: "wf" };
const items = [{
  id: "source", body: "Test", title: "Task", sortOrder: 1,
  executorLabel: "Test", executorType: "model-api" as const
}];

describe("Execution repositories", () => {
  it("persists wait-only task IDs and upgrades existing dependencies as result inputs", async () => {
    const sqlite = new Database(":memory:");
    const { id } = await createRequirementRepository(sqlite).createRequirement(input);
    const batch = await createTaskRepository(sqlite).generateTasks({
      requirementId: id, projectId: "p", items: [...items, {
        ...items[0]!, id: "next", sortOrder: 2, dependsOn: ["source"], orderOnly: ["source"]
      }]
    });
    const read = async () => (await createTaskRepository(sqlite).listTasksById([batch.tasks[1]!.id]))[0];
    expect((await read())?.orderOnly).toEqual([batch.tasks[0]!.id]);
    sqlite.exec("ALTER TABLE tasks DROP COLUMN order_only");
    for (let i = 0; i < 2; i++) {
      expect(await read()).toMatchObject({ dependsOn: [batch.tasks[0]!.id], orderOnly: [] });
    }
    sqlite.close();
  });

  it("upgrades existing data and commits one decision for the exact successful run", async () => {
    const sqlite = new Database(":memory:");
    const requirements = createRequirementRepository(sqlite);
    const { id } = await requirements.createRequirement(input);
    sqlite.exec("DROP TABLE delivery_decisions");
    const tasks = createTaskRepository(sqlite);
    const runs = createWorkflowRunRepository(sqlite);
    const batch = await tasks.generateTasks({ requirementId: id, projectId: "p", items });
    const taskId = batch.tasks[0]!.id;
    const run = await runs.createWorkflowRun({ taskId, workflowFileId: "wf" });
    const node = await runs.createNodeRun({
      workflowRunId: run.id, nodeId: "write", dependsOn: [], sortOrder: 0, status: "succeeded"
    });
    await runs.updateWorkflowRunStatus({ id: run.id, status: "succeeded" });
    const task = await tasks.updateTaskStatus({ id: taskId, status: "pending_acceptance" });
    const versions = [{ taskId, runId: run.id, updatedAt: task.updatedAt }];
    const accept = () => tasks.acceptDelivery({ requirementId: id, automatic: false, versions });
    expect((await accept())?.closed).toBe(true);
    expect(await accept()).toBeNull();
    createTaskRepository(sqlite);
    const rows = sqlite.prepare("SELECT versions FROM delivery_decisions").pluck().all() as string[];
    expect(rows).toHaveLength(1);
    expect(JSON.parse(rows[0]!)).toEqual([{ ...versions[0], nodes: [{ id: node.id, updatedAt: node.updatedAt }] }]);
    sqlite.close();
  });

  it("generates one active batch and permits generation after soft deletion", async () => {
    const { tasks, requirements } = createInMemoryExecutionRepositories();
    const requirement = await requirements.createRequirement(input);
    const batch = { requirementId: requirement.id, projectId: "p", items };
    const results = await Promise.allSettled([tasks.generateTasks(batch), tasks.generateTasks(batch)]);
    expect(results[0]).toMatchObject({ status: "fulfilled", value: { requirement: { status: "tasks_generated" } } });
    expect(results[1]).toMatchObject({ status: "rejected", reason: expect.any(TaskGenerationConflictError) });
    expect(await tasks.listTasksForRequirement(requirement.id)).toHaveLength(1);
    expect(await tasks.listTaskIds("p")).toHaveLength(1);
    expect(await tasks.listTasks("other")).toHaveLength(0);
    await tasks.deleteTasksForRequirement(requirement.id);
    expect(await tasks.listTaskIds()).toEqual([]);
    expect((await tasks.generateTasks(batch)).tasks).toHaveLength(1);
  });

  it("rolls back task inserts if the requirement write fails", async () => {
    const sqlite = new Database(":memory:");
    const requirements = createRequirementRepository(sqlite);
    const tasks = createTaskRepository(sqlite);
    const requirement = await requirements.createRequirement(input);
    sqlite.exec("CREATE TRIGGER fail_update BEFORE UPDATE ON requirements BEGIN SELECT RAISE(ABORT, 'fail'); END");
    await expect(tasks.generateTasks({ requirementId: requirement.id, projectId: "p", items })).rejects.toThrow();
    expect(await tasks.listTasks()).toEqual([]);
    expect(await requirements.listRequirements()).toEqual([requirement]);
    sqlite.close();
  });

  it("cancels only the active run and freezes cancelled node state", async () => {
    const { tasks, requirements, workflowRuns } = createInMemoryExecutionRepositories();
    const requirement = await requirements.createRequirement(input);
    const batch = await tasks.generateTasks({ requirementId: requirement.id, projectId: "p", items });
    const taskId = batch.tasks[0]!.id;
    const runInput = { taskId, workflowFileId: "wf" };
    const first = await workflowRuns.createWorkflowRun(runInput);
    const second = await workflowRuns.createWorkflowRun(runInput);
    const node = await workflowRuns.createNodeRun({
      workflowRunId: second.id, dependsOn: [], nodeId: "one", sortOrder: 1, status: "running"
    });
    const cancel = (workflowRunId: string) => workflowRuns.cancelWorkflowRun({ taskId, workflowRunId });
    expect(await cancel(first.id)).toBeNull();
    expect(await cancel(second.id)).toMatchObject({
      task: { status: "cancelled" }, workflowRun: { status: "cancelled" }, nodeRuns: [{ status: "skipped" }]
    });
    await expect(workflowRuns.updateNodeRunStatus({ id: node.id, status: "running" })).rejects.toThrow();
    await expect(workflowRuns.updateWorkflowRunStatus({ id: second.id, status: "succeeded" })).rejects.toThrow();
    expect(await cancel(second.id)).toBeNull();
  });

  it("loads latest runs and successful outputs without including older runs", async () => {
    const { workflowRuns } = createInMemoryExecutionRepositories();
    const create = (taskId: string) => workflowRuns.createWorkflowRun({ taskId, workflowFileId: "wf" });
    await create("a");
    const success = await create("a");
    const node = await workflowRuns.createNodeRun({
      workflowRunId: success.id, dependsOn: [], nodeId: "one", sortOrder: 1, status: "succeeded"
    });
    await workflowRuns.updateWorkflowRunStatus({ id: success.id, status: "succeeded" });
    const latest = await create("a");
    const other = await create("b");
    await create("unrelated");
    const summaries = await workflowRuns.listLatestWorkflowRuns(["a", "b"]);
    expect(summaries.map((entry) => entry.workflowRun.id)).toEqual([success.id, latest.id, other.id]);
    expect(summaries[0]?.nodeRuns).toEqual([node]);
    expect(await workflowRuns.listWorkflowRunsWithNodes("a")).toHaveLength(3);
  });
});
