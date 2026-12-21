import { mkdtemp } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import {
  createInMemoryDecompositionResultRepository,
  createInMemoryRequirementRepository,
  createInMemoryTaskRepository,
  createSqliteRequirementRepository
} from "../index.js";

describe("RequirementRepository", () => {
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
});
