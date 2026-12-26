import { createInMemoryExecutionRepositories, createInMemoryExecutionSettingsRepository, createInMemoryWorkflowFileRepository } from "@forge/db";
import { expect, it, vi } from "vitest";
import { createApp } from "../../../src/app.js";
import { configureModel, waitForDecompositionResult } from "./planning-fixtures.js";
import { planRequirementWithExecutor } from "../../../src/execution/planning.js";

it("rejects planning without a read-only preset before invoking a CLI", async () => {
  const run = vi.fn();
  const settings = await createInMemoryExecutionSettingsRepository().getExecutionSettings();
  await expect(planRequirementWithExecutor({
    executor: { executorType: "local-cli", executorLabel: "Custom", localCliPreset: "custom" },
    requirement: { id: "r", title: "Plan", body: "Plan" },
    settings: { ...settings, localCliPermissionMode: "auto-approve", localCliExtraArgs: "--unsafe" },
    workflowFile: { id: "w", name: "Plan", nodeCount: 1, definition: "", createdAt: "", templateType: "custom" }
  }, run)).rejects.toThrow(/read-only/);
  expect(run).not.toHaveBeenCalled();
});

it("infers CLI plan edges before preview and respects a reviewed dependency edit", async () => {
  const localCliExecutor = vi.fn(async () => ({
    args: [], command: "codex", durationMs: 1, exitCode: 0, stderr: "", sessionId: null, trace: [],
    stdout: JSON.stringify({ kind: "tasks", steps: ["write"], tasks: [
      { id: "api", title: "Spec", body: "Describe endpoints", produces: ["contract"] },
      { id: "web", title: "Client", body: "Build form", consumes: ["contract"], writes: ["apps/web"] },
      { id: "style", title: "Theme", body: "Apply colors", writes: ["apps/web/theme.css"] }
    ] })
  }));
  const app = createApp({ localCliExecutor });
  const post = (path: string, body: unknown) => app.request("/api/" + path, { method: "POST", body: JSON.stringify(body) });
  const { requirement } = await (await post("requirements", { title: "Page", body: "Page", workflowMode: "dynamic" })).json();
  expect((await post("requirements/" + requirement.id + "/decomposition-result",
    { executorType: "local-cli", localCliPreset: "codex" })).status).toBe(202);
  const { decompositionResult } = await waitForDecompositionResult(app, requirement.id);
  const path = "/api/decomposition-results/" + decompositionResult.id;
  const { decompositionResults: [plan] } = await (await app.request("/api/decomposition-results")).json();
  expect(plan.items).toMatchObject([{ dependsOn: [] }, { dependsOn: ["api"] }, { dependsOn: ["web"] }]);
  expect(localCliExecutor).toHaveBeenCalledTimes(1);
  expect(localCliExecutor).toHaveBeenCalledWith(expect.objectContaining({
    permissionMode: "default", extraArgs: '--sandbox read-only -c approval_policy="never"'
  }));
  expect(plan.items[2].orderOnly).toEqual(["web"]);
  plan.items[2].dependsOn = ["api", "web"];
  const updated = await app.request(path, { method: "PATCH", body: JSON.stringify({ tasks: plan.items }) });
  expect(updated.status).toBe(200);
  const { tasks } = await (await app.request(path + "/generate-tasks", { method: "POST" })).json();
  expect(tasks[2].dependsOn).toEqual([tasks[0].id, tasks[1].id]);
  expect(tasks[2].orderOnly).toEqual([tasks[1].id]);
});

it.each(["command", "human"])("keeps a %s gate serial even when multiple model Tasks are ready", async gate => {
  const { tasks, requirements, workflowRuns } = createInMemoryExecutionRepositories();
  const files = createInMemoryWorkflowFileRepository();
  const file = await files.createWorkflowFileMetadata({
    name: "Gated", nodeCount: 1, templateType: "custom",
    definition: JSON.stringify({ scope: "task", name: "Gated", version: "1.1", nodes: [
      { id: "write", type: "writing", exit: gate === "command"
        ? { review: "none", maxRetries: 0, verifyCommands: ["check"] } : { review: "human", maxRetries: 0 } }
    ] })
  });
  const { id } = await requirements.createRequirement({ title: "Report", body: "Report", workflowFileId: file.id });
  await tasks.generateTasks({ requirementId: id, projectId: null,
    items: ["A", "B"].map((title, sortOrder) => ({
      title, body: title, sortOrder, executorType: "model-api", executorLabel: "Test"
    }))
  });
  const execute = vi.fn(async () => "done");
  const app = createApp({
    taskRepository: tasks, requirementRepository: requirements, workflowRunRepository: workflowRuns,
    workflowFileRepository: files, taskWorkflowNodeExecutor: execute, verifyCommandRunner: async () => []
  });
  await configureModel(app);
  expect((await app.request("/api/requirements/" + id + "/auto-loop/start", { method: "POST" })).status).toBe(200);
  await vi.waitFor(async () => expect((await requirements.getRequirement(id))?.loopStatus).toBe("waiting_human"));
  expect(execute).toHaveBeenCalledTimes(1);
  expect((await tasks.listTasksForRequirement(id))[1]?.status).toBe("init");
});

it("refills a free slot before the slower sibling finishes and waits for both outputs at the join", async () => {
  const { tasks, requirements, workflowRuns } = createInMemoryExecutionRepositories();
  const calls: string[] = [];
  let release!: () => void;
  const slow = new Promise<void>(resolve => { release = resolve; });
  const app = createApp({
    taskRepository: tasks, requirementRepository: requirements, workflowRunRepository: workflowRuns,
    requirementPlanner: async () => ({
      kind: "tasks", summary: "Plan", steps: ["write"],
      items: [
        { id: "slow", produces: ["research"] }, { id: "fast", writes: ["docs/spec.md"] },
        { id: "client", reads: ["docs/spec.md"], produces: ["client"] },
        { id: "join", consumes: ["research", "client"] }
      ].map((item, sortOrder) => ({ ...item, title: item.id, body: item.id, sortOrder }))
    }),
    taskWorkflowNodeExecutor: async ({ task, taskDependencyOutputs }) => {
      calls.push(task.title);
      if (task.title === "slow") await slow;
      if (task.title === "join") expect(taskDependencyOutputs.map(dep => dep.taskTitle)).toEqual(["slow", "client"]);
      return task.title;
    },
    exitEvaluator: async () => ({ passed: true, feedback: "", summary: "ok", failedCriteria: [] })
  });
  await configureModel(app);
  const { requirement } = await (await app.request("/api/requirements", { method: "POST",
    body: JSON.stringify({ title: "Report", body: "Report", workflowMode: "dynamic" }) })).json();
  const linked = () => tasks.listTasksForRequirement(requirement.id);
  try {
    await app.request("/api/requirements/" + requirement.id + "/auto-loop/start", { method: "POST" });
    await vi.waitFor(async () => expect((await linked()).map(task => task.status))
      .toEqual(["running", "pending_acceptance", "pending_acceptance", "init"]));
    expect(calls).toEqual(["slow", "fast", "client"]);
    const rows = await linked();
    expect(rows[2]!.dependsOn).toEqual([rows[1]!.id]);
  } finally { release(); }
  await vi.waitFor(async () => expect((await linked()).map(task => task.status))
    .toEqual(Array(4).fill("pending_acceptance")));
  expect(calls).toEqual(["slow", "fast", "client", "join"]);
});

it.for([false, true])("prioritizes the longer chain only when enabled (%s) and accepts once", async dynamic => {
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
      id: title, title, body: title, sortOrder, dependsOn: title === "Join" ? ["B", "C"] : [],
      orderOnly: title === "Join" ? ["C"] : [],
      executorType: "model-api", executorLabel: "Test"
    }))
  });
  const calls: string[] = [];
  let release: () => void = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  const app = createApp({
    taskRepository: tasks, requirementRepository: requirements, workflowRunRepository: workflowRuns,
    workflowFileRepository, taskWorkflowNodeExecutor: async ({ task, taskDependencyOutputs }) => {
      calls.push(task.title);
      if (task.title === "Join") expect(taskDependencyOutputs.map(source => source.taskTitle)).toEqual(["B"]);
      await gate;
      return task.title;
    }
  });
  await configureModel(app);
  const start = () => app.request(`/api/requirements/${id}/auto-loop/start`, { method: "POST" });
  await app.request("/api/execution-settings", { method: "PATCH", body: JSON.stringify({ dynamicStrategy: dynamic }) });
  try {
    await Promise.all([start(), start()]);
    await vi.waitFor(() => expect(calls).toEqual(dynamic ? ["B", "C"] : ["A", "B"]));
  } finally {
    release();
  }
  await vi.waitFor(async () => expect((await requirements.getRequirement(id))?.status).toBe("completed"));
  expect(calls).toEqual(dynamic ? ["B", "C", "A", "Join"] : ["A", "B", "C", "Join"]);
  expect(await tasks.acceptDelivery({ requirementId: id, automatic: true })).toBeNull();
});
