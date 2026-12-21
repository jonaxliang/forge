import { describe, expect, it } from "vitest";
import { createInMemoryTaskRepository } from "../index.js";

describe("TaskRepository", () => {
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
