import type Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { taskNumberAllocator } from "../short-ids.js";
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { initializeSqliteSchema } from "../migrations/sqlite.js";
import { nextTimestamp } from "../timestamp.js";
import { normalizeExecutorType } from "../mappers/values.js";
import {
  normalizeTaskCollaborators,
  parseTaskCollaborators,
  resolveCollaborationMode,
  toTask
} from "../mappers/task-record.js";
import { deliveryDecisions, nodeRuns, requirements, taskImages, tasks, workflowRuns } from "../schema/index.js";
import type { TaskCollaborationMode } from "../domain.js";
import type {
  CreateTasksFromDecompositionResultInput,
  Task,
  TaskCollaborator,
  TaskRepository
} from "../contracts.js";
import { normalizeDecompositionItems, toRequirement } from "../mappers/requirement-record.js";

export class TaskGenerationConflictError extends Error {
  constructor() {
    super("Requirement already has generated tasks");
  }
}

export function createTaskRepository(sqlite: Database.Database): TaskRepository {
  const db = drizzle(sqlite);
  initializeSqliteSchema(db, sqlite);

  function insertTasks(input: CreateTasksFromDecompositionResultInput) {
    const now = new Date().toISOString();
    const normalizedItems = normalizeDecompositionItems(input.items);
    const taskIdsByItemId = new Map(
      normalizedItems.map((item) => [item.id, `tsk_${randomUUID()}`])
    );
    const allocate = taskNumberAllocator(sqlite);
    const createdTasks = normalizedItems.map((item) => ({
      taskNumber: allocate(now),
      id: taskIdsByItemId.get(item.id)!,
      projectId: input.projectId,
      requirementId: input.requirementId,
      sourceItemId: item.id,
      title: item.title,
      body: item.body,
      dependsOn: item.dependsOn.map((dependency) => taskIdsByItemId.get(dependency)!),
      orderOnly: item.orderOnly?.filter(id => item.dependsOn.includes(id)).map(id => taskIdsByItemId.get(id)!) ?? [],
      localCliPreset: null,
      executorLabel: item.executorLabel,
      executorType: item.executorType,
      collaborationMode: "single" as const,
      collaborators: [] as TaskCollaborator[],
      verifyCommands: [] as string[],
      mode: "workflow" as const,
      status: "init" as const,
      deletedAt: null,
      createdAt: now,
      updatedAt: now
    }));

    if (createdTasks.length > 0) {
      db
        .insert(tasks)
        .values(
          createdTasks.map((task) => ({
            ...task,
            collaborationMode: "single",
            collaboratorsJson: "[]",
            dependsOn: JSON.stringify(task.dependsOn),
            orderOnly: JSON.stringify(task.orderOnly ?? []),
            verifyCommands: "[]"
          }))
        )
        .run();
    }

    return createdTasks;
  }

  const activeTasks = (projectId?: string) =>
    and(isNull(tasks.deletedAt), projectId === undefined ? undefined : eq(tasks.projectId, projectId));
  const deletedDirectTasks = (projectId: string) =>
    and(eq(tasks.projectId, projectId), eq(tasks.mode, "direct"), isNotNull(tasks.deletedAt));

  return {
    async saveImage(projectId, mediaType, data) {
      const id = randomUUID();
      db.insert(taskImages).values({ id, projectId, mediaType, data }).run();
      return id;
    },
    async getImage(projectId, id) {
      return db.select({ mediaType: taskImages.mediaType, data: taskImages.data }).from(taskImages)
        .where(and(eq(taskImages.id, id), eq(taskImages.projectId, projectId))).get();
    },
    async acceptDelivery({ requirementId, automatic, versions }) {
      return sqlite.transaction(() => {
        const row = db.select().from(requirements).where(eq(requirements.id, requirementId)).get();
        if (!row || row.deletedAt || row.status === "completed") return null;
        if (automatic && (row.workflowMode || !row.autoLoop || !["running", "waiting_human"].includes(row.loopStatus))) return null;
        const linked = db.select().from(tasks)
          .where(and(eq(tasks.requirementId, requirementId), isNull(tasks.deletedAt)))
          .orderBy(asc(tasks.createdAt)).all().map(toTask);
        if (!linked.length || (versions && versions.length !== linked.length)) return null;
        const ready = linked.filter(task => ["completed", "pending_acceptance"].includes(task.status));
        const closed = ready.length === linked.length;
        if (!automatic && !closed) return null;
        const evidence: typeof deliveryDecisions.$inferInsert.versions = [];
        for (const task of ready) {
          const run = db.select().from(workflowRuns).where(eq(workflowRuns.taskId, task.id))
            .orderBy(desc(workflowRuns.createdAt), sql`rowid DESC`).get();
          if (!run || run.status !== "succeeded" || task.execution?.pending.length) return null;
          if (versions && !versions.some(version => version.taskId === task.id &&
            version.updatedAt === task.updatedAt && version.runId === run.id)) return null;
          const nodes = db.select({ id: nodeRuns.id, updatedAt: nodeRuns.updatedAt, status: nodeRuns.status }).from(nodeRuns)
            .where(eq(nodeRuns.workflowRunId, run.id)).all();
          if (!nodes.length || nodes.some(node => node.status !== "succeeded")) return null;
          if (closed || task.status === "pending_acceptance") {
            evidence.push({ taskId: task.id, runId: run.id, updatedAt: task.updatedAt,
              nodes: nodes.map(({ id, updatedAt }) => ({ id, updatedAt })) });
          }
        }
        if (evidence.length) {
          db.insert(deliveryDecisions).values({
            id: randomUUID(), requirementId, automatic, acceptedAt: new Date().toISOString(), versions: evidence
          }).run();
        }
        for (const task of ready) {
          if (task.status === "completed") continue;
          task.status = "completed";
          task.updatedAt = nextTimestamp(task.updatedAt);
          db.update(tasks).set({ status: task.status, updatedAt: task.updatedAt })
            .where(eq(tasks.id, task.id)).run();
        }
        const updated = closed ? db.update(requirements).set({
          status: "completed", errorMessage: null, updatedAt: nextTimestamp(row.updatedAt),
          loopStatus: row.autoLoop || row.workflowMode ? "completed" : row.loopStatus
        }).where(eq(requirements.id, requirementId)).returning().get() : row;
        return { requirement: toRequirement(updated), tasks: linked, closed };
      }).immediate();
    },
    async createDirectTask(input) {
      const now = new Date().toISOString();
      const title = input.title.trim();
      const body = input.body.trim();

      if (!title) {
        throw new Error("Task title is required");
      }
      if (!body) {
        throw new Error("Task description is required");
      }

      const id = `tsk_${randomUUID()}`;
      const verifyCommands = (input.verifyCommands ?? [])
        .map((cmd) => cmd.trim())
        .filter(Boolean);
      const collaborators = normalizeTaskCollaborators(input.collaborators ?? []);
      const collaborationMode = resolveCollaborationMode(
        input.collaborationMode,
        collaborators.length
      );
      const task: Task = {
        body,
        collaborationMode,
        collaborators,
        createdAt: now,
        deletedAt: null,
        dependsOn: [],
        executorLabel: input.executorLabel.trim() || "Local CLI",
        executorType: input.executorType,
        id,
        localCliPreset:
          input.executorType === "local-cli"
            ? input.localCliPreset?.trim() || null
            : null,
        execution: input.execution,
        mode: "direct",
        projectId: input.projectId?.trim() || null,
        requirementId: `direct:${input.projectId?.trim() || "global"}`,
        sourceItemId: id,
        status: "init",
        title,
        updatedAt: now,
        verifyCommands
      };

      sqlite.transaction(() => {
        task.taskNumber = taskNumberAllocator(sqlite)(now);
        db.insert(tasks).values({
          ...task,
          collaborationMode,
          collaboratorsJson: JSON.stringify(collaborators),
          dependsOn: "[]",
          orderOnly: "[]",
          localCliPreset: task.localCliPreset ?? null,
          mode: "direct",
          executionJson: JSON.stringify(task.execution ?? null),
          verifyCommands: JSON.stringify(verifyCommands)
        }).run();
      }).immediate();

      return task;
    },

    async createTasksFromDecompositionResult(input) {
      return sqlite.transaction(() => insertTasks(input)).immediate();
    },

    async generateTasks(input) {
      return sqlite.transaction(() => {
        const existing = db.select({ id: tasks.id }).from(tasks)
          .where(and(eq(tasks.requirementId, input.requirementId), isNull(tasks.deletedAt)))
          .get();
        if (existing) {
          throw new TaskGenerationConflictError();
        }

        const row = db.select().from(requirements)
          .where(eq(requirements.id, input.requirementId)).get();
        if (row?.deletedAt || (!row && !sqlite.memory)) {
          throw new Error(`Requirement not found: ${input.requirementId}`);
        }

        const generated = insertTasks(input);
        if (!row) {
          // Standalone in-memory repositories can use separate connections.
          return { tasks: generated, requirement: null };
        }
        const updated = db.update(requirements)
          .set({ status: "tasks_generated", errorMessage: null, updatedAt: nextTimestamp(row.updatedAt) })
          .where(eq(requirements.id, input.requirementId)).returning().get();
        return { tasks: generated, requirement: toRequirement(updated) };
      }).immediate();
    },

    async listDeletedDirectTasks(projectId) {
      return db.select().from(tasks).where(deletedDirectTasks(projectId))
        .orderBy(desc(tasks.deletedAt)).all().map(toTask);
    },

    async restoreDirectTask(projectId, id) {
      return sqlite.transaction(() => {
        const filter = and(deletedDirectTasks(projectId), eq(tasks.id, id));
        const previous = db.select({ updatedAt: tasks.updatedAt }).from(tasks).where(filter).get();
        if (!previous) return null;
        const row = db.update(tasks)
          .set({ deletedAt: null, updatedAt: nextTimestamp(previous.updatedAt) })
          .where(filter).returning().get();
        return row ? toTask(row) : null;
      }).immediate();
    },

    async deleteTask(id) {
      const row = await db
        .select()
        .from(tasks)
        .where(and(eq(tasks.id, id), isNull(tasks.deletedAt)))
        .get();

      if (!row) {
        throw new Error(`Task not found: ${id}`);
      }

      const deletedAt = nextTimestamp(row.updatedAt);

      await db
        .update(tasks)
        .set({
          deletedAt,
          updatedAt: deletedAt
        })
        .where(eq(tasks.id, id))
        .run();
    },

    async deleteTasksForRequirement(requirementId) {
      const deletedAt = new Date().toISOString();

      await db
        .update(tasks)
        .set({
          deletedAt,
          updatedAt: deletedAt
        })
        .where(and(eq(tasks.requirementId, requirementId), isNull(tasks.deletedAt)))
        .run();
    },

    async getTask(id) {
      const row = await db
        .select()
        .from(tasks)
        .where(and(eq(tasks.id, id), isNull(tasks.deletedAt)))
        .get();

      return row ? toTask(row) : null;
    },

    async listTasksById(ids) {
      return db.select().from(tasks)
        .where(and(activeTasks(), inArray(tasks.id, ids))).all().map(toTask);
    },

    async listTaskIds(projectId) {
      return db.select({ id: tasks.id }).from(tasks).where(activeTasks(projectId))
        .all().map((row) => row.id);
    },

    async listTasksForRequirement(requirementId) {
      return db.select().from(tasks)
        .where(and(activeTasks(), eq(tasks.requirementId, requirementId)))
        .orderBy(asc(tasks.createdAt)).all().map(toTask);
    },

    async listTasks(projectId) {
      const rows = await db
        .select()
        .from(tasks)
        .where(activeTasks(projectId))
        .orderBy(asc(tasks.createdAt));

      return rows.map(toTask);
    },

    async updateTask(input) {
      const row = await db
        .select()
        .from(tasks)
        .where(and(eq(tasks.id, input.id), isNull(tasks.deletedAt)))
        .get();

      if (!row) {
        throw new Error(`Task not found: ${input.id}`);
      }

      const updatedAt = nextTimestamp(row.updatedAt);
      const executorType =
        input.executorType ??
        normalizeExecutorType(row.executorType, row.localCliPreset);
      const nextCollaborators =
        input.collaborators === undefined
          ? parseTaskCollaborators(row.collaboratorsJson)
          : normalizeTaskCollaborators(input.collaborators);
      const nextCollaborationMode = resolveCollaborationMode(
        input.collaborationMode ??
          (row.collaborationMode as TaskCollaborationMode | undefined),
        nextCollaborators.length
      );
      const updated = {
        ...row,
        body: input.body === undefined ? row.body : input.body.trim(),
        collaborationMode: nextCollaborationMode,
        collaboratorsJson: JSON.stringify(nextCollaborators),
        executorLabel:
          input.executorLabel === undefined
            ? row.executorLabel
            : input.executorLabel.trim(),
        executorType,
        localCliPreset:
          executorType === "local-cli"
            ? input.localCliPreset === undefined
              ? row.localCliPreset
              : input.localCliPreset?.trim() || null
            : null,
        title: input.title === undefined ? row.title : input.title.trim(),
        updatedAt,
        executionJson: input.execution ? JSON.stringify(input.execution) : row.executionJson,
        verifyCommands:
          input.verifyCommands === undefined
            ? row.verifyCommands
            : JSON.stringify(
                input.verifyCommands.map((cmd) => cmd.trim()).filter(Boolean)
              )
      };

      await db
        .update(tasks)
        .set({
          body: updated.body,
          collaborationMode: updated.collaborationMode,
          collaboratorsJson: updated.collaboratorsJson,
          executorLabel: updated.executorLabel,
          executorType: updated.executorType,
          localCliPreset: updated.localCliPreset,
          title: updated.title,
          updatedAt,
          executionJson: updated.executionJson,
          verifyCommands: updated.verifyCommands
        })
        .where(eq(tasks.id, input.id))
        .run();

      return toTask(updated);
    },

    async updateTaskStatus(input) {
      const row = db
        .select()
        .from(tasks)
        .where(and(eq(tasks.id, input.id), isNull(tasks.deletedAt)))
        .get();

      if (!row) {
        throw new Error(`Task not found: ${input.id}`);
      }

      const updatedAt = nextTimestamp(row.updatedAt);
      const execution = input.reviewedTree ? toTask(row).execution : undefined;
      const updated = db
        .update(tasks)
        .set({
          status: input.status,
          executionJson: execution ? JSON.stringify({ ...execution, verifiedTree: input.reviewedTree }) : undefined,
          updatedAt
        })
        .where(and(eq(tasks.id, input.id), isNull(tasks.deletedAt),
          input.expectedUpdatedAt ? eq(tasks.updatedAt, input.expectedUpdatedAt) : undefined))
        .returning()
        .get();

      if (!updated) throw new Error("Task changed. Refresh before acceptance.");
      return toTask(updated);
    }
  };
}
