import type Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull } from "drizzle-orm";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { initializeSqliteSchema } from "../migrations/sqlite.js";
import { nextTimestamp } from "../timestamp.js";
import { requirements, decompositionResults, tasks } from "../schema/index.js";
import type {
  DecompositionResult,
  DecompositionResultRepository,
  Requirement,
  RequirementRepository
} from "../contracts.js";
import {
  normalizeDecompositionItems,
  serializeRequirementWorkspace,
  toRequirement,
  toDecompositionResult
} from "../mappers/requirement-record.js";

export function createRequirementRepository(
  sqlite: Database.Database
): RequirementRepository {
  const db = drizzle(sqlite);
  initializeSqliteSchema(db, sqlite);

  return {
    async createRequirement(input) {
      const now = new Date().toISOString();
      const projectId = input.projectId?.trim() || null;
      const title = input.title.trim();
      const existing = await findActiveRequirementByProjectAndTitle(
        db,
        projectId,
        title
      );

      if (existing) {
        throw new Error(`Requirement already exists: ${title}`);
      }

      const workspaceJson = serializeRequirementWorkspace({
        isolated: input.isolated,
        workspace: input.workspace
      });
      const requirement: Requirement = {
        id: `req_${randomUUID()}`,
        projectId,
        title,
        body: input.body.trim(),
        ...(input.workflowMode ? { workflowMode: input.workflowMode } : {}),
        ...(input.isolated || input.workspace ? { isolated: true } : {}),
        ...(input.workspace ? { workspace: input.workspace } : {}),
        workflowFileId: input.workflowFileId,
        status: "init",
        autoLoop: Boolean(input.autoLoop),
        loopStatus: "idle",
        triggerSource: input.triggerSource?.trim() || null,
        externalRef: input.externalRef?.trim() || null,
        errorMessage: null,
        deletedAt: null,
        createdAt: now,
        updatedAt: now
      };

      await db
        .insert(requirements)
        .values({
          ...requirement,
          autoLoop: requirement.autoLoop ? 1 : 0,
          workspaceJson
        })
        .run();

      return requirement;
    },

    async deleteRequirement(id) {
      return sqlite.transaction(() => {
        const row = db.select().from(requirements)
          .where(and(eq(requirements.id, id), isNull(requirements.deletedAt))).get();
        if (!row) throw new Error(`Requirement not found: ${id}`);
        const linked = eq(tasks.requirementId, id);
        const active = and(linked, isNull(tasks.deletedAt));
        if (row.status === "decomposing" || row.loopStatus === "running" ||
            row.loopStatus === "waiting_human" ||
            db.select({ id: tasks.id }).from(tasks).where(and(active, eq(tasks.status, "running"))).get()) {
          throw new Error("Stop Auto-Loop and wait for running work to finish before deleting.");
        }
        // A shared timestamp identifies this deletion, even after a reset in the same millisecond.
        const latest = db.select({ time: tasks.updatedAt }).from(tasks)
          .where(linked).orderBy(desc(tasks.updatedAt)).get();
        const deletedAt = nextTimestamp(latest && latest.time > row.updatedAt ? latest.time : row.updatedAt);
        db.update(requirements).set({ deletedAt, updatedAt: deletedAt })
          .where(eq(requirements.id, id)).run();
        return db.update(tasks).set({ deletedAt, updatedAt: deletedAt }).where(active)
          .returning({ id: tasks.id }).all().map(task => task.id);
      }).immediate();
    },

    async listDeletedRequirements(projectId) {
      return db.select().from(requirements)
        .where(and(eq(requirements.projectId, projectId), isNotNull(requirements.deletedAt)))
        .orderBy(desc(requirements.deletedAt)).all().map(toRequirement);
    },

    async restoreRequirement(projectId, id) {
      return sqlite.transaction(() => {
        const scoped = eq(requirements.projectId, projectId);
        const row = db.select().from(requirements).where(and(scoped, eq(requirements.id, id))).get();
        if (!row?.deletedAt) return null;
        if (db.select({ id: requirements.id }).from(requirements)
          .where(and(scoped, eq(requirements.title, row.title), isNull(requirements.deletedAt))).get()) {
          throw new Error(`Requirement already exists: ${row.title}`);
        }
        const changes = { deletedAt: null, updatedAt: nextTimestamp(row.updatedAt) };
        // Older versions hid generated tasks in a second write after deleting the requirement.
        const batch = row.status === "tasks_generated" || row.status === "completed"
          ? gte(tasks.deletedAt, row.deletedAt) : eq(tasks.deletedAt, row.deletedAt);
        db.update(tasks).set(changes).where(and(eq(tasks.requirementId, id), batch)).run();
        const restored = db.update(requirements).set({
          ...changes,
          ...((row.autoLoop || row.workflowMode) && row.loopStatus !== "completed" ? { autoLoop: 0, loopStatus: "stopped" as const } : {})
        })
          .where(eq(requirements.id, id)).returning().get();
        return toRequirement(restored!);
      }).immediate();
    },

    async getRequirement(id) {
      const row = db.select().from(requirements)
        .where(and(eq(requirements.id, id), isNull(requirements.deletedAt))).get();
      return row ? toRequirement(row) : null;
    },

    async listRequirements(projectId) {
      const rows = await db
        .select()
        .from(requirements)
        .where(and(isNull(requirements.deletedAt),
          projectId === undefined ? undefined : eq(requirements.projectId, projectId)))
        .orderBy(asc(requirements.createdAt));

      return rows.map(toRequirement);
    },

    async updateRequirement(input) {
      const title = input.title.trim();
      const body = input.body.trim();

      if (!title) {
        throw new Error("Requirement title is required");
      }
      if (!body) {
        throw new Error("Requirement body is required");
      }

      const row = await db
        .select()
        .from(requirements)
        .where(and(eq(requirements.id, input.id), isNull(requirements.deletedAt)))
        .get();

      if (!row) {
        throw new Error(`Requirement not found: ${input.id}`);
      }

      const existing = await findActiveRequirementByProjectAndTitle(
        db,
        row.projectId,
        title
      );

      if (existing && existing.id !== input.id) {
        throw new Error(`Requirement already exists: ${title}`);
      }

      const updatedAt = nextTimestamp(row.updatedAt);

      await db
        .update(requirements)
        .set({
          body,
          title,
          updatedAt
        })
        .where(eq(requirements.id, input.id))
        .run();

      return toRequirement({
        ...row,
        body,
        title,
        updatedAt
      });
    },

    async updateRequirementStatus(input) {
      const row = await db
        .select()
        .from(requirements)
        .where(and(eq(requirements.id, input.id), isNull(requirements.deletedAt)))
        .get();

      if (!row) {
        throw new Error(`Requirement not found: ${input.id}`);
      }

      const updatedAt = nextTimestamp(row.updatedAt);
      const updated = {
        ...row,
        workflowFileId: input.workflowFileId ?? row.workflowFileId,
        status: input.status,
        errorMessage: input.errorMessage ?? null,
        updatedAt
      };

      await db
        .update(requirements)
        .set({
          errorMessage: updated.errorMessage,
          workflowFileId: input.workflowFileId,
          status: updated.status,
          updatedAt
        })
        .where(eq(requirements.id, input.id))
        .run();

      return toRequirement(updated);
    },

    async updateRequirementLoop(input) {
      const row = await db
        .select()
        .from(requirements)
        .where(and(eq(requirements.id, input.id), isNull(requirements.deletedAt)))
        .get();

      if (!row) {
        throw new Error(`Requirement not found: ${input.id}`);
      }

      const updatedAt = nextTimestamp(row.updatedAt);
      const updated = {
        ...row,
        autoLoop:
          input.autoLoop === undefined ? row.autoLoop : input.autoLoop ? 1 : 0,
        loopStatus: input.loopStatus ?? row.loopStatus,
        updatedAt
      };

      await db
        .update(requirements)
        .set({
          autoLoop: updated.autoLoop,
          loopStatus: updated.loopStatus,
          updatedAt
        })
        .where(eq(requirements.id, input.id))
        .run();

      return toRequirement(updated);
    },

    async updateRequirementWorkspace(input) {
      const row = await db
        .select()
        .from(requirements)
        .where(and(eq(requirements.id, input.id), isNull(requirements.deletedAt)))
        .get();

      if (!row) {
        throw new Error(`Requirement not found: ${input.id}`);
      }

      const current = toRequirement(row);
      const nextWorkspace = input.workspace === undefined ? current.workspace : (input.workspace ?? undefined);
      const nextIsolated = input.isolated === undefined ? Boolean(current.isolated || nextWorkspace) : input.isolated;
      const workspaceJson = serializeRequirementWorkspace({
        isolated: nextIsolated,
        workspace: nextWorkspace
      });
      const updatedAt = nextTimestamp(row.updatedAt);
      const updated = {
        ...row,
        workspaceJson,
        updatedAt
      };

      await db
        .update(requirements)
        .set({
          workspaceJson,
          updatedAt
        })
        .where(eq(requirements.id, input.id))
        .run();

      return toRequirement(updated);
    }
  };
}

async function findActiveRequirementByProjectAndTitle(
  db: BetterSQLite3Database,
  projectId: string | null,
  title: string
) {
  return db
    .select()
    .from(requirements)
    .where(
      and(
        projectId === null
          ? isNull(requirements.projectId)
          : eq(requirements.projectId, projectId),
        eq(requirements.title, title),
        isNull(requirements.deletedAt)
      )
    )
    .get();
}

export function createDecompositionResultRepository(
  sqlite: Database.Database
): DecompositionResultRepository {
  const db = drizzle(sqlite);
  initializeSqliteSchema(db, sqlite);

  return {
    async listDecompositionResults(requirementIds) {
      return db.select().from(decompositionResults)
        .where(inArray(decompositionResults.requirementId, requirementIds))
        .all().map(toDecompositionResult);
    },

    async deleteDecompositionResultForRequirement(requirementId) {
      await db
        .delete(decompositionResults)
        .where(eq(decompositionResults.requirementId, requirementId))
        .run();
    },

    async getDecompositionResult(id) {
      const row = await db
        .select()
        .from(decompositionResults)
        .where(eq(decompositionResults.id, id))
        .get();

      return row ? toDecompositionResult(row) : null;
    },

    async getDecompositionResultForRequirement(requirementId) {
      const row = await db
        .select()
        .from(decompositionResults)
        .where(eq(decompositionResults.requirementId, requirementId))
        .get();

      return row ? toDecompositionResult(row) : null;
    },

    async saveDecompositionResult(input) {
      const existing = await db
        .select()
        .from(decompositionResults)
        .where(eq(decompositionResults.requirementId, input.requirementId))
        .get();

      if (existing) {
        return this.updateDecompositionResult({
          id: existing.id,
          items: input.items,
          summary: input.summary
        });
      }

      const now = new Date().toISOString();
      const result: DecompositionResult = {
        id: `dcr_${randomUUID()}`,
        projectId: input.projectId?.trim() || null,
        requirementId: input.requirementId,
        summary: input.summary.trim(),
        items: normalizeDecompositionItems(input.items),
        createdAt: now,
        updatedAt: now
      };

      await db
        .insert(decompositionResults)
        .values({
          ...result,
          items: JSON.stringify(result.items)
        })
        .run();

      return result;
    },

    async updateDecompositionResult(input) {
      const row = await db
        .select()
        .from(decompositionResults)
        .where(eq(decompositionResults.id, input.id))
        .get();

      if (!row) {
        throw new Error(`Decomposition result not found: ${input.id}`);
      }

      const updated: DecompositionResult = {
        ...toDecompositionResult(row),
        summary: input.summary.trim(),
        items: normalizeDecompositionItems(input.items),
        updatedAt: nextTimestamp(row.updatedAt)
      };

      await db
        .update(decompositionResults)
        .set({
          items: JSON.stringify(updated.items),
          summary: updated.summary,
          updatedAt: updated.updatedAt
        })
        .where(eq(decompositionResults.id, input.id))
        .run();

      return updated;
    }
  };
}
