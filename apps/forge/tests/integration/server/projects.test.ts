import { describe, expect, it } from "vitest";
import { createApp } from "../../../src/app.js";

describe("Project API", () => {
  it("creates and lists projects", async () => {
    const app = createApp();

    const createResponse = await app.request("/api/projects", {
      body: JSON.stringify({
        artifactStorageMode: "local-only",
        dbStrategy: "sqlite",
        defaultExecutorType: "local-cli",
        defaultLocalCliPreset: "codex",
        name: "Forge"
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });

    expect(createResponse.status).toBe(201);
    await expect(createResponse.json()).resolves.toMatchObject({
      artifactStorageMode: "local-only",
      dbStrategy: "sqlite",
      defaultExecutorType: "local-cli",
      defaultLocalCliPreset: "codex",
      name: "Forge"
    });

    const listResponse = await app.request("/api/projects");

    expect(listResponse.status).toBe(200);
    await expect(listResponse.json()).resolves.toMatchObject({
      projects: [
        {
          artifactStorageMode: "local-only",
          dbStrategy: "sqlite",
          defaultExecutorType: "local-cli",
          defaultLocalCliPreset: "codex",
          name: "Forge"
        }
      ]
    });
  });

  it("rejects invalid project creation payloads", async () => {
    const app = createApp();

    const response = await app.request("/api/projects", {
      body: JSON.stringify({
        artifactStorageMode: "remote",
        name: ""
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });

    expect(response.status).toBe(400);
  });

  it("rejects storage modes and databases that are not implemented", async () => {
    const app = createApp();
    const response = await app.request("/api/projects", {
      body: JSON.stringify({
        artifactStorageMode: "cloud",
        dbStrategy: "postgres",
        name: "Unsupported storage"
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });

    expect(response.status).toBe(400);
  });

  it("rejects duplicate project names", async () => {
    const app = createApp();

    await app.request("/api/projects", {
      body: JSON.stringify({
        name: "自主测试"
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });
    const response = await app.request("/api/projects", {
      body: JSON.stringify({
        name: "自主测试"
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error: expect.stringMatching(/already exists/i)
    });
  });

  it("updates project names", async () => {
    const app = createApp();

    const createResponse = await app.request("/api/projects", {
      body: JSON.stringify({
        name: "Forge"
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });
    const project = await createResponse.json();

    const updateResponse = await app.request(`/api/projects/${project.id}`, {
      body: JSON.stringify({
        name: "Forge Ops"
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "PATCH"
    });

    expect(updateResponse.status).toBe(200);
    await expect(updateResponse.json()).resolves.toMatchObject({
      id: project.id,
      name: "Forge Ops"
    });

    const listResponse = await app.request("/api/projects");

    await expect(listResponse.json()).resolves.toMatchObject({
      projects: [
        {
          id: project.id,
          name: "Forge Ops"
        }
      ]
    });
  });

  it("updates project default executors", async () => {
    const app = createApp();
    const createResponse = await app.request("/api/projects", {
      body: JSON.stringify({
        name: "Forge"
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "POST"
    });
    const project = await createResponse.json();

    const updateResponse = await app.request(`/api/projects/${project.id}`, {
      body: JSON.stringify({
        defaultExecutorType: "local-cli",
        defaultLocalCliPreset: "claude"
      }),
      headers: {
        "content-type": "application/json"
      },
      method: "PATCH"
    });

    expect(updateResponse.status).toBe(200);
    await expect(updateResponse.json()).resolves.toMatchObject({
      defaultExecutorType: "local-cli",
      defaultLocalCliPreset: "claude",
      id: project.id,
      name: "Forge"
    });
  });

  it("deletes a project along with its scoped tasks and requirements while keeping other projects intact", async () => {
    const app = createApp();
    const targetProject = await (
      await app.request("/api/projects", {
        body: JSON.stringify({ name: "Disposable Project" }),
        headers: { "content-type": "application/json" },
        method: "POST"
      })
    ).json();
    const keepProject = await (
      await app.request("/api/projects", {
        body: JSON.stringify({ name: "Keep Project" }),
        headers: { "content-type": "application/json" },
        method: "POST"
      })
    ).json();

    await app.request("/api/tasks", {
      body: JSON.stringify({
        body: "Task inside disposable project",
        executorLabel: "Model API",
        executorType: "model-api",
        projectId: targetProject.id,
        title: "Disposable Task"
      }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });
    await app.request("/api/tasks", {
      body: JSON.stringify({
        body: "Task inside kept project",
        executorLabel: "Model API",
        executorType: "model-api",
        projectId: keepProject.id,
        title: "Kept Task"
      }),
      headers: { "content-type": "application/json" },
      method: "POST"
    });

    const deleteResponse = await app.request(`/api/projects/${targetProject.id}`, {
      method: "DELETE"
    });
    expect(deleteResponse.status).toBe(204);

    const projectsAfter = await (await app.request("/api/projects")).json();
    expect(projectsAfter.projects).toHaveLength(1);
    expect(projectsAfter.projects[0].id).toBe(keepProject.id);

    const tasksAfter = await (await app.request("/api/tasks")).json();
    expect(tasksAfter.tasks).toHaveLength(1);
    expect(tasksAfter.tasks[0].projectId).toBe(keepProject.id);

    const missingResponse = await app.request(`/api/projects/${targetProject.id}`, {
      method: "DELETE"
    });
    expect(missingResponse.status).toBe(404);
  });
});
