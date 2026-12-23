import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createInMemoryProjectRepository, createInMemoryWorkflowFileRepository,
  createSqliteProjectRepository, createSqliteWorkflowFileRepository, createSqliteTriggerRepository } from "@forge/db";
import { createWorkflowLibrary, migrateWorkflowTemplates } from "../../../src/workspace/workflow-library.js";
import { expect, it } from "vitest";
import { createApp } from "../../../src/app.js";
import { configureModel, createPlanningApp, createTask, waitForTaskWorkflowRun } from "./planning-fixtures.js";

const source = `name: "Team checks"
version: "1.1"
scope: task
nodes:
  - id: verify
    type: check
    exit: { maxRetries: 0 }
`;

it("migrates old templates once, redirects triggers and preserves historical definitions", async () => {
  const root = await mkdtemp(join(tmpdir(), "forge-migrate-"));
  try {
    const filename = join(root, "db.sqlite");
    const global = join(root, "global");
    const files = createSqliteWorkflowFileRepository(filename);
    const projects = createSqliteProjectRepository(filename);
    const triggers = createSqliteTriggerRepository(filename);
    const project = await projects.createProject({ name: "TEST-测试项目", workspacePath: root });
    const definition = JSON.stringify({ name: "Check", scope: "task", nodes: [
      { id: "check", type: "review", executor: "old", outputs: ["note.md"], exit: { maxRetries: 0 } }
    ] });
    const data = { name: "Check", definition, nodeCount: 1 };
    const original = await files.createWorkflowFileMetadata(data);
    await files.createWorkflowFileMetadata({ ...data, projectId: project.id });
    await files.createWorkflowFileMetadata({ ...data, templateType: "snapshot" });
    await files.createWorkflowFileMetadata({ ...data, definition: definition.replace('"task"', '"requirement"') });
    const trigger = await triggers.createTrigger({ kind: "webhook", projectId: project.id, name: "Trigger", workflowFileId: original.id });
    const library = createWorkflowLibrary(files, projects, global);
    await library.exportTemplate(original);
    expect(await migrateWorkflowTemplates(filename, files, projects, global)).toBe(3);
    expect(await migrateWorkflowTemplates(filename, files, projects, global)).toBe(0);
    expect(await files.listWorkflowFileMetadata()).toEqual([]);
    expect(await files.getWorkflowFileMetadata(original.id)).toMatchObject({ templateType: "snapshot", definition });
    const local = await library.listWorkflowFileMetadata(project.id);
    expect(local).toHaveLength(2);
    const globalFiles = await library.listWorkflowFileMetadata();
    expect(globalFiles).toHaveLength(1);
    expect((await triggers.getTrigger(trigger.id))?.workflowFileId).toBe(globalFiles[0].id);
    expect(await readdir(join(global, "archive"))).toHaveLength(1);
    await rm(join(global, globalFiles[0].filename!));
    expect(await migrateWorkflowTemplates(filename, files, projects, global)).toBe(0);
    expect(await library.listWorkflowFileMetadata()).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("stores templates in the selected directory, reloads edits and freezes requirements", async () => {
  const root = await mkdtemp(join(tmpdir(), "forge-workflows-"));
  try {
    const global = join(root, "global");
    const workspace = join(root, "repo");
    const local = join(workspace, ".forge", "workflows");
    await mkdir(workspace);
    const projects = createInMemoryProjectRepository();
    const db = createInMemoryWorkflowFileRepository();
    const create = () => createApp({ workflowStorageRoot: global, projectRepository: projects, workflowFileRepository: db });
    let app = create();
    const post = (path: string, data: object, method = "POST") => app.request("/api/" + path, {
      method, body: JSON.stringify(data), headers: { "content-type": "application/json" }
    });
    const { id } = await (await post("projects", { name: "TEST-测试项目", workspacePath: workspace })).json();
    const { id: other } = await (await post("projects", { name: "Unbound" })).json();
    const list = async (projectId: string) => (await (await app.request("/api/workflow-files?projectId=" + projectId)).json()).workflowFiles;
    const imported = await post("workflow-files/import", { source, projectId: id });
    expect(imported.status).toBe(201);
    const { workflowFile: file } = await imported.json();
    expect(await readdir(local)).toEqual([file.filename]);
    expect((await post("workflow-files/import", { source, projectId: other })).status).toBe(400);
    expect(await list(other)).toEqual([]);
    expect((await post("workflow-files/import", { source })).status).toBe(201);
    expect(await readdir(global)).toHaveLength(1);
    expect(await list(other)).toHaveLength(1);
    expect(await list(id)).toHaveLength(2);
    expect(await db.listWorkflowFileMetadata()).toEqual([]);
    app = create();
    const request = { title: "Review", body: "Test", workflowMode: "predefined", workflowFileId: file.id };
    expect((await post("requirements", { ...request, projectId: other })).status).toBe(404);
    const { requirement } = await (await post("requirements", { ...request, projectId: id })).json();
    await writeFile(join(local, file.filename), source.replace("Team checks", "New checks"));
    await writeFile(join(local, "broken.wf"), "invalid");
    await symlink(join(local, file.filename), join(local, "link.wf"));
    expect(await list(id)).toHaveLength(2);
    expect((await list(id))[0]).toMatchObject({ id: file.id, name: "New checks" });
    expect((await db.getWorkflowFileMetadata(requirement.workflowFileId))?.name).toBe("Team checks");
    expect((await post("workflow-files/" + file.id + "?projectId=" + other, { name: "Wrong" }, "PATCH")).status).toBe(404);
    expect((await post("workflow-files/" + file.id + "?projectId=" + id, { name: "Renamed" }, "PATCH")).status).toBe(200);
    expect(JSON.parse(await readFile(join(local, file.filename), "utf8")).name).toBe("Renamed");
    const builtin = await post("requirements", { workflowMode: "predefined", workflowSource: source, title: "Built-in", body: "Body" });
    expect(builtin.status).toBe(201);
    expect(await db.listWorkflowFileMetadata()).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it("keeps a legacy task rerunnable from its own snapshot after the template is removed", async () => {
  const root = await mkdtemp(join(tmpdir(), "forge-frozen-"));
  try {
    const app = createPlanningApp({
      workflowStorageRoot: root,
      taskWorkflowNodeExecutor: async () => "ok",
      exitEvaluator: async () => ({ passed: true, failedCriteria: [], summary: "ok", feedback: "" })
    });
    await configureModel(app);
    const { task } = await createTask(app);
    const { workflowFiles } = await (await app.request("/api/workflow-files")).json();
    const run = (workflowFileId: string) => app.request("/api/tasks/" + task.id + "/workflow-runs", {
      method: "POST", body: JSON.stringify({ workflowFileId })
    });
    const result = await run(workflowFiles[0].id);
    expect(result.status).toBe(201);
    const { workflowRun } = await result.json();
    await waitForTaskWorkflowRun(app, task.id, item => item.workflowRun.status === "succeeded");
    await rm(join(root, workflowFiles[0].filename));
    const snapshot = await app.request("/api/requirements/" + task.requirementId + "/snapshot?runId=" + workflowRun.id);
    expect(snapshot.status).toBe(200);
    expect((await snapshot.json()).workflowFile.templateType).toBe("snapshot");
    expect((await run(workflowRun.workflowFileId)).status).toBe(201);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
