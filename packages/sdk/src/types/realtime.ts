import type { createHealthPayload } from "@forge/core";
import type { WorkflowRun, NodeRun } from "./workflows.js";
import type { Task } from "./tasks.js";
import type { Requirement } from "./requirements.js";

export type ServerHealth = ReturnType<typeof createHealthPayload>;
export type InstanceStatus = { port: number; busy: boolean };

export type RealtimeEvent =
  | { type: "instance.changed" }
  | { type: "workspace.updated" }
  | { type: "automation.updated"; projectId: string }
  | {
      task: Task;
      type: "task.created" | "task.updated" | "task.restored";
    }
  | {
      type: "task.deleted";
      taskId: string;
    }
  | {
      type: "tasks.deleted";
      taskIds?: string[];
      requirementId: string;
    }
  | {
      requirement: Requirement;
      type: "requirement.updated";
    }
  | {
      type: "workflowRun.created" | "workflowRun.updated";
      workflowRun: WorkflowRun;
    }
  | {
      nodeRun: NodeRun;
      type: "nodeRun.created" | "nodeRun.updated";
      workflowRun: WorkflowRun | null;
    };

export type AttentionInboxItem = {
  id: string;
  kind:
    | "node_review"
    | "node_blocked"
    | "node_failed"
    | "task_acceptance"
    | "requirement_clarification";
  projectId: string | null;
  requirementId: string;
  requirementTitle: string;
  taskId?: string;
  taskTitle?: string;
  workflowRunId?: string;
  nodeRunId?: string;
  nodeId?: string;
  attemptCount?: number;
  summary: string;
  detail: string;
  updatedAt: string;
};
