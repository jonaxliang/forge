import type Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { initializeSqliteSchema } from "../migrations/sqlite.js";
import { nextTimestamp } from "../timestamp.js";
import {
  projectPublishers,
  projectTriggers,
  type ProjectPublisherRow,
  type ProjectTriggerRow
} from "../schema/index.js";
import type {
  ProjectPublisher,
  ProjectTrigger,
  PublisherRepository,
  TriggerRepository
} from "../contracts.js";
import { toProjectTrigger, toProjectPublisher } from "../mappers/integration-record.js";

export function createTriggerRepository(sqlite: Database.Database): TriggerRepository {
  const db = drizzle(sqlite);
  initializeSqliteSchema(db, sqlite);

  return {
    async createTrigger(input) {
      const now = new Date().toISOString();
      const trigger: ProjectTrigger = {
        id: `trg_${randomUUID()}`,
        projectId: input.projectId.trim(),
        name: input.name.trim(),
        kind: input.kind,
        enabled: input.enabled ?? true,
        secret: input.secret?.trim() || `ftrg_${randomUUID().replaceAll("-", "")}`,
        cronExpression: input.cronExpression?.trim() || null,
        workflowFileId: input.workflowFileId.trim(),
        requirementTitleTemplate:
          input.requirementTitleTemplate?.trim() || "{{title}}",
        requirementBodyTemplate:
          input.requirementBodyTemplate?.trim() || "{{body}}",
        autoLoop: input.autoLoop ?? true,
        lastTriggeredAt: null,
        createdAt: now,
        updatedAt: now
      };

      await db
        .insert(projectTriggers)
        .values({
          ...trigger,
          autoLoop: trigger.autoLoop ? 1 : 0,
          enabled: trigger.enabled ? 1 : 0
        })
        .run();

      return trigger;
    },

    async deleteTrigger(id) {
      const result = await db
        .delete(projectTriggers)
        .where(eq(projectTriggers.id, id))
        .run();

      if (result.changes === 0) {
        throw new Error(`Trigger not found: ${id}`);
      }
    },

    async getTrigger(id) {
      const row = await db
        .select()
        .from(projectTriggers)
        .where(eq(projectTriggers.id, id))
        .get();

      return row ? toProjectTrigger(row) : null;
    },

    async listTriggers(projectId) {
      const query = db.select().from(projectTriggers);
      const rows = projectId
        ? await query
            .where(eq(projectTriggers.projectId, projectId))
            .orderBy(asc(projectTriggers.createdAt))
        : await query.orderBy(asc(projectTriggers.createdAt));

      return rows.map(toProjectTrigger);
    },

    async markTriggerFired(id, triggeredAt = new Date().toISOString()) {
      const row = await db
        .select()
        .from(projectTriggers)
        .where(eq(projectTriggers.id, id))
        .get();

      if (!row) {
        throw new Error(`Trigger not found: ${id}`);
      }

      const updatedAt = nextTimestamp(row.updatedAt);

      await db
        .update(projectTriggers)
        .set({
          lastTriggeredAt: triggeredAt,
          updatedAt
        })
        .where(eq(projectTriggers.id, id))
        .run();

      return toProjectTrigger({
        ...row,
        lastTriggeredAt: triggeredAt,
        updatedAt
      });
    },

    async updateTrigger(input) {
      const row = await db
        .select()
        .from(projectTriggers)
        .where(eq(projectTriggers.id, input.id))
        .get();

      if (!row) {
        throw new Error(`Trigger not found: ${input.id}`);
      }

      const updatedAt = nextTimestamp(row.updatedAt);
      const updated: ProjectTriggerRow = {
        ...row,
        autoLoop:
          input.autoLoop === undefined ? row.autoLoop : input.autoLoop ? 1 : 0,
        cronExpression:
          input.cronExpression === undefined
            ? row.cronExpression
            : input.cronExpression?.trim() || null,
        enabled: input.enabled === undefined ? row.enabled : input.enabled ? 1 : 0,
        name: input.name === undefined ? row.name : input.name.trim(),
        requirementBodyTemplate:
          input.requirementBodyTemplate === undefined
            ? row.requirementBodyTemplate
            : input.requirementBodyTemplate.trim(),
        requirementTitleTemplate:
          input.requirementTitleTemplate === undefined
            ? row.requirementTitleTemplate
            : input.requirementTitleTemplate.trim(),
        secret:
          input.secret === undefined ? row.secret : input.secret.trim() || row.secret,
        updatedAt,
        workflowFileId:
          input.workflowFileId === undefined
            ? row.workflowFileId
            : input.workflowFileId.trim()
      };

      await db
        .update(projectTriggers)
        .set(updated)
        .where(eq(projectTriggers.id, input.id))
        .run();

      return toProjectTrigger(updated);
    }
  };
}

export function createPublisherRepository(
  sqlite: Database.Database
): PublisherRepository {
  const db = drizzle(sqlite);
  initializeSqliteSchema(db, sqlite);

  return {
    async createPublisher(input) {
      const now = new Date().toISOString();
      const publisher: ProjectPublisher = {
        id: `pub_${randomUUID()}`,
        projectId: input.projectId.trim(),
        name: input.name.trim(),
        kind: input.kind,
        enabled: input.enabled ?? true,
        events: [...input.events],
        config: { ...input.config },
        lastPublishedAt: null,
        lastResult: null,
        lastError: null,
        createdAt: now,
        updatedAt: now
      };

      await db
        .insert(projectPublishers)
        .values({
          ...publisher,
          config: JSON.stringify(publisher.config),
          enabled: publisher.enabled ? 1 : 0,
          events: JSON.stringify(publisher.events)
        })
        .run();

      return publisher;
    },

    async deletePublisher(id) {
      const result = await db
        .delete(projectPublishers)
        .where(eq(projectPublishers.id, id))
        .run();

      if (result.changes === 0) {
        throw new Error(`Publisher not found: ${id}`);
      }
    },

    async getPublisher(id) {
      const row = await db
        .select()
        .from(projectPublishers)
        .where(eq(projectPublishers.id, id))
        .get();

      return row ? toProjectPublisher(row) : null;
    },

    async listPublishers(projectId) {
      const query = db.select().from(projectPublishers);
      const rows = projectId
        ? await query
            .where(eq(projectPublishers.projectId, projectId))
            .orderBy(asc(projectPublishers.createdAt))
        : await query.orderBy(asc(projectPublishers.createdAt));

      return rows.map(toProjectPublisher);
    },

    async recordPublishResult(input) {
      const row = await db
        .select()
        .from(projectPublishers)
        .where(eq(projectPublishers.id, input.id))
        .get();

      if (!row) {
        throw new Error(`Publisher not found: ${input.id}`);
      }

      const publishedAt = input.publishedAt ?? new Date().toISOString();
      const updatedAt = nextTimestamp(row.updatedAt);
      const updated: ProjectPublisherRow = {
        ...row,
        lastError: input.lastError ?? null,
        lastPublishedAt: publishedAt,
        lastResult: input.lastResult ?? null,
        updatedAt
      };

      await db
        .update(projectPublishers)
        .set({
          lastError: updated.lastError,
          lastPublishedAt: updated.lastPublishedAt,
          lastResult: updated.lastResult,
          updatedAt
        })
        .where(eq(projectPublishers.id, input.id))
        .run();

      return toProjectPublisher(updated);
    },

    async updatePublisher(input) {
      const row = await db
        .select()
        .from(projectPublishers)
        .where(eq(projectPublishers.id, input.id))
        .get();

      if (!row) {
        throw new Error(`Publisher not found: ${input.id}`);
      }

      const updatedAt = nextTimestamp(row.updatedAt);
      const existing = toProjectPublisher(row);
      const updated: ProjectPublisherRow = {
        ...row,
        config: JSON.stringify(
          input.config === undefined ? existing.config : input.config
        ),
        enabled: input.enabled === undefined ? row.enabled : input.enabled ? 1 : 0,
        events: JSON.stringify(
          input.events === undefined ? existing.events : input.events
        ),
        name: input.name === undefined ? row.name : input.name.trim(),
        updatedAt
      };

      await db
        .update(projectPublishers)
        .set(updated)
        .where(eq(projectPublishers.id, input.id))
        .run();

      return toProjectPublisher(updated);
    }
  };
}
