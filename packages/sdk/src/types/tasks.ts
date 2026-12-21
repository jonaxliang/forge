import type { ExecutorType } from "./settings.js";

export type TaskEnvironment = {
  snapshot?: boolean;
  setupCommand?: string;
  previewUrl?: string;
  previewSelector?: string;
};

export type TaskStatus =
  | "init"
  | "running"
  | "failed"
  | "pending_acceptance"
  | "completed"
  | "cancelled";

export type TaskCollaborationMode = "single" | "sequential" | "parallel" | "smart" | "development";

export type TaskCollaborator = {
  model?: string;
  effort?: "low" | "medium" | "high";
  access?: "read" | "write";
  tier?: "fast" | "standard" | "powerful";
  scope?: string[];
  objective?: "cost" | "balanced" | "speed" | "quality";
  tokenBudget?: number;
  maxUpgrades?: number;
  condition?: "always" | "risk" | "failure";
  duty?: "plan" | "execute" | "review";
  id: string;
  executorType: ExecutorType;
  localCliPreset?: string | null;
  modelConfigId?: string | null;
  label: string;
  role?: string | null;
};

export type TaskMode = "workflow" | "direct";

export type TaskStrategy = "quick" | "plan" | "loop" | "pair" | "analysis";
export type TaskExecution = TaskEnvironment & {
  parentId?: string;
  context?: { user: string; assistant: string }[];
  verifiedTree?: string;
  directory?: string;
  checkpoints?: { commit: string; createdAt: string; label: string }[];
  preview?: { before?: string; after?: string; errors: string[]; checked?: boolean };
  checks?: { command: string; passed: boolean; stdout: string; stderr: string }[];
  strategy: TaskStrategy;
  isolated: boolean;
  pending: string[];
  workspace?: { root: string; path: string; base: string; applied?: boolean; initialized?: boolean };
};

export type Task = {
  taskNumber?: number;
  id: string;
  projectId: string | null;
  requirementId: string;
  sourceItemId: string;
  title: string;
  body: string;
  dependsOn: string[];
  executorType: ExecutorType;
  localCliPreset?: string | null;
  executorLabel: string;
  collaborationMode?: TaskCollaborationMode;
  collaborators?: TaskCollaborator[];
  verifyCommands?: string[];
  execution?: TaskExecution;
  mode?: TaskMode;
  status: TaskStatus;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

type CollaboratorInput = Omit<TaskCollaborator, "id" | "label"> & { id?: string; label?: string };

export type CreateDirectTaskRequest = TaskEnvironment & {
  strategy?: TaskStrategy;
  isolated?: boolean;
  projectId?: string | null;
  title: string;
  body: string;
  executorType?: ExecutorType;
  localCliPreset?: string | null;
  collaborationMode?: TaskCollaborationMode;
  collaborators?: CollaboratorInput[];
  verifyCommands?: string[];
};

export type UpdateDirectTaskRequest = Partial<{
  title: string;
  body: string;
  executorType: ExecutorType;
  localCliPreset: string | null;
  collaborationMode: TaskCollaborationMode;
  collaborators: CollaboratorInput[];
  verifyCommands: string[];
}>;

export type RunDirectTaskRequest = {
  executorType?: ExecutorType;
  localCliPreset?: string | null;
  collaborationMode?: TaskCollaborationMode;
  collaborators?: CollaboratorInput[];
  feedback?: string;
  maxRetries?: number;
  verifyCommands?: string[];
};
