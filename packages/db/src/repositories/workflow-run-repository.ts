import type Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, getTableColumns, gte, inArray, isNotNull, isNull, max, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/better-sqlite3";
import type {
  CreateNodeRunInput, CreateWorkflowRunInput, WorkflowRunRepository, WorkflowRun, NodeRun
} from "../contracts.js";
import { executionSettings, workflowRuns, tasks, nodeRuns } from "../schema/index.js";
import { initializeSqliteSchema } from "../migrations/sqlite.js";
import { toTask } from "../mappers/task-record.js";
import { nextTimestamp } from "../timestamp.js";
import { toWorkflowRun, toNodeRun, type WorkflowRunRecord } from "../mappers/workflow-run-record.js";

const { directPlan, ...runFields } = getTableColumns(workflowRuns);
const runColumns = { ...runFields, hasDirectPlan: sql<number>`${directPlan} IS NOT NULL` };

const localCliPresetNames: Record<string, string> = {
  claude: "Claude Code",
  codex: "Codex CLI",
  opencode: "OpenCode",
  agy: "Antigravity CLI",
  gemini: "Gemini CLI",
  cursor: "Cursor Agent",
  dsh: "DeepSeek Harness (dsh)",
  pi: "Pi Coding Agent",
  trae: "TRAE CLI",
  copilot: "GitHub Copilot CLI",
  custom: "Custom Local CLI"
};

type StoredModelConfig = {
  id?: string;
  kind?: string;
  name?: string;
  localCliModel?: string;
  modelName?: string;
  localCliPreset?: string;
};

function cleanExecutorModelLabel(label?: string | null, preset?: string | null): string | undefined {
  const presetKey = preset?.trim().toLowerCase() ?? "";
  const presetName = localCliPresetNames[presetKey];
  const cleaned = label?.replace(/^(?:Local CLI|Model API)\s*·\s*/i, "").trim() ?? "";
  if (!cleaned || /^(?:local cli|model api|cli|api)$/i.test(cleaned)) {
    return presetName || presetKey || undefined;
  }
  if (presetName && cleaned.toLowerCase() === presetKey) {
    return presetName;
  }
  return cleaned;
}

function assignmentUsageModel(
  raw: unknown,
  configsById: Map<string, StoredModelConfig>
): string | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const item = raw as Record<string, unknown>;
  if (typeof item.model === "string" && item.model.trim()) return item.model.trim();
  const cfg = typeof item.modelConfigId === "string" ? configsById.get(item.modelConfigId) : undefined;
  if (cfg?.kind === "local-cli" && typeof cfg.localCliModel === "string" && cfg.localCliModel.trim()) {
    return cfg.localCliModel.trim();
  }
  if (cfg?.kind === "model-api" && typeof cfg.modelName === "string" && cfg.modelName.trim()) {
    return cfg.modelName.trim();
  }
  const preset = typeof item.localCliPreset === "string" ? item.localCliPreset : cfg?.localCliPreset;
  const label = typeof item.executorLabel === "string" ? item.executorLabel : cfg?.name;
  return cleanExecutorModelLabel(label, preset);
}

function matchesTraceTitle(raw: unknown, title: string): boolean {
  if (!raw || typeof raw !== "object" || !title) return false;
  const item = raw as Record<string, unknown>;
  const parts = title.split(" · ").map(part => part.trim()).filter(Boolean);
  const model = typeof item.model === "string" ? item.model.trim() : "";
  if (model && parts.includes(model)) return true;
  const label = typeof item.executorLabel === "string" ? item.executorLabel.trim() : "";
  if (!label) return false;
  const stripped = label.replace(/^(?:Local CLI|Model API)\s*·\s*/i, "").trim();
  return title.includes(label) || (Boolean(stripped) && parts.includes(stripped));
}

export function createWorkflowRunRepository(
  sqlite: Database.Database
): WorkflowRunRepository {
  const db = drizzle(sqlite);
  initializeSqliteSchema(db, sqlite);

  function withNodes(rows: WorkflowRunRecord[]) {
    if (!rows.length) return [];
    const grouped = new Map<string, NodeRun[]>();
    const ids = JSON.stringify(rows.map((row) => row.id));
    const nodes = db.select().from(nodeRuns)
      .where(sql`${nodeRuns.workflowRunId} IN (SELECT value FROM json_each(${ids}))`)
      .orderBy(asc(nodeRuns.sortOrder)).all();
    for (const row of nodes) {
      const list = grouped.get(row.workflowRunId) ?? [];
      list.push(toNodeRun(row));
      grouped.set(row.workflowRunId, list);
    }
    return rows.map((row) => ({
      workflowRun: toWorkflowRun(row),
      nodeRuns: grouped.get(row.id) ?? []
    }));
  }

  function insertWorkflowRun(input: CreateWorkflowRunInput) {
    const now = new Date().toISOString();
    const workflowRun: WorkflowRun = {
      id: `wfr_${randomUUID()}`,
      taskId: input.taskId,
      workflowFileId: input.workflowFileId,
      executorAssignments: input.executorAssignments ?? {},
      status: "running",
      createdAt: now,
      updatedAt: now
    };

    db
      .insert(workflowRuns)
      .values({
        ...workflowRun,
        directPlan: input.directPlan,
        executorAssignments: JSON.stringify(workflowRun.executorAssignments)
      })
      .run();

    return input.directPlan ? { ...workflowRun, hasDirectPlan: true } : workflowRun;
  }

  function insertNodeRun(input: CreateNodeRunInput) {
    const now = new Date().toISOString();
    const nodeRun: NodeRun = {
      id: `ndr_${randomUUID()}`,
      workflowRunId: input.workflowRunId,
      nodeId: input.nodeId,
      dependsOn: input.dependsOn,
      status: input.status,
      sortOrder: input.sortOrder,
      attemptCount: 0,
      output: null,
      trace: [],
      sessionId: null,
      verificationOutput: null,
      reviewFeedback: null,
      errorMessage: null,
      startedAt: null,
      finishedAt: null,
      createdAt: now,
      updatedAt: now
    };

    db
      .insert(nodeRuns)
      .values({
        id: nodeRun.id,
        workflowRunId: nodeRun.workflowRunId,
        nodeId: nodeRun.nodeId,
        dependsOn: JSON.stringify(nodeRun.dependsOn),
        status: nodeRun.status,
        sortOrder: nodeRun.sortOrder,
        attemptCount: nodeRun.attemptCount,
        output: nodeRun.output,
        traceJson: "[]",
        sessionId: null,
        verificationOutput: nodeRun.verificationOutput,
        reviewFeedback: nodeRun.reviewFeedback,
        errorMessage: nodeRun.errorMessage,
        startedAt: nodeRun.startedAt,
        finishedAt: nodeRun.finishedAt,
        createdAt: nodeRun.createdAt,
        updatedAt: nodeRun.updatedAt
      })
      .run();

    return nodeRun;
  }

  return {
    async getDirectPlan(id) {
      return db.select({ plan: workflowRuns.directPlan }).from(workflowRuns)
        .where(eq(workflowRuns.id, id)).get()?.plan ?? null;
    },

    async getWorkflowRun(id) {
      const row = db.select(runColumns).from(workflowRuns).where(eq(workflowRuns.id, id)).get();
      return row ? toWorkflowRun(row) : null;
    },

    async listWorkflowRunsWithNodes(taskId) {
      return sqlite.transaction(() => withNodes(db.select(runColumns).from(workflowRuns)
        .where(eq(workflowRuns.taskId, taskId))
        .orderBy(asc(workflowRuns.createdAt), sql`rowid`).all()))();
    },

    async listDeliveryMetrics(taskIds) {
      const result: Awaited<ReturnType<WorkflowRunRepository["listDeliveryMetrics"]>> = new Map();
      if (!taskIds.length) return result;
      const rows = db.select({
        taskId: workflowRuns.taskId, runId: workflowRuns.id, finished: workflowRuns.updatedAt,
        runStatus: workflowRuns.status, file: workflowRuns.workflowFileId,
        node: nodeRuns.nodeId, attempts: nodeRuns.attemptCount, trace: nodeRuns.traceJson
      }).from(workflowRuns).leftJoin(nodeRuns, eq(workflowRuns.id, nodeRuns.workflowRunId))
        .where(sql`${workflowRuns.taskId} IN (SELECT value FROM json_each(${JSON.stringify(taskIds)}))`)
        .orderBy(asc(workflowRuns.createdAt), sql`workflow_runs.rowid`).all();
      let previousRun: string | undefined;
      for (const row of rows) {
        const metrics = result.get(row.taskId) ?? {
          runs: 0, attempts: 0, retries: 0, lastFinishedAt: null, tokens: 0, costUsd: 0
        };
        result.set(row.taskId, metrics);
        if (previousRun !== row.runId) {
          previousRun = row.runId;
          metrics.runs++;
          metrics.lastFinishedAt = row.runStatus === "succeeded" ? row.finished : null;
        }
        if (!row.attempts || (row.file === "direct-task" && row.node === "merge")) continue;
        metrics.attempts += row.attempts;
        metrics.retries += row.attempts - 1;
        const seen = new Set<string>();
        const attempts = new Set<number>();
        try {
          const trace = JSON.parse(row.trace ?? "[]") as NodeRun["trace"];
          for (const item of trace ?? []) {
            if (item.kind !== "status" || seen.has(item.id)) continue;
            seen.add(item.id);
            const attempt = /^attempt:(\d+):/.exec(item.id);
            if (!attempt && !item.id.startsWith("review:")) continue;
            if (attempt) attempts.add(Number(attempt[1]));
            const { total, costUsd } = item.usage ?? {};
            metrics.tokens = metrics.tokens !== null && total !== undefined && Number.isSafeInteger(total) && total >= 0
              ? metrics.tokens + total : null;
            metrics.costUsd = metrics.costUsd !== null && costUsd !== undefined && Number.isFinite(costUsd) && costUsd >= 0
              ? metrics.costUsd + costUsd : null;
          }
        } catch {
          metrics.tokens = metrics.costUsd = null;
        }
        if (attempts.size < row.attempts) metrics.tokens = metrics.costUsd = null;
        // Manual retry resets the node retry budget but retains prior usage.
        const earlier = Math.max(0, attempts.size - row.attempts);
        metrics.attempts += earlier;
        metrics.retries += earlier;
      }
      return result;
    },
    async listNodeUsage(since) {
      const configsById = new Map<string, StoredModelConfig>();
      const settingsRow = db.select({ modelConfigsJson: executionSettings.modelConfigsJson })
        .from(executionSettings).get();
      if (settingsRow?.modelConfigsJson) {
        try {
          for (const item of JSON.parse(settingsRow.modelConfigsJson) as unknown[]) {
            if (item && typeof item === "object" && typeof (item as StoredModelConfig).id === "string") {
              configsById.set((item as StoredModelConfig).id!, item as StoredModelConfig);
            }
          }
        } catch {
          // Ignore malformed settings payloads.
        }
      }
      const rows = db.select({
        taskId: workflowRuns.taskId,
        nodeId: nodeRuns.nodeId,
        at: nodeRuns.finishedAt,
        trace: nodeRuns.traceJson,
        assignmentsJson: workflowRuns.executorAssignments,
        taskPreset: tasks.localCliPreset,
        taskLabel: tasks.executorLabel
      }).from(nodeRuns)
        .innerJoin(workflowRuns, eq(workflowRuns.id, nodeRuns.workflowRunId))
        .leftJoin(tasks, eq(tasks.id, workflowRuns.taskId))
        .where(and(gte(nodeRuns.finishedAt, since), isNotNull(nodeRuns.traceJson))).all();
      const result = [];
      for (const { taskId, nodeId, at, trace, assignmentsJson, taskPreset, taskLabel } of rows) {
        if (!at || !trace) continue;
        let assignments: Record<string, unknown> = {};
        if (assignmentsJson) {
          try {
            const parsed = JSON.parse(assignmentsJson) as unknown;
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
              assignments = parsed as Record<string, unknown>;
            }
          } catch {
            // Ignore unreadable assignments.
          }
        }
        try {
          const items = JSON.parse(trace) as NodeRun["trace"];
          const seen = new Set<string>();
          for (const entry of items ?? []) {
            if (entry?.kind !== "status" || seen.has(entry.id)) continue;
            let total = entry.usage?.total;
            // Older CLI and Model API runs only persisted the display title.
            if (total === undefined && entry.id === "usage" && typeof entry.title === "string") {
              const counts = entry.title.split(" · ").slice(1)
                .filter(part => /^(?:[↑↓] )?\d+$/.test(part));
              if (counts.length) total = counts.reduce((sum, part) => sum + Number(part.replace(/^[↑↓] /, "")), 0);
            }
            if (typeof total === "number" && Number.isSafeInteger(total) && total >= 0) {
              seen.add(entry.id);
              let model = typeof entry.usage?.model === "string" && entry.usage.model.trim()
                ? entry.usage.model.trim()
                : undefined;
              if (!model) {
                if (entry.id.startsWith("review:")) {
                  const attempt = Number(entry.id.split(":")[1]) || 1;
                  const candidates = attempt > 1
                    ? [assignments.failureReviewer, assignments.reviewer, assignments[nodeId]]
                    : [assignments.reviewer, assignments.failureReviewer, assignments[nodeId]];
                  const matched = candidates.find(candidate => matchesTraceTitle(candidate, entry.title));
                  model = assignmentUsageModel(matched, configsById);
                  if (!model) {
                    for (const candidate of candidates) {
                      model = assignmentUsageModel(candidate, configsById);
                      if (model) break;
                    }
                  }
                  if (!model && typeof entry.title === "string" && entry.title.startsWith("Review · ")) {
                    const parts = entry.title.split(" · ").slice(1);
                    if (parts.length > 1 && /^(?:low|medium|high|max|xhigh)$/i.test(parts.at(-1)!)) parts.pop();
                    const fromTitle = cleanExecutorModelLabel(parts.join(" · "));
                    if (fromTitle && !/^\d+$/.test(fromTitle)) model = fromTitle;
                  }
                } else {
                  const attemptMatch = /^attempt:(\d+):/.exec(entry.id);
                  const routing = attemptMatch
                    ? items?.find(item => item?.id === "routing:" + attemptMatch[1])
                    : undefined;
                  const routed = routing
                    ? Object.values(assignments).find(candidate => matchesTraceTitle(candidate, routing.title))
                    : undefined;
                  model = assignmentUsageModel(routed ?? assignments[nodeId], configsById);
                }
                if (!model && (taskPreset || (taskLabel && !taskLabel.includes(" + ")))) {
                  model = cleanExecutorModelLabel(
                    taskLabel && !taskLabel.includes(" + ") ? taskLabel : undefined,
                    taskPreset
                  );
                }
              }
              result.push({ taskId, at, total, model });
            }
          }
        } catch {
          // Ignore unreadable legacy traces.
        }
      }
      return result;
    },
    async listLatestWorkflowRuns(taskIds) {
      if (!taskIds.length) return [];
      const ids = JSON.stringify(taskIds);
      // A failed rerun must not hide the last successful output used by dependents.
      return sqlite.transaction(() => withNodes(db.select(runColumns).from(workflowRuns)
        .where(sql`rowid IN (
          SELECT (SELECT rowid FROM workflow_runs WHERE task_id = requested.value
                  ORDER BY created_at DESC, rowid DESC LIMIT 1) FROM json_each(${ids}) requested
          UNION
          SELECT (SELECT rowid FROM workflow_runs WHERE task_id = requested.value AND status = 'succeeded'
                  ORDER BY created_at DESC, rowid DESC LIMIT 1) FROM json_each(${ids}) requested
        )`)
        .orderBy(asc(workflowRuns.createdAt), sql`rowid`).all()))();
    },

    async cancelWorkflowRun({ taskId, workflowRunId }) {
      return sqlite.transaction(() => {
        const run = db.select(runColumns).from(workflowRuns).where(eq(workflowRuns.taskId, taskId))
          .orderBy(desc(workflowRuns.createdAt), sql`rowid DESC`).get();
        if (run?.id !== workflowRunId || run.status !== "running") return null;
        const task = db.select().from(tasks).where(eq(tasks.id, taskId)).get();
        if (task ? task.deletedAt || !["init", "running"].includes(task.status) : !sqlite.memory) {
          return null;
        }

        const latestNode = db.select({ at: max(nodeRuns.updatedAt) }).from(nodeRuns)
          .where(eq(nodeRuns.workflowRunId, workflowRunId)).get()?.at;
        const now = nextTimestamp(latestNode && latestNode > run.updatedAt ? latestNode : run.updatedAt);
        const cancelled = db.update(workflowRuns)
          .set({ status: "cancelled", updatedAt: now })
          .where(eq(workflowRuns.id, workflowRunId)).returning(runColumns).get();
        db.update(nodeRuns).set({
          status: "skipped", errorMessage: "Cancelled by user", finishedAt: now, updatedAt: now
        }).where(and(eq(nodeRuns.workflowRunId, workflowRunId),
          inArray(nodeRuns.status, ["queued", "running", "reviewing"]))).run();
        const updatedTask = task && db.update(tasks)
          .set({ status: "cancelled", updatedAt: nextTimestamp(task.updatedAt) })
          .where(and(eq(tasks.id, taskId), isNull(tasks.deletedAt))).returning().get();
        return {
          workflowRun: toWorkflowRun(cancelled),
          task: updatedTask ? toTask(updatedTask) : null,
          nodeRuns: db.select().from(nodeRuns).where(eq(nodeRuns.workflowRunId, workflowRunId))
            .orderBy(asc(nodeRuns.sortOrder)).all().map(toNodeRun)
        };
      }).immediate();
    },

    async createWorkflowRun(input) {
      return insertWorkflowRun(input);
    },

    async createWorkflowRunWithNodes({ nodes, ...input }) {
      return sqlite.transaction(() => {
        const workflowRun = insertWorkflowRun(input);
        const createdNodes = nodes.map(node =>
          insertNodeRun({ ...node, workflowRunId: workflowRun.id })
        );
        return { workflowRun, nodeRuns: createdNodes };
      })();
    },

    async createNodeRun(input) {
      return insertNodeRun(input);
    },

    async listWorkflowRuns(taskId) {
      const query = db.select(runColumns).from(workflowRuns);
      const rows = taskId
        ? await query.where(eq(workflowRuns.taskId, taskId)).orderBy(asc(workflowRuns.createdAt), sql`rowid`)
        : await query.orderBy(asc(workflowRuns.createdAt), sql`rowid`);

      return rows.map(toWorkflowRun);
    },

    async listNodeRuns(workflowRunId) {
      const rows = await db
        .select()
        .from(nodeRuns)
        .where(eq(nodeRuns.workflowRunId, workflowRunId))
        .orderBy(asc(nodeRuns.sortOrder));

      return rows.map(toNodeRun);
    },

    async updateWorkflowRunStatus(input) {
      const row = db
        .select(runColumns)
        .from(workflowRuns)
        .where(eq(workflowRuns.id, input.id))
        .get();

      if (!row) {
        throw new Error(`Workflow run not found: ${input.id}`);
      }

      const updated = {
        ...row,
        status: input.status,
        updatedAt: nextTimestamp(row.updatedAt)
      };

      const result = db
        .update(workflowRuns)
        .set({
          status: updated.status,
          updatedAt: updated.updatedAt
        })
        .where(and(eq(workflowRuns.id, input.id), eq(workflowRuns.status, row.status),
          inArray(workflowRuns.status, ["running", "failed"])))
        .run();
      if (!result.changes) {
        throw new Error("Workflow run is already finished or changed");
      }

      return toWorkflowRun(updated);
    },

    async updateNodeRunStatus(input) {
      const row = db
        .select()
        .from(nodeRuns)
        .where(eq(nodeRuns.id, input.id))
        .get();

      if (!row) {
        throw new Error(`Node run not found: ${input.id}`);
      }

      const updated = {
        ...row,
        status: input.status,
        attemptCount:
          input.attemptCount === undefined ? row.attemptCount : input.attemptCount,
        output: input.output === undefined ? row.output : input.output,
        traceJson:
          input.trace === undefined ? row.traceJson : JSON.stringify(input.trace),
        sessionId:
          input.sessionId === undefined ? row.sessionId : input.sessionId,
        verificationOutput:
          input.verificationOutput === undefined
            ? row.verificationOutput
            : input.verificationOutput,
        reviewFeedback:
          input.reviewFeedback === undefined
            ? row.reviewFeedback
            : input.reviewFeedback,
        errorMessage:
          input.errorMessage === undefined ? row.errorMessage : input.errorMessage,
        startedAt: input.startedAt === undefined ? row.startedAt : input.startedAt,
        finishedAt: input.finishedAt === undefined ? row.finishedAt : input.finishedAt,
        updatedAt: nextTimestamp(row.updatedAt)
      };

      const result = db
        .update(nodeRuns)
        .set({
          attemptCount: updated.attemptCount,
          errorMessage: updated.errorMessage,
          finishedAt: updated.finishedAt,
          output: updated.output,
          reviewFeedback: updated.reviewFeedback,
          sessionId: updated.sessionId,
          startedAt: updated.startedAt,
          status: updated.status,
          traceJson: updated.traceJson,
          updatedAt: updated.updatedAt,
          verificationOutput: updated.verificationOutput
        })
        .where(and(eq(nodeRuns.id, input.id), sql`NOT EXISTS (
          SELECT 1 FROM workflow_runs WHERE id = ${row.workflowRunId} AND status = 'cancelled'
        )`))
        .run();
      if (!result.changes) {
        throw new Error("Workflow run was cancelled");
      }

      return toNodeRun(updated);
    }
  };
}
