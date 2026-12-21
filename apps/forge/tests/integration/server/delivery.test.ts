import { createInMemoryExecutionRepositories, createInMemoryWorkflowFileRepository } from "@forge/db";
import { expect, it, vi } from "vitest";
import { createApp } from "../../../src/app.js";
import { configureModel } from "./planning-fixtures.js";

it("runs independent model Tasks in pairs, then accepts the joined delivery once", async () => {
  const { tasks, requirements, workflowRuns } = createInMemoryExecutionRepositories();
  const workflowFileRepository = createInMemoryWorkflowFileRepository();
  const file = await workflowFileRepository.createWorkflowFileMetadata({
    name: "Reports", nodeCount: 1, templateType: "custom",
    definition: JSON.stringify({ scope: "task", name: "Reports", version: "1.1", nodes: [
      { id: "write", type: "writing", dependsOn: [], exit: { review: "none", maxRetries: 0 } }
    ] })
  });
  const { id } = await requirements.createRequirement({ title: "Reports", body: "Reports", workflowFileId: file.id });
  await tasks.generateTasks({
    requirementId: id, projectId: null,
    items: ["A", "B", "C", "Join"].map((title, sortOrder) => ({
      id: title, title, body: title, sortOrder, dependsOn: title === "Join" ? ["A", "B", "C"] : [],
      executorType: "model-api", executorLabel: "Test"
    }))
  });
  const calls: string[] = [];
  let release: () => void = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  const app = createApp({
    taskRepository: tasks, requirementRepository: requirements, workflowRunRepository: workflowRuns,
    workflowFileRepository, taskWorkflowNodeExecutor: async ({ task }) => {
      calls.push(task.title);
      await gate;
      return task.title;
    }
  });
  await configureModel(app);
  const start = () => app.request(`/api/requirements/${id}/auto-loop/start`, { method: "POST" });
  try {
    await Promise.all([start(), start()]);
    await vi.waitFor(() => expect(calls).toEqual(["A", "B"]));
  } finally {
    release();
  }
  await vi.waitFor(async () => expect((await requirements.getRequirement(id))?.status).toBe("completed"));
  expect(calls).toEqual(["A", "B", "C", "Join"]);
  expect(await tasks.acceptDelivery({ requirementId: id, automatic: true })).toBeNull();
});
