import type { Task } from "./tasks.js";
import type { ExecutorType } from "./settings.js";

export type RequirementLoopStatus =
  | "idle"
  | "running"
  | "waiting_human"
  | "completed"
  | "stopped"
  | "failed";

export type RequirementStatus =
  | "init"
  | "decomposing"
  | "decomposition_failed"
  | "ready_to_generate_tasks"
  | "tasks_generated"
  | "completed";

export type RequirementWorkspace = {
  root: string;
  path: string;
  base: string;
  applied?: boolean;
  verifiedTree?: string;
  checks?: { command: string; passed: boolean; stdout: string; stderr: string }[];
  checkpoints?: { commit: string; createdAt: string; label: string }[];
};

export type Requirement = {
  id: string;
  projectId: string | null;
  title: string;
  body: string;
  workflowMode?: "dynamic" | "predefined";
  isolated?: boolean;
  workspace?: RequirementWorkspace;
  workflowFileId: string;
  status: RequirementStatus;
  autoLoop?: boolean;
  loopStatus?: RequirementLoopStatus;
  triggerSource?: string | null;
  externalRef?: string | null;
  errorMessage: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type DecompositionResultItem = {
  id: string;
  title: string;
  body: string;
  sortOrder: number;
  dependsOn: string[];
  orderOnly?: string[];
  executorType: ExecutorType;
  executorLabel: string;
};

export type DecompositionResult = {
  id: string;
  projectId: string | null;
  requirementId: string;
  summary: string;
  items: DecompositionResultItem[];
  createdAt: string;
  updatedAt: string;
};

export type CreateRequirementRequest = {
  projectId?: string | null;
  title: string;
  body: string;
  workflowMode?: "dynamic" | "predefined";
  isolated?: boolean;
  workflowSource?: string;
  workflowFileId?: string;
  autoLoop?: boolean;
};

export type UpdateRequirementRequest = {
  body: string;
  title: string;
};

export type UpdateDecompositionResultRequest = {
  summary: string;
  tasks: Array<{
    id?: string;
    title: string;
    body: string;
    dependsOn?: string[];
    orderOnly?: string[];
    executorType?: ExecutorType;
    executorLabel?: string;
  }>;
};

export type CreateDecompositionResultRequest = {
  executorType?: ExecutorType;
  localCliPreset?: string | null;
  modelConfigId?: string | null;
};

export type CreateRequirementResponse = {
  decompositionResult: DecompositionResult | null;
  requirement: Requirement;
};

export type CreateDecompositionResultResponse = {
  decompositionResult: DecompositionResult | null;
  error?: string;
  estimatedSeconds?: number;
  executor?: {
    executorLabel: string;
    executorType: ExecutorType;
  };
  planning?: {
    reason: "model_not_configured";
    status: "blocked";
  };
  requirement: Requirement;
};

export type GenerateTasksResponse = {
  requirement: Requirement;
  tasks: Task[];
};

export type ResetRequirementResponse = {
  requirement: Requirement;
};
export type AcceptRequirementResponse = {
  requirement: Requirement;
  tasks: Task[];
};
