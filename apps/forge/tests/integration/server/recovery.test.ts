import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createSqliteExecutionSettingsRepository,
  createSqliteTaskRepository,
  createSqliteWorkflowFileRepository,
  createSqliteWorkflowRunRepository,
  type NodeRunStatus
} from "@forge/db";
import { afterEach, expect, it, vi } from "vitest";
import { createApp } from "../../../src/app.js";

const directories: string[] = [];
afterEach(async () => {
  for (const dir of directories.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

function openRepositories(path: string) {
  return {
    taskRepository: createSqliteTaskRepository(path),
    workflowFileRepository: createSqliteWorkflowFileRepository(path),
    workflowRunRepository: createSqliteWorkflowRunRepository(path),
    executionSettingsRepository: createSqliteExecutionSettingsRepository(path)
  };
}

async function restart(statuses: NodeRunStatus[], finished = false) {
  const dir = await mkdtemp(join(tmpdir(), "forge-recovery-"));
  directories.push(dir);
  const path = join(dir, "test.sqlite");
  const original = openRepositories(path);
  await original.executionSettingsRepository.updateExecutionSettings({ modelApiKey: "test-key" });
  const task = await original.taskRepository.createDirectTask({
    title: "Report", body: "Write a report", executorType: "model-api", executorLabel: "Test"
  });
  const nodes = [
    { id: "research", type: "research", dependsOn: [], exit: { maxRetries: 1 } },
    { id: "write", type: "writing", dependsOn: ["research"], exit: { maxRetries: 1 } }
  ];
  const file = await original.workflowFileRepository.createWorkflowFileMetadata({
    name: "Report", templateType: "custom", nodeCount: nodes.length,
    definition: JSON.stringify({ name: "Report", version: "1.1", nodes })
  });
  const run = await original.workflowRunRepository.createWorkflowRun({
    taskId: task.id, workflowFileId: file.id
  });
  for (const [sortOrder, status] of statuses.entries()) {
    const node = nodes[sortOrder]!;
    await original.workflowRunRepository.createNodeRun({
      workflowRunId: run.id, nodeId: node.id, dependsOn: node.dependsOn, sortOrder, status
    });
  }

  if (finished) {
    await original.taskRepository.updateTaskStatus({ id: task.id, status: "running" });
    await original.workflowRunRepository.updateWorkflowRunStatus({ id: run.id, status: "succeeded" });
  }
  const reopened = openRepositories(path);
  const calls: string[] = [];
  const app = createApp({
    ...reopened,
    taskWorkflowNodeExecutor: async ({ node }) => {
      calls.push(node.id);
      return "done";
    }
  });
  await Promise.all([app.recoverWorkflows(), app.recoverWorkflows()]);
  return {
    calls,
    task: () => reopened.taskRepository.getTask(task.id),
    run: () => reopened.workflowRunRepository.getWorkflowRun(run.id),
    nodes: () => reopened.workflowRunRepository.listNodeRuns(run.id)
  };
}

it.each([
  { statuses: ["queued", "queued"], expected: ["research", "write"] },
  { statuses: ["succeeded", "queued"], expected: ["write"] },
  { statuses: ["succeeded", "succeeded"], expected: [] }
] satisfies Array<{ statuses: NodeRunStatus[]; expected: string[] }>)(
  "reconciles SQLite after restart with $statuses", async ({ statuses, expected }) => {
    const restored = await restart(statuses);
    await vi.waitFor(async () => {
      expect((await restored.task())?.status).toBe("pending_acceptance");
    });
    expect((await restored.run())?.status).toBe("succeeded");
    expect(restored.calls).toEqual(expected);
  }
);

it("preserves pending human review across a restart", async () => {
  const restored = await restart(["reviewing", "queued"]);
  expect((await restored.nodes()).map(node => node.status)).toEqual(["reviewing", "queued"]);
  expect(restored.calls).toEqual([]);
});

it("repairs a Task interrupted between Workflow Run completion and the Task status write", async () => {
  const restored = await restart(["succeeded", "succeeded"], true);
  expect((await restored.task())?.status).toBe("pending_acceptance");
  expect(restored.calls).toEqual([]);
});

it("finalizes a failed Workflow Node without starting its dependent", async () => {
  const restored = await restart(["failed", "queued"]);
  expect((await restored.run())?.status).toBe("failed");
  expect((await restored.task())?.status).toBe("failed");
  expect(restored.calls).toEqual([]);
});

it("does not accept a partially persisted DAG as complete", async () => {
  const restored = await restart(["succeeded"]);
  expect((await restored.run())?.status).toBe("failed");
  expect((await restored.task())?.status).toBe("failed");
  expect(restored.calls).toEqual([]);
});
