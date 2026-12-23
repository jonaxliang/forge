import Database from "better-sqlite3";
import { createTaskRepository } from "./task-repository.js";
import { describe, expect, it } from "vitest";
import { createInMemoryTaskRepository } from "../index.js";

describe("TaskRepository", () => {
  it("adds project-scoped images to an existing database and preserves them on reopen", async () => {
    const sqlite = new Database(":memory:");
    try {
      const before = createTaskRepository(sqlite);
      const task = await before.createDirectTask({
        projectId: "p", title: "Task", body: "Original", executorLabel: "API", executorType: "model-api"
      });
      sqlite.exec("DROP TABLE task_images");
      const upgraded = createTaskRepository(sqlite);
      const id = await upgraded.saveImage("p", "image/png", "AQID");
      const reopened = createTaskRepository(sqlite);
      expect(await reopened.getImage("p", id)).toEqual({ mediaType: "image/png", data: "AQID" });
      expect(await reopened.getImage("other", id)).toBeUndefined();
      expect((await reopened.getTask(task.id))?.body).toBe("Original");
    } finally {
      sqlite.close();
    }
  });

  it("only restores deleted direct tasks in their original project", async () => {
    const repository = createInMemoryTaskRepository();
    const input = { title: "Task", body: "Test", executorLabel: "CLI", executorType: "local-cli" as const };
    const task = await repository.createDirectTask({ ...input, projectId: "p" });
    const [workflow] = await repository.createTasksFromDecompositionResult({
      items: [{ ...input, sortOrder: 0 }], projectId: "p", requirementId: "req"
    });
    await repository.deleteTask(workflow!.id);
    await repository.deleteTask(task.id);
    expect(await repository.listDeletedDirectTasks("p")).toMatchObject([{ id: task.id }]);
    expect(await repository.restoreDirectTask("p", workflow!.id)).toBeNull();
    expect(await repository.restoreDirectTask("other", task.id)).toBeNull();
    expect(await repository.restoreDirectTask("p", task.id)).toMatchObject({ id: task.id, deletedAt: null });
    expect(await repository.restoreDirectTask("p", task.id)).toBeNull();
    expect(await repository.listDeletedDirectTasks("p")).toEqual([]);
  });

  it("preserves smart routing and per-role settings across task reloads", async () => {
    const repository = createInMemoryTaskRepository();
    const member = {
      executorType: "local-cli" as const, localCliPreset: "codex", model: "fast-model",
      tier: "fast" as const, effort: "low" as const, access: "write" as const,
      tokenBudget: 25000, objective: "cost" as const, maxUpgrades: 1, scope: ["apps/web"]
    };
    const collaborators = [
      { ...member, id: "a", label: "Implement", duty: "execute" as const },
      { ...member, id: "b", label: "Review", model: "large", access: "read" as const,
        condition: "risk" as const, duty: "review" as const }
    ];
    const created = await repository.createDirectTask({
      body: "Task", collaborationMode: "smart", collaborators, executorLabel: "Codex CLI",
      executorType: "local-cli", projectId: null, title: "Smart"
    });
    expect(await repository.getTask(created.id)).toMatchObject({ collaborationMode: "smart", collaborators });
  });

  it("creates initialized tasks from decomposition result items", async () => {
    const repository = createInMemoryTaskRepository();
    const tasks = await repository.createTasksFromDecompositionResult({
      items: [
        {
          body: "Generated task body",
          executorLabel: "Local CLI · Codex CLI",
          executorType: "local-cli",
          sortOrder: 0,
          title: "Generated task"
        }
      ],
      projectId: null,
      requirementId: "req_requirement"
    });

    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({
      executorLabel: "Local CLI · Codex CLI",
      executorType: "local-cli",
      requirementId: "req_requirement",
      status: "init",
      title: "Generated task"
    });
    expect(tasks[0]?.id).toMatch(/^tsk_/);
    await expect(repository.getTask(tasks[0]!.id)).resolves.toEqual(tasks[0]);
    await expect(repository.getTask("tsk_missing")).resolves.toBeNull();
  });

  it("maps decomposition item dependencies to generated task dependencies", async () => {
    const repository = createInMemoryTaskRepository();
    const tasks = await repository.createTasksFromDecompositionResult({
      items: [
        {
          body: "Create the data model first.",
          dependsOn: [],
          executorLabel: "Model API",
          executorType: "model-api",
          id: "item_model",
          sortOrder: 0,
          title: "Model tasks"
        },
        {
          body: "Build the UI after the model exists.",
          dependsOn: ["item_model"],
          executorLabel: "Model API",
          executorType: "model-api",
          id: "item_ui",
          sortOrder: 1,
          title: "Build UI"
        }
      ],
      projectId: null,
      requirementId: "req_requirement"
    });

    expect(tasks).toHaveLength(2);
    expect(tasks[0]!.taskNumber).toBeGreaterThan(1_000_000_000);
    expect(tasks[1]!.taskNumber).toBe(tasks[0]!.taskNumber! + 1);
    expect(tasks[0]).toMatchObject({
      dependsOn: [],
      sourceItemId: "item_model"
    });
    expect(tasks[1]).toMatchObject({
      dependsOn: [tasks[0]!.id],
      sourceItemId: "item_ui"
    });
    await expect(repository.listTasks()).resolves.toMatchObject([
      {
        dependsOn: [],
        sourceItemId: "item_model"
      },
      {
        dependsOn: [tasks[0]!.id],
        sourceItemId: "item_ui"
      }
    ]);
  });

  it("updates task status", async () => {
    const repository = createInMemoryTaskRepository();
    const [task] = await repository.createTasksFromDecompositionResult({
      items: [
        {
          body: "Run the task.",
          executorLabel: "Model API",
          executorType: "model-api",
          sortOrder: 0,
          title: "Runnable task"
        }
      ],
      projectId: null,
      requirementId: "req_requirement"
    });

    const updatedTask = await repository.updateTaskStatus({
      id: task!.id,
      status: "running"
    });

    expect(updatedTask).toMatchObject({
      id: task!.id,
      status: "running"
    });
    await expect(repository.getTask(task!.id)).resolves.toMatchObject({
      status: "running"
    });
  });

  it("rejects cyclic decomposition item dependencies", async () => {
    const repository = createInMemoryTaskRepository();

    await expect(
      repository.createTasksFromDecompositionResult({
        items: [
          {
            body: "First task.",
            dependsOn: ["item_b"],
            executorLabel: "Model API",
            executorType: "model-api",
            id: "item_a",
            sortOrder: 0,
            title: "First"
          },
          {
            body: "Second task.",
            dependsOn: ["item_a"],
            executorLabel: "Model API",
            executorType: "model-api",
            id: "item_b",
            sortOrder: 1,
            title: "Second"
          }
        ],
        projectId: null,
        requirementId: "req_requirement"
      })
    ).rejects.toThrow(/cycle/i);
  });

  it("soft deletes tasks associated with a requirement", async () => {
    const repository = createInMemoryTaskRepository();
    const [task] = await repository.createTasksFromDecompositionResult({
      items: [
        {
          body: "Generated task body",
          executorLabel: "Model API",
          executorType: "model-api",
          sortOrder: 0,
          title: "Generated task"
        }
      ],
      projectId: null,
      requirementId: "req_requirement",
    });

    await repository.deleteTasksForRequirement("req_requirement");

    await expect(repository.listTasks()).resolves.toEqual([]);
    await expect(repository.getTask(task.id)).resolves.toBeNull();
  });

  it("persists multi-model collaboration settings for direct tasks", async () => {
    const repository = createInMemoryTaskRepository();
    const created = await repository.createDirectTask({
      body: "Implement auth and review edge cases",
      collaborationMode: "sequential",
      collaborators: [
        {
          executorType: "local-cli",
          id: "local-cli:claude",
          label: "Claude Code",
          localCliPreset: "claude"
        },
        {
          executorType: "local-cli",
          id: "local-cli:codex",
          label: "Codex CLI",
          localCliPreset: "codex"
        }
      ],
      executorLabel: "Claude Code + Codex CLI",
      executorType: "local-cli",
      localCliPreset: "claude",
      projectId: "proj_1",
      title: "Auth with review"
    });

    expect(created.collaborationMode).toBe("sequential");
    expect(created.collaborators).toHaveLength(2);
    await expect(repository.getTask(created.id)).resolves.toMatchObject({
      collaborationMode: "sequential",
      collaborators: [
        { id: "local-cli:claude", label: "Claude Code" },
        { id: "local-cli:codex", label: "Codex CLI" }
      ]
    });
  });
});
