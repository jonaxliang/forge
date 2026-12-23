import type Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { nextProjectShortId } from "../short-ids.js";
import { and, asc, eq, ne, isNull, or } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { initializeSqliteSchema } from "../migrations/sqlite.js";
import { nextTimestamp } from "../timestamp.js";
import { normalizeExecutorType } from "../mappers/values.js";
import { projects, workflowFiles, skills } from "../schema/index.js";
import type { AutonomyMode } from "../domain.js";
import type {
  Project,
  ProjectRepository,
  Skill,
  SkillRepository,
  WorkflowFileMetadata,
  WorkflowFileRepository
} from "../contracts.js";
import { toProject, toWorkflowFileMetadata, toSkill, parseJsonArray } from "../mappers/project-record.js";

export function createProjectRepository(sqlite: Database.Database): ProjectRepository {
  const db = drizzle(sqlite);
  initializeSqliteSchema(db, sqlite);

  return {
    async createProject(input) {
      const now = new Date().toISOString();
      const name = input.name.trim();
      const existing = await db
        .select()
        .from(projects)
        .where(eq(projects.name, name))
        .get();

      if (existing) {
        throw new Error(`Project already exists: ${name}`);
      }

      const project: Project = {
        id: `proj_${randomUUID()}`,
        name,
        artifactStorageMode: input.artifactStorageMode ?? "local-only",
        dbStrategy: input.dbStrategy ?? "sqlite",
        defaultExecutorType: input.defaultExecutorType ?? "model-api",
        defaultLocalCliPreset: input.defaultLocalCliPreset?.trim() || null,
        workspacePath: input.workspacePath?.trim() || null,
        autonomyMode: input.autonomyMode ?? "manual",
        createdAt: now,
        updatedAt: now
      };

      sqlite.transaction(() => {
        if (input.shortId && db.select({ id: projects.id }).from(projects)
          .where(eq(projects.shortId, input.shortId)).get()) {
          throw new Error("Project ID already exists");
        }
        project.shortId = input.shortId ?? nextProjectShortId(sqlite);
        db.insert(projects).values(project).run();
      }).immediate();

      return project;
    },

    async deleteProject(id) {
      const current = await db
        .select()
        .from(projects)
        .where(eq(projects.id, id))
        .get();

      if (!current) {
        throw new Error(`Project not found: ${id}`);
      }

      await db.delete(projects).where(eq(projects.id, id)).run();
    },

    async listProjects() {
      const rows = await db.select().from(projects).orderBy(asc(projects.createdAt));

      return rows.map(toProject);
    },

    async updateProject(input) {
      const current = await db
        .select()
        .from(projects)
        .where(eq(projects.id, input.id))
        .get();

      if (!current) {
        throw new Error(`Project not found: ${input.id}`);
      }

      const name = input.name === undefined ? current.name : input.name.trim();

      if (!name) {
        throw new Error("Project name is required");
      }

      if (name !== current.name) {
        const existing = await db
          .select()
          .from(projects)
          .where(eq(projects.name, name))
          .get();

        if (existing && existing.id !== input.id) {
          throw new Error(`Project already exists: ${name}`);
        }
      }

      const updatedAt = nextTimestamp(current.updatedAt);
      const defaultExecutorType =
        input.defaultExecutorType ??
        normalizeExecutorType(current.defaultExecutorType, current.defaultLocalCliPreset);
      const defaultLocalCliPreset =
        input.defaultLocalCliPreset === undefined
          ? current.defaultLocalCliPreset
          : input.defaultLocalCliPreset?.trim() || null;
      const workspacePath =
        input.workspacePath === undefined
          ? current.workspacePath
          : input.workspacePath?.trim() || null;
      const autonomyMode =
        input.autonomyMode ?? (current.autonomyMode as AutonomyMode | null) ?? "manual";

      await db
        .update(projects)
        .set({
          taskDefaults: input.taskDefaults,
          autonomyMode,
          defaultExecutorType,
          defaultLocalCliPreset,
          name,
          updatedAt,
          workspacePath
        })
        .where(eq(projects.id, input.id))
        .run();

      return {
        ...toProject(current),
        taskDefaults: input.taskDefaults ?? current.taskDefaults ?? undefined,
        autonomyMode,
        defaultExecutorType,
        defaultLocalCliPreset,
        name,
        updatedAt,
        workspacePath
      };
    }
  };
}

function updateWorkflowDefinitionName(definition: string, name: string) {
  const parsed = JSON.parse(definition) as { name?: unknown };

  if (parsed && typeof parsed === "object") {
    return JSON.stringify({
      ...parsed,
      name
    });
  }

  return definition;
}

export function createWorkflowFileRepository(
  sqlite: Database.Database
): WorkflowFileRepository {
  const db = drizzle(sqlite);
  initializeSqliteSchema(db, sqlite);

  return {
    async createWorkflowFileMetadata(input) {
      const workflowFile: WorkflowFileMetadata = {
        id: `wff_${input.templateType === "snapshot" ? "snapshot_" : ""}${randomUUID()}`,
        name: input.name.trim(),
        nodeCount: input.nodeCount,
        definition: input.definition ?? "{}",
        ...(input.projectId ? { projectId: input.projectId } : {}),
        templateType: input.templateType ?? "custom",
        createdAt: new Date().toISOString()
      };

      await db
        .insert(workflowFiles)
        .values(workflowFile)
        .run();

      return workflowFile;
    },

    async deleteWorkflowFileMetadata(id) {
      await db
        .delete(workflowFiles)
        .where(and(eq(workflowFiles.id, id), ne(workflowFiles.templateType, "snapshot")))
        .run();
    },

    async getWorkflowFileMetadata(id) {
      const row = await db
        .select()
        .from(workflowFiles)
        .where(eq(workflowFiles.id, id))
        .get();

      return row ? toWorkflowFileMetadata(row) : null;
    },

    async listWorkflowFileMetadata() {
      const rows = await db
        .select()
        .from(workflowFiles)
        .where(ne(workflowFiles.templateType, "snapshot"))
        .orderBy(asc(workflowFiles.createdAt));

      return rows.map(toWorkflowFileMetadata);
    },

    async updateWorkflowFileMetadata(input) {
      const name = input.name.trim();

      if (!name) {
        throw new Error("Workflow name is required");
      }

      const row = await db
        .select()
        .from(workflowFiles)
        .where(eq(workflowFiles.id, input.id))
        .get();

      if (!row || row.templateType === "snapshot") {
        throw new Error(`Workflow file not found: ${input.id}`);
      }

      const definition = updateWorkflowDefinitionName(
        input.definition ?? row.definition,
        name
      );
      const nodeCount = input.nodeCount ?? row.nodeCount;
      const updated = {
        ...row,
        definition,
        name,
        nodeCount
      };

      await db
        .update(workflowFiles)
        .set({
          definition,
          name,
          nodeCount
        })
        .where(eq(workflowFiles.id, input.id))
        .run();

      return toWorkflowFileMetadata(updated);
    }
  };
}

export function createSkillRepository(sqlite: Database.Database): SkillRepository {
  const db = drizzle(sqlite);
  initializeSqliteSchema(db, sqlite);

  return {
    async createSkill(input) {
      const name = input.name.trim();
      const ref = input.ref.trim();
      const body = input.body.trim();

      if (!name) {
        throw new Error("Skill name is required");
      }
      if (!ref) {
        throw new Error("Skill ref is required");
      }
      if (!body) {
        throw new Error("Skill body is required");
      }

      const now = new Date().toISOString();
      const skill: Skill = {
        body,
        createdAt: now,
        description: input.description?.trim() ?? "",
        files: input.files ?? [{ content: body, path: "SKILL.md" }],
        id: `skl_${randomUUID()}`,
        name,
        projectId: input.projectId?.trim() || null,
        ref,
        sourceUrl: input.sourceUrl?.trim() || null,
        storagePath: input.storagePath?.trim() ?? "",
        updatedAt: now
      };

      await db.insert(skills).values({
        ...skill,
        files: JSON.stringify(skill.files)
      }).run();

      return skill;
    },

    async deleteSkill(id) {
      const row = await db
        .select()
        .from(skills)
        .where(eq(skills.id, id))
        .get();

      if (!row) {
        throw new Error(`Skill not found: ${id}`);
      }

      await db.delete(skills).where(eq(skills.id, id)).run();
    },

    async listSkills(projectId) {
      const query = db
        .select()
        .from(skills)
        .orderBy(asc(skills.createdAt));
      const normalizedProjectId =
        typeof projectId === "string" ? projectId.trim() : projectId;
      const rows =
        normalizedProjectId === undefined
          ? await query
          : normalizedProjectId
            ? await query.where(
                or(
                  isNull(skills.projectId),
                  eq(skills.projectId, normalizedProjectId)
                )
              )
            : await query.where(isNull(skills.projectId));

      return rows.map(toSkill);
    },

    async updateSkill(id, input) {
      const current = await db
        .select()
        .from(skills)
        .where(eq(skills.id, id))
        .get();

      if (!current) {
        throw new Error(`Skill not found: ${id}`);
      }

      const body = input.body.trim();
      const name = input.name?.trim() || current.name;
      const ref = input.ref?.trim() || current.ref;

      if (!body) {
        throw new Error("Skill body is required");
      }
      if (!name) {
        throw new Error("Skill name is required");
      }
      if (!ref) {
        throw new Error("Skill ref is required");
      }

      const updatedSkill: Skill = {
        body,
        createdAt: current.createdAt,
        description: input.description?.trim() ?? current.description,
        files: input.files ?? parseJsonArray(current.files).map((file) => ({
          content: typeof file.content === "string" ? file.content : "",
          path: typeof file.path === "string" ? file.path : "SKILL.md"
        })),
        id: current.id,
        name,
        projectId: current.projectId,
        ref,
        sourceUrl:
          input.sourceUrl === undefined
            ? current.sourceUrl
            : input.sourceUrl?.trim() || null,
        storagePath: input.storagePath?.trim() ?? current.storagePath,
        updatedAt: nextTimestamp(current.updatedAt)
      };

      await db
        .update(skills)
        .set({
          body: updatedSkill.body,
          description: updatedSkill.description,
          files: JSON.stringify(updatedSkill.files),
          name: updatedSkill.name,
          ref: updatedSkill.ref,
          sourceUrl: updatedSkill.sourceUrl,
          storagePath: updatedSkill.storagePath,
          updatedAt: updatedSkill.updatedAt
        })
        .where(eq(skills.id, id))
        .run();

      return updatedSkill;
    }
  };
}
