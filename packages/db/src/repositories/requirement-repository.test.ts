import { mkdtemp } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { createRequirementRepository } from "./requirement-repository.js";
import { createTaskRepository } from "./task-repository.js";
import {
  createInMemoryDecompositionResultRepository,
  createInMemoryExecutionRepositories,
  createInMemoryRequirementRepository,
  createInMemoryTaskRepository,
  createSqliteRequirementRepository
} from "../index.js";

describe("RequirementRepository", () => {
  it("handles legacy two-step deletion without resuming Auto-Loop", async () => {
    const sqlite = new Database(":memory:");
    const requirements = createRequirementRepository(sqlite);
    const tasks = createTaskRepository(sqlite);
    const { id } = await requirements.createRequirement({
      projectId: "p", title: "Plan", body: "Draft", workflowFileId: "wf"
    });
    const generated = await tasks.generateTasks({
      projectId: "p", requirementId: id,
      items: [{ title: "Write", body: "Draft", executorType: "model-api", executorLabel: "API", sortOrder: 0 }]
    });
    await requirements.updateRequirementLoop({ id, autoLoop: true, loopStatus: "running" });
    await expect(requirements.deleteRequirement(id)).rejects.toThrow(/Stop Auto-Loop/);
    expect(await tasks.listTasks()).toHaveLength(1);
    sqlite.prepare("UPDATE requirements SET deleted_at = ? WHERE id = ?").run("2026-01-01T00:00:00.000Z", id);
    await tasks.deleteTasksForRequirement(id);
    expect(await requirements.restoreRequirement("p", id)).toMatchObject({ autoLoop: false, loopStatus: "stopped" });
    expect(await tasks.listTasks()).toMatchObject([{ id: generated.tasks[0]!.id }]);
    sqlite.close();
  });

  it("restores only the latest task batch and rejects conflicts without partial writes", async () => {
    const { requirements, tasks } = createInMemoryExecutionRepositories();
    const input = { projectId: "p", title: "Plan", body: "Draft", workflowFileId: "wf" };
    const { id } = await requirements.createRequirement(input);
    const generate = () => tasks.generateTasks({
      projectId: "p", requirementId: id,
      items: [{ title: "Write", body: "Draft", executorType: "model-api", executorLabel: "API", sortOrder: 0 }]
    });
    await generate();
    await tasks.deleteTasksForRequirement(id);
    const latest = await generate();
    await requirements.deleteRequirement(id);
    const replacement = await requirements.createRequirement(input);
    await expect(requirements.restoreRequirement("p", id)).rejects.toThrow(/already exists/);
    expect(await tasks.listTasks()).toEqual([]);
    await requirements.deleteRequirement(replacement.id);
    expect(await requirements.restoreRequirement("other", id)).toBeNull();
    await requirements.restoreRequirement("p", id);
    expect((await tasks.listTasks()).map(task => task.id)).toEqual(latest.tasks.map(task => task.id));
  });

  it("persists project ownership for requirements, decomposition results, and tasks", async () => {
    const requirements = createInMemoryRequirementRepository();
    const decompositionResults = createInMemoryDecompositionResultRepository();
    const tasks = createInMemoryTaskRepository();

    const requirement = await requirements.createRequirement({
      body: "Plan a Ningbo travel guide.",
      projectId: "proj_autonomous",
      title: "Ningbo guide",
      workflowFileId: "wff_requirement"
    });
    const decompositionResult = await decompositionResults.saveDecompositionResult({
      items: [
        {
          body: "Write the guide.",
          executorLabel: "Model API",
          executorType: "model-api",
          sortOrder: 0,
          title: "Write Ningbo guide"
        }
      ],
      projectId: requirement.projectId,
      requirementId: requirement.id,
      summary: "One guide writing task."
    });
    const [task] = await tasks.createTasksFromDecompositionResult({
      items: decompositionResult.items,
      projectId: decompositionResult.projectId,
      requirementId: decompositionResult.requirementId
    });

    expect(requirement.projectId).toBe("proj_autonomous");
    expect(decompositionResult.projectId).toBe("proj_autonomous");
    expect(task.projectId).toBe("proj_autonomous");
  });

  it("persists requirements and updates decomposition status", async () => {
    const repository = createInMemoryRequirementRepository();

    const requirement = await repository.createRequirement({
      body: "Let users turn a requirement into decomposition results.",
      title: "Decomposition result generation",
      workflowFileId: "wff_requirement"
    });

    expect(requirement).toMatchObject({
      body: "Let users turn a requirement into decomposition results.",
      errorMessage: null,
      status: "init",
      title: "Decomposition result generation",
      workflowFileId: "wff_requirement"
    });
    expect(requirement.id).toMatch(/^req_/);

    const failed = await repository.updateRequirementStatus({
      errorMessage: "Planner failed",
      id: requirement.id,
      status: "decomposition_failed"
    });

    expect(failed).toMatchObject({
      errorMessage: "Planner failed",
      id: requirement.id,
      status: "decomposition_failed"
    });
    expect(failed.updatedAt).not.toBe(requirement.updatedAt);

    await expect(repository.listRequirements()).resolves.toEqual([failed]);
  });

  it("keeps completed requirements completed when reopening SQLite storage", async () => {
    const directory = await mkdtemp(join(tmpdir(), "forge-db-requirements-"));
    const sqlitePath = join(directory, "forge.sqlite");
    const repository = createSqliteRequirementRepository(sqlitePath);
    const requirement = await repository.createRequirement({
      body: "Finish the dogfood flow.",
      title: "Dogfood flow",
      workflowFileId: "wff_requirement"
    });

    await repository.updateRequirementStatus({
      id: requirement.id,
      status: "completed"
    });

    const reopenedRepository = createSqliteRequirementRepository(sqlitePath);

    await expect(reopenedRepository.listRequirements()).resolves.toMatchObject([
      {
        id: requirement.id,
        status: "completed"
      }
    ]);
  });

  it("soft deletes requirements from active lists", async () => {
    const repository = createInMemoryRequirementRepository();
    const requirement = await repository.createRequirement({
      body: "Remove this requirement without losing audit history.",
      title: "Soft delete requirement",
      workflowFileId: "wff_requirement"
    });

    await repository.deleteRequirement(requirement.id);

    await expect(repository.listRequirements()).resolves.toEqual([]);
  });

  it("updates requirement details and keeps active project requirement names unique", async () => {
    const repository = createInMemoryRequirementRepository();

    const requirement = await repository.createRequirement({
      body: "Original requirement body.",
      projectId: "proj_forge",
      title: "Draft task generation",
      workflowFileId: "wff_requirement"
    });
    await repository.createRequirement({
      body: "Second requirement body.",
      projectId: "proj_forge",
      title: "Review work",
      workflowFileId: "wff_requirement"
    });
    await repository.createRequirement({
      body: "Another project can reuse the title.",
      projectId: "proj_other",
      title: "Review work",
      workflowFileId: "wff_requirement"
    });

    const updated = await repository.updateRequirement({
      body: "Updated requirement body.",
      id: requirement.id,
      title: "Implementation plan"
    });

    expect(updated).toMatchObject({
      body: "Updated requirement body.",
      id: requirement.id,
      title: "Implementation plan"
    });
    expect(updated.updatedAt).not.toBe(requirement.updatedAt);
    await expect(
      repository.updateRequirement({
        body: "Still duplicate.",
        id: requirement.id,
        title: "Review work"
      })
    ).rejects.toThrow(/already exists/i);
  });

  it("rejects duplicate active requirement names in the same project", async () => {
    const repository = createInMemoryRequirementRepository();

    const deleted = await repository.createRequirement({
      body: "Deleted requirement body.",
      projectId: "proj_forge",
      title: "Reusable requirement",
      workflowFileId: "wff_requirement"
    });

    await repository.deleteRequirement(deleted.id);
    await expect(
      repository.createRequirement({
        body: "Recreated requirement body.",
        projectId: "proj_forge",
        title: "Reusable requirement",
        workflowFileId: "wff_requirement"
      })
    ).resolves.toMatchObject({
      title: "Reusable requirement"
    });
    await expect(
      repository.createRequirement({
        body: "Duplicate requirement body.",
        projectId: "proj_forge",
        title: "Reusable requirement",
        workflowFileId: "wff_requirement"
      })
    ).rejects.toThrow(/already exists/i);
  });
});

describe("DecompositionResultRepository", () => {
  it("persists editable decomposition results for a requirement", async () => {
    const repository = createInMemoryDecompositionResultRepository();

    const result = await repository.saveDecompositionResult({
      items: [
        {
          body: "Implement the minimum requirement workflow.",
          executorLabel: "Local CLI · Claude Code",
          executorType: "local-cli",
          sortOrder: 0,
          title: "Implement workflow"
        }
      ],
      projectId: "proj_forge",
      requirementId: "req_requirement",
      summary: "Split this requirement into one implementation task."
    });

    expect(result).toMatchObject({
      items: [
        {
          body: "Implement the minimum requirement workflow.",
          executorLabel: "Local CLI · Claude Code",
          executorType: "local-cli",
          sortOrder: 0,
          title: "Implement workflow"
        }
      ],
      projectId: "proj_forge",
      requirementId: "req_requirement",
      summary: "Split this requirement into one implementation task."
    });
    expect(result.id).toMatch(/^dcr_/);

    await expect(
      repository.getDecompositionResultForRequirement("req_requirement")
    ).resolves.toEqual(result);
  });

  it("updates decomposition result structure without creating tasks", async () => {
    const repository = createInMemoryDecompositionResultRepository();
    const result = await repository.saveDecompositionResult({
      items: [
        {
          body: "First body",
          executorLabel: "Model API",
          executorType: "model-api",
          sortOrder: 0,
          title: "First"
        }
      ],
      requirementId: "req_requirement",
      summary: "Initial split"
    });

    await expect(
      repository.updateDecompositionResult({
        id: result.id,
        items: [
          {
            body: "Second body",
            executorLabel: "Model API",
            executorType: "model-api",
            sortOrder: 0,
            title: "Second"
          }
        ],
        summary: "Edited split"
      })
    ).resolves.toMatchObject({
      items: [
        {
          body: "Second body",
          executorLabel: "Model API",
          executorType: "model-api",
          sortOrder: 0,
          title: "Second"
        }
      ],
      summary: "Edited split"
    });
  });

  it("migrates legacy requirements tables idempotently and persists requirement workspace metadata", async () => {
    const dir = await mkdtemp(join(tmpdir(), "forge-req-ws-mig-"));
    const dbPath = join(dir, "legacy.sqlite");
    const legacy = new Database(dbPath);
    legacy.exec(`
      CREATE TABLE requirements (
        id TEXT PRIMARY KEY NOT NULL,
        project_id TEXT,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        workflow_file_id TEXT NOT NULL,
        status TEXT NOT NULL,
        error_message TEXT,
        deleted_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      INSERT INTO requirements (id, project_id, title, body, workflow_file_id, status, created_at, updated_at)
      VALUES ('req_legacy', 'proj_1', 'Legacy Req', 'Body', 'wf_1', 'init', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
    `);
    legacy.close();

    // First upgrade + second idempotent migration
    const firstRepo = createSqliteRequirementRepository(dbPath);
    const secondRepo = createSqliteRequirementRepository(dbPath);

    const existing = await firstRepo.getRequirement("req_legacy");
    expect(existing?.isolated).toBeUndefined();
    expect(existing?.workspace).toBeUndefined();

    const created = await secondRepo.createRequirement({
      projectId: "proj_1",
      title: "Isolated Req",
      body: "Run in isolated worktree",
      workflowFileId: "wf_1",
      isolated: true
    });
    expect(created.isolated).toBe(true);

    const withWs = await secondRepo.updateRequirementWorkspace({
      id: created.id,
      isolated: true,
      workspace: {
        root: "/tmp/repo",
        path: "/tmp/.forge/worktrees/req-123",
        base: "abc12345",
        verifiedTree: "def67890"
      }
    });
    expect(withWs.workspace).toMatchObject({
      root: "/tmp/repo",
      path: "/tmp/.forge/worktrees/req-123",
      base: "abc12345",
      verifiedTree: "def67890"
    });

    const cleared = await secondRepo.updateRequirementWorkspace({
      id: created.id,
      isolated: false,
      workspace: null
    });
    expect(cleared.isolated).toBeUndefined();
    expect(cleared.workspace).toBeUndefined();
  });
});
