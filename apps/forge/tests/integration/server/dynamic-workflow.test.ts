import { createInMemoryExecutionRepositories, createInMemoryWorkflowFileRepository } from "@forge/db";
import { expect, it, vi } from "vitest";
import { configureModel, createPlanningApp } from "./planning-fixtures.js";

it("previews, runs dependent tasks without accepting, then saves a reusable project template", async () => {
  const { tasks, requirements, workflowRuns } = createInMemoryExecutionRepositories();
  const files = createInMemoryWorkflowFileRepository();
  const calls: string[] = [];
  const app = createPlanningApp({
    taskRepository: tasks, requirementRepository: requirements, workflowRunRepository: workflowRuns,
    workflowFileRepository: files,
    requirementPlanner: async () => ({
      kind: "tasks", steps: ["write", "verify"], summary: "Plan",
      items: ["first", "second"].map((title, sortOrder) => ({
        id: title, title, body: "Private goal", sortOrder, dependsOn: sortOrder ? ["first"] : []
      }))
    }),
    taskWorkflowNodeExecutor: async ({ task, node }) => {
      calls.push(task.title + "/" + node.id);
      return "done";
    },
    exitEvaluator: async () => ({ passed: true, feedback: "", summary: "ok", failedCriteria: [] })
  });
  await configureModel(app);
  const post = (path: string, data = {}) => app.request("/api/" + path, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data)
  });
  const { id: projectId } = await (await post("projects", { name: "TEST-测试项目" })).json();
  const input = { title: "Private goal", body: "Private goal", projectId, workflowMode: "dynamic" };
  const created = await post("requirements", input);
  const { requirement: { id } } = await created.json();
  const path = "requirements/" + id;
  expect((await post(path + "/decomposition-result")).status).toBe(202);
  await vi.waitFor(async () => expect((await requirements.getRequirement(id))?.status).toBe("ready_to_generate_tasks"));
  const workflowFileId = (await requirements.getRequirement(id))!.workflowFileId;
  const save = () => post(path + "/template", { workflowFileId, name: "Reusable" });
  expect(await files.listWorkflowFileMetadata()).toEqual([]);
  expect(calls).toEqual([]);
  expect((await app.request("/api/" + path + "/snapshot?projectId=other")).status).toBe(404);
  expect((await app.request("/api/" + path + "/snapshot?projectId=" + projectId)).status).toBe(200);
  expect((await save()).status).toBe(409);
  expect((await post(path + "/auto-loop/start")).status).toBe(200);
  await vi.waitFor(async () => expect((await tasks.listTasksForRequirement(id)).map(t => t.status))
    .toEqual(["pending_acceptance", "pending_acceptance"]));
  expect(calls).toEqual(["first/write", "first/verify", "second/write", "second/verify"]);
  expect(await tasks.acceptDelivery({ requirementId: id, automatic: true })).toBeNull();
  expect((await post(path + "/acceptance")).status).toBe(200);
  const saved = await save();
  expect(saved.status).toBe(201);
  const { workflowFile } = await saved.json();
  expect(workflowFile.definition).not.toContain("Private goal");
  const list = async (id: string) => (await (await app.request("/api/workflow-files?projectId=" + id)).json()).workflowFiles;
  expect(await list("other")).toEqual([]);
  expect(await list(projectId)).toHaveLength(1);
  const exported = await post("workflow-files/import", { source: workflowFile.definition });
  expect(exported.status).toBe(201);
  expect((await exported.json()).workflow.scope).toBe("task");
  const reuse = { ...input, title: "New goal", workflowMode: "predefined", workflowFileId: workflowFile.id };
  expect((await post("requirements", { ...reuse, projectId: "other" })).status).toBe(404);
  const next = await post("requirements", reuse);
  expect(next.status).toBe(201);
  const copy = (await next.json()).requirement;
  expect(copy.workflowFileId).not.toBe(workflowFile.id);
  await files.updateWorkflowFileMetadata({ id: workflowFile.id, name: "Updated" });
  expect((await files.getWorkflowFileMetadata(copy.workflowFileId))?.name).toBe("Reusable");
  expect((await post("requirements/" + copy.id + "/auto-loop/start")).status).toBe(200);
  await vi.waitFor(() => expect(calls).toHaveLength(8));
});

it("rejects invalid planning output before dispatch and keeps the requirement for retry", async () => {
  const execute = vi.fn(async () => "unexpected");
  const app = createPlanningApp({
    requirementPlanner: async () => ({
      kind: "tasks", summary: "Invalid", steps: ["write", "write"],
      items: [{ title: "Task", body: "Body", sortOrder: 0 }]
    }),
    taskWorkflowNodeExecutor: execute
  });
  await configureModel(app);
  const created = await app.request("/api/requirements", {
    method: "POST", body: JSON.stringify({ title: "Test", body: "Keep me", workflowMode: "dynamic" })
  });
  const { requirement } = await created.json();
  await app.request("/api/requirements/" + requirement.id + "/auto-loop/start", { method: "POST" });
  await vi.waitFor(async () => {
    const { requirements } = await (await app.request("/api/requirements")).json();
    expect(requirements[0]).toMatchObject({ body: "Keep me", status: "decomposition_failed", loopStatus: "failed" });
  });
  expect(execute).not.toHaveBeenCalled();
});

it("binds an unscoped legacy 1.1 template without editing it and rejects unknown scopes", async () => {
  const files = createInMemoryWorkflowFileRepository();
  const app = createPlanningApp({ workflowFileRepository: files });
  const definition = JSON.stringify({ name: "Old", version: "1.1", nodes: [
    { id: "write", type: "writing", exit: { maxRetries: 0 } }
  ] });
  const file = await files.createWorkflowFileMetadata({ name: "Old", nodeCount: 1, definition });
  const response = await app.request("/api/requirements", { method: "POST", body: JSON.stringify({
    title: "New", body: "New", workflowMode: "predefined", workflowFileId: file.id
  }) });
  expect(response.status).toBe(201);
  const copy = await files.getWorkflowFileMetadata((await response.json()).requirement.workflowFileId);
  expect(JSON.parse(copy!.definition).scope).toBe("task");
  expect((await files.getWorkflowFileMetadata(file.id))?.definition).toBe(definition);
  const invalid = await app.request("/api/workflow-files/import", { method: "POST",
    body: JSON.stringify({ source: JSON.stringify({ ...JSON.parse(definition), scope: "unknown" }) })
  });
  expect(invalid.status).toBe(400);
});
