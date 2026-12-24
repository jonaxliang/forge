import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import type { AutomationConfig, AutomationRun, Project } from "../contracts.js";

export const automations = sqliteTable("automations", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  config: text("config", { mode: "json" }).$type<AutomationConfig>().notNull(),
  enabled: integer("enabled", { mode: "boolean" }).notNull(),
  nextAt: text("next_at").notNull()
});

export const automationRuns = sqliteTable("automation_runs", {
  id: text("id").primaryKey(),
  automationId: text("automation_id").notNull(),
  startedAt: text("started_at").notNull(),
  finishedAt: text("finished_at"),
  status: text("status").$type<AutomationRun["status"]>().notNull(),
  unread: integer("unread", { mode: "boolean" }).notNull(),
  result: text("result", { mode: "json" }).$type<AutomationRun["result"]>().notNull()
});

export const projects = sqliteTable("projects", {
  shortId: text("short_id"),
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  artifactStorageMode: text("artifact_storage_mode").notNull(),
  dbStrategy: text("db_strategy").notNull(),
  defaultExecutorType: text("default_executor_type").notNull(),
  defaultLocalCliPreset: text("default_local_cli_preset"),
  workspacePath: text("workspace_path"),
  taskDefaults: text("task_defaults", { mode: "json" }).$type<Project["taskDefaults"]>(),
  autonomyMode: text("autonomy_mode").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull()
});

export type ProjectRow = typeof projects.$inferSelect;

export const workflowFiles = sqliteTable("workflow_files", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  nodeCount: integer("node_count").notNull(),
  definition: text("definition").notNull(),
  projectId: text("project_id"),
  templateType: text("template_type").notNull(),
  createdAt: text("created_at").notNull()
});

export type WorkflowFileRow = typeof workflowFiles.$inferSelect;

export const skills = sqliteTable("skills", {
  id: text("id").primaryKey(),
  projectId: text("project_id"),
  name: text("name").notNull(),
  ref: text("ref").notNull(),
  description: text("description").notNull(),
  body: text("body").notNull(),
  files: text("files").notNull(),
  sourceUrl: text("source_url"),
  storagePath: text("storage_path").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull()
});

export type SkillRow = typeof skills.$inferSelect;

export const extensionRegistrations = sqliteTable("extension_registrations", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  kind: text("kind").notNull(),
  name: text("name").notNull(),
  url: text("url").notNull(),
  description: text("description").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull()
});

export type ExtensionRegistrationRow = typeof extensionRegistrations.$inferSelect;

export const executionSettings = sqliteTable("execution_settings", {
  id: text("id").primaryKey(),
  defaultExecutorType: text("default_executor_type").notNull(),
  defaultModelConfigId: text("default_model_config_id").notNull(),
  modelConfigsJson: text("model_configs_json").notNull(),
  defaultLocalCliPreset: text("default_local_cli_preset").notNull(),
  localCliCommandOverride: text("local_cli_command_override").notNull(),
  localCliExtraArgs: text("local_cli_extra_args").notNull(),
  localCliModel: text("local_cli_model").notNull(),
  localCliPermissionMode: text("local_cli_permission_mode").notNull(),
  nodeTimeoutSeconds: integer("node_timeout_seconds").notNull(),
  dynamicStrategy: integer("dynamic_strategy", { mode: "boolean" }).notNull().default(false),
  maxWorkflowDurationSeconds: integer("max_workflow_duration_seconds").notNull(),
  modelProvider: text("model_provider").notNull(),
  modelBaseUrl: text("model_base_url").notNull(),
  modelName: text("model_name").notNull(),
  modelApiKey: text("model_api_key").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull()
});

export type ExecutionSettingsRow = typeof executionSettings.$inferSelect;

export const requirements = sqliteTable("requirements", {
  id: text("id").primaryKey(),
  projectId: text("project_id"),
  title: text("title").notNull(),
  body: text("body").notNull(),
  workflowMode: text("workflow_mode"),
  workflowFileId: text("workflow_file_id").notNull(),
  workspaceJson: text("workspace_json"),
  status: text("status").notNull(),
  autoLoop: integer("auto_loop").notNull(),
  loopStatus: text("loop_status").notNull(),
  triggerSource: text("trigger_source"),
  externalRef: text("external_ref"),
  errorMessage: text("error_message"),
  deletedAt: text("deleted_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull()
});

export type RequirementRow = typeof requirements.$inferSelect;

export const decompositionResults = sqliteTable("decomposition_results", {
  id: text("id").primaryKey(),
  projectId: text("project_id"),
  requirementId: text("requirement_id").notNull(),
  summary: text("summary").notNull(),
  items: text("items").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull()
});

export type DecompositionResultRow = typeof decompositionResults.$inferSelect;

export const taskImages = sqliteTable("task_images", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  mediaType: text("media_type").notNull(),
  data: text("data").notNull()
});

export const tasks = sqliteTable("tasks", {
  taskNumber: integer("task_number"),
  id: text("id").primaryKey(),
  projectId: text("project_id"),
  requirementId: text("requirement_id").notNull(),
  sourceItemId: text("source_item_id").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  dependsOn: text("depends_on").notNull(),
  orderOnly: text("order_only").notNull().default("[]"),
  executorType: text("executor_type").notNull(),
  localCliPreset: text("local_cli_preset"),
  executorLabel: text("executor_label").notNull(),
  collaborationMode: text("collaboration_mode").notNull(),
  collaboratorsJson: text("collaborators_json").notNull(),
  executionJson: text("execution_json"),
  verifyCommands: text("verify_commands").notNull(),
  mode: text("mode").notNull(),
  status: text("status").notNull(),
  deletedAt: text("deleted_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull()
});

export type TaskRow = typeof tasks.$inferSelect;

export const deliveryDecisions = sqliteTable("delivery_decisions", {
  id: text("id").primaryKey(),
  requirementId: text("requirement_id").notNull(),
  acceptedAt: text("accepted_at").notNull(),
  automatic: integer("automatic", { mode: "boolean" }).notNull(),
  versions: text("versions", { mode: "json" }).$type<Array<{
    taskId: string; runId: string; updatedAt: string; nodes: Array<{ id: string; updatedAt: string }>;
  }>>().notNull()
});

export const workflowRuns = sqliteTable("workflow_runs", {
  id: text("id").primaryKey(),
  taskId: text("task_id").notNull(),
  workflowFileId: text("workflow_file_id").notNull(),
  executorAssignments: text("executor_assignments").notNull(),
  directPlan: text("direct_plan"),
  status: text("status").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull()
});

export type WorkflowRunRow = typeof workflowRuns.$inferSelect;

export const nodeRuns = sqliteTable("node_runs", {
  id: text("id").primaryKey(),
  workflowRunId: text("workflow_run_id").notNull(),
  nodeId: text("node_id").notNull(),
  dependsOn: text("depends_on").notNull(),
  status: text("status").notNull(),
  sortOrder: integer("sort_order").notNull(),
  attemptCount: integer("attempt_count").notNull(),
  output: text("output"),
  traceJson: text("trace_json"),
  sessionId: text("session_id"),
  verificationOutput: text("verification_output"),
  reviewFeedback: text("review_feedback"),
  errorMessage: text("error_message"),
  startedAt: text("started_at"),
  finishedAt: text("finished_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull()
});

export type NodeRunRow = typeof nodeRuns.$inferSelect;

export const projectTriggers = sqliteTable("project_triggers", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  name: text("name").notNull(),
  kind: text("kind").notNull(),
  enabled: integer("enabled").notNull(),
  secret: text("secret").notNull(),
  cronExpression: text("cron_expression"),
  workflowFileId: text("workflow_file_id").notNull(),
  requirementTitleTemplate: text("requirement_title_template").notNull(),
  requirementBodyTemplate: text("requirement_body_template").notNull(),
  autoLoop: integer("auto_loop").notNull(),
  lastTriggeredAt: text("last_triggered_at"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull()
});

export type ProjectTriggerRow = typeof projectTriggers.$inferSelect;

export const projectPublishers = sqliteTable("project_publishers", {
  id: text("id").primaryKey(),
  projectId: text("project_id").notNull(),
  name: text("name").notNull(),
  kind: text("kind").notNull(),
  enabled: integer("enabled").notNull(),
  events: text("events").notNull(),
  config: text("config").notNull(),
  lastPublishedAt: text("last_published_at"),
  lastResult: text("last_result"),
  lastError: text("last_error"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull()
});

export type ProjectPublisherRow = typeof projectPublishers.$inferSelect;
