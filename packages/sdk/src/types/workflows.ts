import type {
  WorkflowAgent as CoreWorkflowAgent,
  WorkflowArtifact as CoreWorkflowArtifact,
  WorkflowArtifactType as CoreWorkflowArtifactType,
  WorkflowFile as CoreWorkflowFile,
  WorkflowHumanReview as CoreWorkflowHumanReview,
  WorkflowInput as CoreWorkflowInput,
  WorkflowInstruction as CoreWorkflowInstruction,
  WorkflowNode as CoreWorkflowNode,
  WorkflowNodeOutput as CoreWorkflowNodeOutput,
  WorkflowReviewMode as CoreWorkflowReviewMode,
  WorkflowSkill as CoreWorkflowSkill,
  WorkflowVersion as CoreWorkflowVersion
} from "@forge/core";
import type { Task } from "./tasks.js";
import type { ExecutorType } from "./settings.js";

export type WorkflowVersion = CoreWorkflowVersion;
export type WorkflowReviewMode = CoreWorkflowReviewMode;
export type WorkflowArtifactType = CoreWorkflowArtifactType;
export type WorkflowInput = CoreWorkflowInput;
export type WorkflowSkill = CoreWorkflowSkill;
export type WorkflowAgent = CoreWorkflowAgent;
export type WorkflowArtifact = CoreWorkflowArtifact;
export type WorkflowInstruction = CoreWorkflowInstruction;
export type WorkflowNodeOutput = CoreWorkflowNodeOutput;
export type WorkflowHumanReview = CoreWorkflowHumanReview;
export type WorkflowNode = CoreWorkflowNode;
export type WorkflowFile = CoreWorkflowFile;

export type WorkflowFileMetadata = {
  filename?: string;
  id: string;
  name: string;
  nodeCount: number;
  definition: string;
  projectId?: string | null;
  templateType?: "builtin" | "custom" | "snapshot";
  createdAt: string;
};

export type NodeStatus =
  | "idle"
  | "queued"
  | "running"
  | "waiting"
  | "blocked"
  | "reviewing"
  | "failed"
  | "succeeded"
  | "skipped";

export type WorkflowRunStatus = "running" | "succeeded" | "failed" | "cancelled";

export type WorkflowRun = {
  hasDirectPlan?: boolean;
  id: string;
  taskId: string;
  workflowFileId: string;
  executorAssignments: Record<string, unknown>;
  status: WorkflowRunStatus;
  createdAt: string;
  updatedAt: string;
};

export type NodeRunTraceItem = {
  usage?: { total: number; model?: string; costUsd?: number };
  id: string;
  kind: "tool_call" | "command" | "file_change" | "reasoning" | "status";
  title: string;
  detail?: string;
  output?: string;
  status: "running" | "succeeded" | "failed";
  startedAt?: string;
  finishedAt?: string;
};

export type NodeRun = {
  id: string;
  workflowRunId: string;
  nodeId: string;
  dependsOn: string[];
  status: NodeStatus;
  sortOrder: number;
  attemptCount?: number;
  output: string | null;
  trace?: NodeRunTraceItem[];
  sessionId?: string | null;
  verificationOutput?: string | null;
  reviewFeedback?: string | null;
  errorMessage: string | null;
  startedAt?: string | null;
  finishedAt?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type WorkflowRunWithNodes = {
  workflowRun: WorkflowRun;
  nodeRuns: NodeRun[];
};

export type StartedWorkflowRunWithTask = WorkflowRunWithNodes & {
  task: Task;
};

export type RetriedWorkflowRunWithTask = WorkflowRunWithNodes & {
  task: Task;
};

export type UpdateWorkflowFileRequest = {
  name: string;
};

export type NodeExecutorAssignmentRequest = {
  executorType: ExecutorType;
  localCliPreset?: string | null;
  modelConfigId?: string | null;
  nodeId: string;
};

export type StartTaskWorkflowRunRequest = {
  nodeExecutorAssignments?: NodeExecutorAssignmentRequest[];
  workflowFileId: string;
};

export type ImportWorkflowFileResponse = {
  workflow: WorkflowFile;
  workflowFile: WorkflowFileMetadata;
};

export type UpdateWorkflowFileResponse = {
  workflowFile: WorkflowFileMetadata;
};
