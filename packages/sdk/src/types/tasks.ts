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

export type TaskCollaborationMode = "single" | "sequential" | "parallel";

export type TaskCollaborator = {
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

export type CreateDirectTaskRequest = TaskEnvironment & {
  strategy?: TaskStrategy;
  isolated?: boolean;
  projectId?: string | null;
  title: string;
  body: string;
  executorType?: ExecutorType;
  localCliPreset?: string | null;
  collaborationMode?: TaskCollaborationMode;
  collaborators?: Array<{
    id?: string;
    executorType: ExecutorType;
    localCliPreset?: string | null;
    modelConfigId?: string | null;
    label?: string;
    role?: string | null;
  }>;
  verifyCommands?: string[];
};

export type UpdateDirectTaskRequest = Partial<{
  title: string;
  body: string;
  executorType: ExecutorType;
  localCliPreset: string | null;
  collaborationMode: TaskCollaborationMode;
  collaborators: Array<{
    id?: string;
    executorType: ExecutorType;
    localCliPreset?: string | null;
    modelConfigId?: string | null;
    label?: string;
    role?: string | null;
  }>;
  verifyCommands: string[];
}>;

export type RunDirectTaskRequest = {
  executorType?: ExecutorType;
  localCliPreset?: string | null;
  collaborationMode?: TaskCollaborationMode;
  collaborators?: Array<{
    id?: string;
    executorType: ExecutorType;
    localCliPreset?: string | null;
    modelConfigId?: string | null;
    label?: string;
    role?: string | null;
  }>;
  feedback?: string;
  maxRetries?: number;
  verifyCommands?: string[];
};
