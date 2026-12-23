import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import {
  createInMemoryProjectRepository,
  createInMemorySkillRepository,
  createInMemoryWorkflowFileRepository,
  createSqliteWorkflowFileRepository
} from "../index.js";

describe("ProjectRepository", () => {
  it("keeps a unique custom link ID across renames", async () => {
    const repository = createInMemoryProjectRepository();
    const project = await repository.createProject({ name: "Demo", shortId: "demo-1" });
    expect(project.id).toMatch(/^proj_/);
    await repository.updateProject({ id: project.id, name: "Renamed" });
    await expect(repository.listProjects()).resolves.toMatchObject([{ shortId: "demo-1" }]);
    await expect(repository.createProject({ name: "Second", shortId: "demo-1" }))
      .rejects.toThrow("Project ID already exists");
  });

  it("persists projects with artifact storage mode and database strategy", async () => {
    const repository = createInMemoryProjectRepository();

    const project = await repository.createProject({
      artifactStorageMode: "cloud",
      dbStrategy: "postgres",
      defaultExecutorType: "local-cli",
      defaultLocalCliPreset: "codex",
      name: "Forge"
    });

    expect(project).toMatchObject({
      artifactStorageMode: "cloud",
      dbStrategy: "postgres",
      defaultExecutorType: "local-cli",
      defaultLocalCliPreset: "codex",
      name: "Forge"
    });
    expect(project.id).toMatch(/^proj_/);
    expect(project.shortId).toMatch(/^[a-z]{8}$/);
    expect(project.createdAt).toEqual(project.updatedAt);

    await expect(repository.listProjects()).resolves.toEqual([project]);
  });

  it("defaults new projects to local-only artifacts and sqlite", async () => {
    const repository = createInMemoryProjectRepository();

    const project = await repository.createProject({ name: "Local Forge" });

    expect(project.artifactStorageMode).toBe("local-only");
    expect(project.dbStrategy).toBe("sqlite");
    expect(project.defaultExecutorType).toBe("model-api");
  });

  it("rejects duplicate project names", async () => {
    const repository = createInMemoryProjectRepository();

    await repository.createProject({ name: "自主测试" });

    await expect(repository.createProject({ name: "自主测试" })).rejects.toThrow(
      /already exists/i
    );
    await expect(repository.listProjects()).resolves.toHaveLength(1);
  });

  it("updates a project name and keeps names unique", async () => {
    const repository = createInMemoryProjectRepository();

    const project = await repository.createProject({ name: "Forge" });
    await repository.createProject({ name: "Forge Board" });

    const updated = await repository.updateProject({
      id: project.id,
      name: "Forge Ops"
    });

    expect(updated).toMatchObject({
      id: project.id,
      name: "Forge Ops"
    });
    expect(updated.updatedAt).not.toBe(project.updatedAt);
    await expect(repository.listProjects()).resolves.toMatchObject([
      {
        id: project.id,
        name: "Forge Ops"
      },
      {
        name: "Forge Board"
      }
    ]);
    await expect(
      repository.updateProject({ id: project.id, name: "Forge Board" })
    ).rejects.toThrow(/already exists/i);
  });

  it("updates a project default executor independently from the project name", async () => {
    const repository = createInMemoryProjectRepository();
    const project = await repository.createProject({ name: "Forge" });

    const updated = await repository.updateProject({
      defaultExecutorType: "local-cli",
      defaultLocalCliPreset: "claude",
      id: project.id
    });

    expect(updated).toMatchObject({
      defaultExecutorType: "local-cli",
      defaultLocalCliPreset: "claude",
      id: project.id,
      name: "Forge"
    });
    await expect(
      repository.updateProject({
        defaultExecutorType: "model-api",
        id: project.id
      })
    ).resolves.toMatchObject({
      defaultExecutorType: "model-api"
    });
  });

  it("deletes existing projects and rejects missing ids", async () => {
    const repository = createInMemoryProjectRepository();
    const first = await repository.createProject({ name: "Forge" });
    const second = await repository.createProject({ name: "Forge Ops" });

    await repository.deleteProject(first.id);

    await expect(repository.listProjects()).resolves.toEqual([second]);
    await expect(repository.deleteProject(first.id)).rejects.toThrow(/not found/i);
  });
});

describe("WorkflowFileRepository", () => {
  it("persists workflow file metadata", async () => {
    const repository = createInMemoryWorkflowFileRepository();

    const workflowFile = await repository.createWorkflowFileMetadata({
      definition: JSON.stringify({
        name: "Coding workflow",
        nodes: []
      }),
      name: "Coding workflow",
      nodeCount: 2,
      templateType: "builtin"
    });

    expect(workflowFile).toMatchObject({
      name: "Coding workflow",
      nodeCount: 2,
      templateType: "builtin"
    });
    expect("scope" in workflowFile).toBe(false);
    expect(workflowFile.id).toMatch(/^wff_/);

    await expect(repository.listWorkflowFileMetadata()).resolves.toEqual([
      workflowFile
    ]);
  });

  it("updates workflow file names", async () => {
    const repository = createInMemoryWorkflowFileRepository();
    const workflowFile = await repository.createWorkflowFileMetadata({
      definition: JSON.stringify({
        name: "Coding workflow",
        nodes: []
      }),
      name: "Coding workflow",
      nodeCount: 2
    });

    const updated = await repository.updateWorkflowFileMetadata({
      id: workflowFile.id,
      name: "Code delivery"
    });

    expect(updated).toMatchObject({
      id: workflowFile.id,
      name: "Code delivery"
    });
    expect(JSON.parse(updated.definition)).toMatchObject({
      name: "Code delivery"
    });
    await expect(repository.getWorkflowFileMetadata(workflowFile.id)).resolves.toMatchObject({
      name: "Code delivery"
    });
  });

  it("deletes workflow file metadata", async () => {
    const repository = createInMemoryWorkflowFileRepository();
    const workflowFile = await repository.createWorkflowFileMetadata({
      definition: JSON.stringify({
        name: "Coding workflow",
        nodes: []
      }),
      name: "Coding workflow",
      nodeCount: 2
    });

    await repository.deleteWorkflowFileMetadata(workflowFile.id);

    await expect(repository.getWorkflowFileMetadata(workflowFile.id)).resolves.toBeNull();
    await expect(repository.listWorkflowFileMetadata()).resolves.toEqual([]);
  });

  it("migrates legacy SQLite workflow file scope columns away", async () => {
    const directory = await mkdtemp(join(tmpdir(), "forge-db-"));

    try {
      const filename = join(directory, "forge.sqlite");
      const legacyDb = new Database(filename);

      legacyDb.exec(`
        CREATE TABLE workflow_files (
          id TEXT PRIMARY KEY NOT NULL,
          name TEXT NOT NULL,
          scope TEXT NOT NULL,
          node_count INTEGER NOT NULL,
          definition TEXT NOT NULL DEFAULT '{}',
          template_type TEXT NOT NULL DEFAULT 'custom',
          created_at TEXT NOT NULL
        );
        INSERT INTO workflow_files (
          id,
          name,
          scope,
          node_count,
          definition,
          template_type,
          created_at
        )
        VALUES (
          'wff_legacy',
          'Coding workflow',
          'task',
          2,
          '{"name":"Coding workflow","nodes":[]}',
          'custom',
          '2026-01-01T00:00:00.000Z'
        );
      `);
      legacyDb.close();

      const reopenedRepository = createSqliteWorkflowFileRepository(filename);
      const [workflowFile] = await reopenedRepository.listWorkflowFileMetadata();

      expect(workflowFile).toMatchObject({
        id: "wff_legacy",
        name: "Coding workflow",
        nodeCount: 2
      });
      expect("scope" in (workflowFile ?? {})).toBe(false);
      const snapshot = await reopenedRepository.createWorkflowFileMetadata({
        name: "Frozen", nodeCount: 1, templateType: "snapshot", projectId: "project-a"
      });
      const restarted = createSqliteWorkflowFileRepository(filename);
      expect(await restarted.listWorkflowFileMetadata()).toEqual([workflowFile]);
      await expect(restarted.updateWorkflowFileMetadata({ id: snapshot.id, name: "Changed" })).rejects.toThrow();
      await restarted.deleteWorkflowFileMetadata(snapshot.id);
      expect(await restarted.getWorkflowFileMetadata(snapshot.id)).toEqual(snapshot);
    } finally {
      await rm(directory, { force: true, recursive: true });
    }
  });
});

describe("SkillRepository", () => {
  it("persists uploaded Skill definitions", async () => {
    const repository = createInMemorySkillRepository();

    const skill = await repository.createSkill({
      body: "# Code Review\n\nReview changes for behavioral regressions.",
      description: "Reviews code changes before handoff.",
      files: [
        {
          content: "# Code Review\n\nReview changes for behavioral regressions.",
          path: "SKILL.md"
        }
      ],
      name: "Code Review",
      projectId: "proj_test",
      ref: "skill:code-review",
      storagePath: "/tmp/forge-skills/proj_test/code-review"
    });

    expect(skill).toMatchObject({
      body: "# Code Review\n\nReview changes for behavioral regressions.",
      description: "Reviews code changes before handoff.",
      files: [
        {
          content: "# Code Review\n\nReview changes for behavioral regressions.",
          path: "SKILL.md"
        }
      ],
      name: "Code Review",
      projectId: "proj_test",
      ref: "skill:code-review",
      storagePath: "/tmp/forge-skills/proj_test/code-review"
    });
    expect(skill.id).toMatch(/^skl_/);
    expect(skill.createdAt).toEqual(skill.updatedAt);

    await expect(repository.listSkills("proj_test")).resolves.toEqual([skill]);
    await expect(repository.listSkills("proj_other")).resolves.toEqual([]);
  });

  it("lists Project Skills together with system Skills only", async () => {
    const repository = createInMemorySkillRepository();
    const systemSkill = await repository.createSkill({
      body: "# System Skill",
      name: "system-skill",
      ref: "skill:system",
      storagePath: "/tmp/forge-skills/system/system-skill"
    });
    const projectSkill = await repository.createSkill({
      body: "# Project Skill",
      name: "project-skill",
      projectId: "proj_test",
      ref: "skill:project",
      storagePath: "/tmp/forge-skills/proj_test/project-skill"
    });
    await repository.createSkill({
      body: "# Other Project Skill",
      name: "other-project-skill",
      projectId: "proj_other",
      ref: "skill:other-project",
      storagePath: "/tmp/forge-skills/proj_other/other-project-skill"
    });

    await expect(repository.listSkills("proj_test")).resolves.toEqual([
      systemSkill,
      projectSkill
    ]);
    await expect(repository.listSkills(null)).resolves.toEqual([systemSkill]);
  });

  it("updates a Skill from its source URL", async () => {
    const repository = createInMemorySkillRepository();
    const skill = await repository.createSkill({
      body: "# Old Review",
      files: [{ content: "# Old Review", path: "SKILL.md" }],
      name: "code-review",
      projectId: "proj_test",
      ref: "skill:code-review",
      sourceUrl: "https://github.com/acme/forge-skills/tree/main/code-review",
      storagePath: "/tmp/forge-skills/proj_test/code-review"
    });

    const updatedSkill = await repository.updateSkill(skill.id, {
      body: "# New Review",
      description: "Reviews the latest code changes.",
      files: [
        {
          content: "# New Review",
          path: "SKILL.md"
        }
      ],
      name: "code-review",
      ref: "skill:code-review",
      sourceUrl: "https://github.com/acme/forge-skills/tree/main/code-review",
      storagePath: "/tmp/forge-skills/proj_test/code-review"
    });

    expect(updatedSkill).toMatchObject({
      body: "# New Review",
      description: "Reviews the latest code changes.",
      sourceUrl: "https://github.com/acme/forge-skills/tree/main/code-review"
    });
    expect(new Date(updatedSkill.updatedAt).getTime()).toBeGreaterThanOrEqual(
      new Date(skill.updatedAt).getTime()
    );
    await expect(repository.listSkills("proj_test")).resolves.toEqual([
      updatedSkill
    ]);
  });

  it("deletes uploaded Skill definitions", async () => {
    const repository = createInMemorySkillRepository();
    const skill = await repository.createSkill({
      body: "# Verification",
      files: [{ content: "# Verification", path: "SKILL.md" }],
      name: "Verification",
      projectId: "proj_test",
      ref: "skill:verification",
      storagePath: "/tmp/forge-skills/proj_test/verification"
    });

    await repository.deleteSkill(skill.id);

    await expect(repository.listSkills("proj_test")).resolves.toEqual([]);
  });
});
