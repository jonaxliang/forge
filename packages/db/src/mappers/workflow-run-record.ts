import type { NodeRunStatus, WorkflowRunStatus } from "../domain.js";
import type { WorkflowRun, NodeRun, NodeRunTraceItem } from "../contracts.js";
import { type WorkflowRunRow, type NodeRunRow } from "../schema/index.js";

export type WorkflowRunRecord = Omit<WorkflowRunRow, "directPlan"> & { hasDirectPlan: number };

export function toWorkflowRun(row: WorkflowRunRecord): WorkflowRun {
  return {
    id: row.id,
    taskId: row.taskId,
    workflowFileId: row.workflowFileId,
    ...(row.hasDirectPlan ? { hasDirectPlan: true } : {}),
    executorAssignments: JSON.parse(row.executorAssignments || "{}") as Record<
      string,
      unknown
    >,
    status: row.status as WorkflowRunStatus,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

export function toNodeRun(row: NodeRunRow): NodeRun {
  let trace: NodeRunTraceItem[] = [];
  if (row.traceJson) {
    try {
      const parsed = JSON.parse(row.traceJson);
      if (Array.isArray(parsed)) {
        trace = parsed as NodeRunTraceItem[];
      }
    } catch {
      trace = [];
    }
  }

  return {
    id: row.id,
    workflowRunId: row.workflowRunId,
    nodeId: row.nodeId,
    dependsOn: JSON.parse(row.dependsOn) as string[],
    attemptCount: row.attemptCount ?? 0,
    errorMessage: row.errorMessage,
    finishedAt: row.finishedAt ?? null,
    reviewFeedback: row.reviewFeedback ?? null,
    sessionId: row.sessionId ?? null,
    startedAt: row.startedAt ?? null,
    status: row.status as NodeRunStatus,
    output: row.output,
    sortOrder: row.sortOrder,
    trace,
    verificationOutput: row.verificationOutput ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}
