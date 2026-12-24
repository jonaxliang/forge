import type { ExitEvaluationResult, VerifyCommandResult, WorkflowFile, WorkflowNode } from "@forge/core";
import type {
  ExecutionSettings,
  NodeRun,
  NodeRunTraceItem,
  Task,
  TaskCollaborator,
  TaskRepository,
  WorkflowFileMetadata,
  WorkflowRun,
  WorkflowRunRepository
} from "@forge/db";
import type { VerifyCommandRunner } from "../execution/verify-runner.js";

export type ExecutorAssignment = Omit<TaskCollaborator, "id" | "label"> & {
  executorLabel: string;
  imageIds?: string[];
  resumeSessionId?: string | null;
  resumePrompt?: string | null;
  repairSessionId?: string;
};

export type NodeExecutionProgress = {
  output?: string;
  trace?: NodeRunTraceItem[];
  sessionId?: string | null;
};

export type NodeExecutionResult =
  | string
  | {
      output: string;
      trace?: NodeRunTraceItem[];
      sessionId?: string | null;
    };

export type TaskWorkflowNodeExecutorInput = {
  executor?: ExecutorAssignment;
  node: WorkflowNode;
  nodeRun: NodeRun;
  nodeRuns: NodeRun[];
  onProgress?: (progress: NodeExecutionProgress) => void;
  retryContext?: string | null;
  settings: ExecutionSettings;
  signal?: AbortSignal;
  task: Task;
  taskDependencyOutputs: TaskDependencyOutput[];
  timeoutMs?: number;
  workspacePath?: string | null;
  workflow: WorkflowFile;
  workflowFile: WorkflowFileMetadata;
  workflowRun: WorkflowRun;
};

export type TaskDependencyOutput = {
  outputs: Array<{
    nodeId: string;
    output: string;
    workflowRunId: string;
  }>;
  taskId: string;
  taskTitle: string;
};

export type TaskWorkflowNodeExecutor = (
  input: TaskWorkflowNodeExecutorInput
) => Promise<NodeExecutionResult>;

export type TaskWorkflowExitEvaluatorInput = {
  executor?: ExecutorAssignment;
  node: WorkflowNode;
  output: string;
  settings: ExecutionSettings;
  signal?: AbortSignal;
  task: Task;
  verifyResults: VerifyCommandResult[];
  workspacePath?: string | null;
};

export type TaskWorkflowExitEvaluator = (
  input: TaskWorkflowExitEvaluatorInput
) => Promise<ExitEvaluationResult & { usage?: { totalTokens?: number; model?: string; costUsd?: number } }>;

export type TaskWorkflowRunnerEvent =
  | {
      type: "workflowRun.succeeded";
      task: Task;
      workflowRun: WorkflowRun;
    }
  | {
      type: "node.reviewing";
      node: WorkflowNode;
      nodeRun: NodeRun;
      task: Task;
      workflowRun: WorkflowRun;
    }
  | {
      type: "node.blocked";
      node: WorkflowNode;
      nodeRun: NodeRun;
      reason: string;
      task: Task;
      workflowRun: WorkflowRun;
    }
  | {
      type: "run.failed";
      nodeRun: NodeRun;
      reason: string;
      task: Task;
      workflowRun: WorkflowRun;
    };

export type TaskWorkflowRunnerInput = {
  exitEvaluator?: TaskWorkflowExitEvaluator;
  onWorkflowEvent?: (event: TaskWorkflowRunnerEvent) => void | Promise<void>;
  resolveWorkspacePath?: (task: Task) => Promise<string | null> | string | null;
  taskNodeExecutor: TaskWorkflowNodeExecutor;
  tasks: TaskRepository;
  verifyCommandRunner?: VerifyCommandRunner;
  workflowRuns: WorkflowRunRepository;
};

export type AdvanceTaskWorkflowRunInput = {
  deferModelExecution?: boolean;
  executorAssignments: Record<string, ExecutorAssignment>;
  settings: ExecutionSettings;
  task: Task;
  workflow: WorkflowFile;
  workflowFile: WorkflowFileMetadata;
  workflowRun: WorkflowRun;
};

export type RetryFailedNodeRunInput = AdvanceTaskWorkflowRunInput & {
  nodeRunId: string;
};

export type ReviewNodeRunInput = AdvanceTaskWorkflowRunInput & {
  decision: "approve" | "request_changes";
  feedback?: string;
  nodeRunId: string;
};

export type ExecuteNodeAndAdvanceInput = TaskWorkflowNodeExecutorInput & {
  executor: ExecutorAssignment;
  executorAssignments: Record<string, ExecutorAssignment>;
};

export type FailWorkflowRunInput = {
  blocked?: boolean;
  errorMessage?: string | null;
  node?: WorkflowNode;
  nodeRun: NodeRun;
  task?: Task;
  taskId?: string;
  verificationOutput?: string | null;
  workflowRun?: WorkflowRun;
  workflowRunId: string;
};
