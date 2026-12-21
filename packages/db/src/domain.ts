export const artifactStorageModes = ["local-only", "cloud"] as const;
export const dbStrategies = ["sqlite", "postgres", "mysql"] as const;
export const requirementStatuses = [
  "init",
  "decomposing",
  "decomposition_failed",
  "ready_to_generate_tasks",
  "tasks_generated",
  "completed"
] as const;
export const taskStatuses = [
  "init",
  "running",
  "failed",
  "pending_acceptance",
  "completed",
  "cancelled"
] as const;
export const workflowRunStatuses = ["running", "succeeded", "failed", "cancelled"] as const;
export const executorTypes = ["model-api", "local-cli"] as const;
export const taskCollaborationModes = ["single", "sequential", "parallel", "smart", "development"] as const;
export const autonomyModes = ["manual", "auto"] as const;
export const requirementLoopStatuses = [
  "idle",
  "running",
  "waiting_human",
  "completed",
  "stopped",
  "failed"
] as const;
export const triggerKinds = ["webhook", "github", "feishu", "cron"] as const;
export const publisherKinds = ["webhook", "feishu-webhook", "github-pr"] as const;
export const publisherEvents = [
  "automation.notification",
  "task.completed",
  "task.accepted",
  "requirement.completed",
  "node.reviewing",
  "node.blocked",
  "run.failed"
] as const;
export const localCliPermissionModes = ["default", "auto-approve"] as const;
export const modelProviderKinds = [
  "openai-compatible",
  "openai",
  "anthropic",
  "google",
  "mistral",
  "groq",
  "deepseek",
  "openrouter",
  "ollama",
  "lmstudio"
] as const;
export const nodeRunStatuses = [
  "idle",
  "queued",
  "running",
  "waiting",
  "blocked",
  "reviewing",
  "failed",
  "succeeded",
  "skipped"
] as const;

export type ArtifactStorageMode = (typeof artifactStorageModes)[number];
export type DbStrategy = (typeof dbStrategies)[number];
export type RequirementStatus = (typeof requirementStatuses)[number];
export type TaskStatus = (typeof taskStatuses)[number];
export type WorkflowRunStatus = (typeof workflowRunStatuses)[number];
export type NodeRunStatus = (typeof nodeRunStatuses)[number];
export type ExecutorType = (typeof executorTypes)[number];
export type TaskCollaborationMode = (typeof taskCollaborationModes)[number];
export type AutonomyMode = (typeof autonomyModes)[number];
export type RequirementLoopStatus = (typeof requirementLoopStatuses)[number];
export type TriggerKind = (typeof triggerKinds)[number];
export type PublisherKind = (typeof publisherKinds)[number];
export type PublisherEvent = (typeof publisherEvents)[number];
export type LocalCliPermissionMode = (typeof localCliPermissionModes)[number];
export type ModelProviderKind = (typeof modelProviderKinds)[number];
