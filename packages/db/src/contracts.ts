import type {
  ArtifactStorageMode,
  AutonomyMode,
  DbStrategy,
  ExecutorType,
  LocalCliPermissionMode,
  ModelProviderKind,
  NodeRunStatus,
  PublisherEvent,
  PublisherKind,
  RequirementLoopStatus,
  RequirementStatus,
  TaskCollaborationMode,
  TaskStatus,
  TriggerKind,
  WorkflowRunStatus
} from "./domain.js";

export type AutomationSchedule =
  | {
      kind: "interval";
      every: number;
      unit: "minute" | "hour" | "day";
    }
  | {
      kind: "daily";
      hour: number;
      minute: number;
      timeZone?: string;
    }
  | {
      kind: "weekly";
      days: number[];
      hour: number;
      minute: number;
      timeZone?: string;
    };

export type AutomationConfig = {
  executorType?: "local-cli" | "model-api";
  localCliPreset?: string | null;
  authorizedWorkspace?: string;
  name: string;
  goal: string;
  intervalMinutes: number;
  schedule?: AutomationSchedule;
  modelConfigId: string | null;
  mode: "report" | "review" | "execute";
  notify: "changes" | "always" | "never";
};

export type Automation = {
  id: string;
  projectId: string;
  config: AutomationConfig;
  enabled: boolean;
  nextAt: string;
};

export type AutomationFinding = {
  key: string;
  title: string;
  action: string;
  decision?: "dismiss" | "task" | "requirement";
  targetId?: string;
};

export type AutomationRun = {
  id: string;
  automationId: string;
  startedAt: string;
  finishedAt: string | null;
  status: "running" | "succeeded" | "failed";
  unread: boolean;
  result: {
    summary: string;
    findings: AutomationFinding[];
    mode: AutomationConfig["mode"];
    executor?: string;
  };
};

export type DatabaseStatus = {
  configured: boolean;
  dialect: DbStrategy | "unconfigured";
};

export type TaskEnvironment = {
  snapshot?: boolean;
  setupCommand?: string;
  previewUrl?: string;
  previewSelector?: string;
};
export type ProjectTaskDefaults = TaskEnvironment & {
  collaborators?: TaskCollaborator[];
  strategy: TaskStrategy;
  isolated: boolean;
  commands: string;
  models: string[];
  mode: TaskCollaborationMode;
};

export type Project = {
  shortId?: string;
  taskDefaults?: ProjectTaskDefaults;
  id: string;
  name: string;
  artifactStorageMode: ArtifactStorageMode;
  dbStrategy: DbStrategy;
  defaultExecutorType: ExecutorType;
  defaultLocalCliPreset: string | null;
  workspacePath: string | null;
  autonomyMode: AutonomyMode;
  createdAt: string;
  updatedAt: string;
};

export type CreateProjectInput = {
  shortId?: string;
  name: string;
  artifactStorageMode?: ArtifactStorageMode;
  dbStrategy?: DbStrategy;
  defaultExecutorType?: ExecutorType;
  defaultLocalCliPreset?: string | null;
  workspacePath?: string | null;
  autonomyMode?: AutonomyMode;
};

export type UpdateProjectInput = {
  taskDefaults?: ProjectTaskDefaults;
  id: string;
  name?: string;
  defaultExecutorType?: ExecutorType;
  defaultLocalCliPreset?: string | null;
  workspacePath?: string | null;
  autonomyMode?: AutonomyMode;
};

export type ProjectRepository = {
  createProject(input: CreateProjectInput): Promise<Project>;
  deleteProject(id: string): Promise<void>;
  listProjects(): Promise<Project[]>;
  updateProject(input: UpdateProjectInput): Promise<Project>;
};

export type WorkflowFileMetadata = {
  filename?: string;
  id: string;
  name: string;
  nodeCount: number;
  definition: string;
  projectId?: string | null;
  templateType: "builtin" | "custom" | "snapshot";
  createdAt: string;
};

export type CreateWorkflowFileMetadataInput = {
  name: string;
  nodeCount: number;
  definition?: string;
  projectId?: string | null;
  templateType?: "builtin" | "custom" | "snapshot";
};

export type UpdateWorkflowFileMetadataInput = {
  definition?: string;
  id: string;
  name: string;
  nodeCount?: number;
};

export type WorkflowFileRepository = {
  createWorkflowFileMetadata(
    input: CreateWorkflowFileMetadataInput
  ): Promise<WorkflowFileMetadata>;
  deleteWorkflowFileMetadata(id: string): Promise<void>;
  getWorkflowFileMetadata(id: string): Promise<WorkflowFileMetadata | null>;
  listWorkflowFileMetadata(projectId?: string): Promise<WorkflowFileMetadata[]>;
  updateWorkflowFileMetadata(
    input: UpdateWorkflowFileMetadataInput
  ): Promise<WorkflowFileMetadata>;
};

export type SkillOrigin = "uploaded" | "workspace";

export type Skill = {
  id: string;
  projectId: string | null;
  name: string;
  ref: string;
  description: string;
  body: string;
  files: Array<{
    path: string;
    content: string;
  }>;
  origin?: SkillOrigin;
  sourcePath?: string | null;
  sourceUrl: string | null;
  storagePath: string;
  createdAt: string;
  updatedAt: string;
};

export type CreateSkillInput = {
  projectId?: string | null;
  name: string;
  ref: string;
  description?: string;
  body: string;
  files?: Array<{
    path: string;
    content: string;
  }>;
  sourceUrl?: string | null;
  storagePath?: string;
};

export type UpdateSkillInput = {
  body: string;
  description?: string;
  files?: Array<{
    path: string;
    content: string;
  }>;
  name?: string;
  ref?: string;
  sourceUrl?: string | null;
  storagePath?: string;
};

export type SkillRepository = {
  createSkill(input: CreateSkillInput): Promise<Skill>;
  deleteSkill(id: string): Promise<void>;
  listSkills(projectId?: string | null): Promise<Skill[]>;
  updateSkill(id: string, input: UpdateSkillInput): Promise<Skill>;
};

export type ExtensionRegistrationKind = "mcp" | "plugin";

export type ExtensionRegistration = {
  id: string;
  projectId: string;
  kind: ExtensionRegistrationKind;
  name: string;
  url: string;
  description: string;
  createdAt: string;
  updatedAt: string;
};

export type CreateExtensionRegistrationInput = {
  projectId: string;
  kind: ExtensionRegistrationKind;
  name: string;
  url: string;
  description?: string;
};

export type UpdateExtensionRegistrationInput = {
  name?: string;
  url?: string;
  description?: string;
};

export type ExtensionRegistrationRepository = {
  createRegistration(
    input: CreateExtensionRegistrationInput
  ): Promise<ExtensionRegistration>;
  deleteRegistration(id: string): Promise<void>;
  listRegistrations(
    projectId: string,
    kind?: ExtensionRegistrationKind
  ): Promise<ExtensionRegistration[]>;
  updateRegistration(
    id: string,
    input: UpdateExtensionRegistrationInput
  ): Promise<ExtensionRegistration>;
};

export type ModelConfig = {
  id: string;
  name: string;
  kind: ExecutorType;
  localCliPreset?: string;
  localCliCommandOverride?: string;
  localCliExtraArgs?: string;
  localCliModel?: string;
  localCliPermissionMode?: LocalCliPermissionMode;
  modelProvider?: ModelProviderKind;
  modelBaseUrl?: string;
  modelName?: string;
  modelApiKey?: string;
  createdAt: string;
  updatedAt: string;
};

export type CreateModelConfigInput = {
  name: string;
  kind: ExecutorType;
  localCliPreset?: string;
  localCliCommandOverride?: string;
  localCliExtraArgs?: string;
  localCliModel?: string;
  localCliPermissionMode?: LocalCliPermissionMode;
  modelProvider?: ModelProviderKind;
  modelBaseUrl?: string;
  modelName?: string;
  modelApiKey?: string;
  setAsDefault?: boolean;
};

export type UpdateModelConfigInput = {
  id: string;
  name?: string;
  localCliPreset?: string;
  localCliCommandOverride?: string;
  localCliExtraArgs?: string;
  localCliModel?: string;
  localCliPermissionMode?: LocalCliPermissionMode;
  modelProvider?: ModelProviderKind;
  modelBaseUrl?: string;
  modelName?: string;
  modelApiKey?: string;
  setAsDefault?: boolean;
};

export type ExecutionSettings = {
  id: "default";
  defaultExecutorType: ExecutorType;
  defaultModelConfigId: string;
  modelConfigs: ModelConfig[];
  defaultLocalCliPreset: string;
  localCliCommandOverride: string;
  localCliExtraArgs: string;
  localCliModel: string;
  localCliPermissionMode: LocalCliPermissionMode;
  nodeTimeoutSeconds: number;
  dynamicStrategy: boolean;
  maxWorkflowDurationSeconds: number;
  modelProvider: ModelProviderKind;
  modelBaseUrl: string;
  modelName: string;
  modelApiKey: string;
  createdAt: string;
  updatedAt: string;
};

export type UpdateExecutionSettingsInput = Partial<
  Pick<
    ExecutionSettings,
    | "defaultExecutorType"
    | "defaultModelConfigId"
    | "defaultLocalCliPreset"
    | "localCliCommandOverride"
    | "localCliExtraArgs"
    | "localCliModel"
    | "localCliPermissionMode"
    | "maxWorkflowDurationSeconds"
    | "modelApiKey"
    | "modelBaseUrl"
    | "modelName"
    | "modelProvider"
    | "nodeTimeoutSeconds"
    | "dynamicStrategy"
  >
>;

export type ExecutionSettingsRepository = {
  getExecutionSettings(): Promise<ExecutionSettings>;
  updateExecutionSettings(
    input: UpdateExecutionSettingsInput
  ): Promise<ExecutionSettings>;
  createModelConfig(
    input: CreateModelConfigInput
  ): Promise<{ executionSettings: ExecutionSettings; modelConfig: ModelConfig }>;
  updateModelConfig(
    input: UpdateModelConfigInput
  ): Promise<{ executionSettings: ExecutionSettings; modelConfig: ModelConfig }>;
  deleteModelConfig(id: string): Promise<ExecutionSettings>;
  setDefaultModelConfig(id: string): Promise<ExecutionSettings>;
};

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
  workflowMode?: "dynamic" | "predefined";
  isolated?: boolean;
  workspace?: RequirementWorkspace;
  id: string;
  projectId: string | null;
  title: string;
  body: string;
  workflowFileId: string;
  status: RequirementStatus;
  autoLoop: boolean;
  loopStatus: RequirementLoopStatus;
  triggerSource: string | null;
  externalRef: string | null;
  errorMessage: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CreateRequirementInput = {
  workflowMode?: "dynamic" | "predefined";
  isolated?: boolean;
  workspace?: RequirementWorkspace;
  projectId?: string | null;
  title: string;
  body: string;
  workflowFileId: string;
  autoLoop?: boolean;
  triggerSource?: string | null;
  externalRef?: string | null;
};

export type UpdateRequirementWorkspaceInput = {
  id: string;
  isolated?: boolean;
  workspace?: RequirementWorkspace | null;
};

export type UpdateRequirementStatusInput = {
  workflowFileId?: string;
  id: string;
  status: RequirementStatus;
  errorMessage?: string | null;
};

export type UpdateRequirementLoopInput = {
  id: string;
  autoLoop?: boolean;
  loopStatus?: RequirementLoopStatus;
};

export type UpdateRequirementInput = {
  body: string;
  id: string;
  title: string;
};

export type RequirementRepository = {
  createRequirement(input: CreateRequirementInput): Promise<Requirement>;
  deleteRequirement(id: string): Promise<string[]>;
  listDeletedRequirements(projectId: string): Promise<Requirement[]>;
  restoreRequirement(projectId: string, id: string): Promise<Requirement | null>;
  getRequirement(id: string): Promise<Requirement | null>;
  listRequirements(projectId?: string): Promise<Requirement[]>;
  updateRequirement(input: UpdateRequirementInput): Promise<Requirement>;
  updateRequirementLoop(input: UpdateRequirementLoopInput): Promise<Requirement>;
  updateRequirementWorkspace(input: UpdateRequirementWorkspaceInput): Promise<Requirement>;
  updateRequirementStatus(
    input: UpdateRequirementStatusInput
  ): Promise<Requirement>;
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

export type DecompositionResultItemInput = Omit<
  DecompositionResultItem,
  "dependsOn" | "id"
> &
  Partial<Pick<DecompositionResultItem, "dependsOn" | "id">>;

export type DecompositionResult = {
  id: string;
  projectId: string | null;
  requirementId: string;
  summary: string;
  items: DecompositionResultItem[];
  createdAt: string;
  updatedAt: string;
};

export type SaveDecompositionResultInput = {
  projectId?: string | null;
  requirementId: string;
  summary: string;
  items: DecompositionResultItemInput[];
};

export type UpdateDecompositionResultInput = {
  id: string;
  summary: string;
  items: DecompositionResultItemInput[];
};

export type DecompositionResultRepository = {
  listDecompositionResults(requirementIds: string[]): Promise<DecompositionResult[]>;
  deleteDecompositionResultForRequirement(requirementId: string): Promise<void>;
  getDecompositionResult(id: string): Promise<DecompositionResult | null>;
  getDecompositionResultForRequirement(
    requirementId: string
  ): Promise<DecompositionResult | null>;
  saveDecompositionResult(
    input: SaveDecompositionResultInput
  ): Promise<DecompositionResult>;
  updateDecompositionResult(
    input: UpdateDecompositionResultInput
  ): Promise<DecompositionResult>;
};

export type CreateTasksFromDecompositionResultInput = Pick<
  DecompositionResult,
  "projectId" | "requirementId"
> & {
  items: DecompositionResultItemInput[];
};

export type TaskMode = "workflow" | "direct";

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

export type TaskStrategy = "quick" | "plan" | "loop" | "pair" | "analysis";
export type TaskExecution = TaskEnvironment & {
  reviewAfterRepair?: boolean;
  implementation?: { isolated: boolean; commands: string[] };
  decisions?: string[];
  findings?: {
    id: string; priority: "P0" | "P1" | "P2"; title: string;
    sourceRun: string; status: "open" | "reported" | "resolved"; evidence?: string; lastRun?: string;
  }[];
  selectedFindings?: string[];
  parentId?: string;
  context?: { user: string; assistant: string }[];
  verifiedTree?: string;
  smartReview?: { base: string; reviewed?: string; commands: string[] };
  directory?: string;
  checkpoints?: { commit: string; createdAt: string; label: string }[];
  preview?: { before?: string; after?: string; errors: string[]; checked?: boolean };
  checks?: { command: string; passed: boolean; stdout: string; stderr: string }[];
  strategy: TaskStrategy;
  isolated: boolean;
  pending: string[];
  autoApplyAfterRun?: { complete: boolean };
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
  orderOnly?: string[];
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

export type CreateDirectTaskInput = {
  execution?: TaskExecution;
  projectId?: string | null;
  title: string;
  body: string;
  executorType: ExecutorType;
  localCliPreset?: string | null;
  executorLabel: string;
  collaborationMode?: TaskCollaborationMode;
  collaborators?: TaskCollaborator[];
  verifyCommands?: string[];
};

export type UpdateTaskInput = {
  execution?: TaskExecution;
  id: string;
  title?: string;
  body?: string;
  executorType?: ExecutorType;
  localCliPreset?: string | null;
  executorLabel?: string;
  collaborationMode?: TaskCollaborationMode;
  collaborators?: TaskCollaborator[];
  verifyCommands?: string[];
};

export type TaskRepository = {
  saveImage(projectId: string, mediaType: string, data: string): Promise<string>;
  getImage(projectId: string, id: string): Promise<{ mediaType: string; data: string } | undefined>;
  acceptDelivery(input: {
    requirementId: string;
    automatic: boolean;
    versions?: Array<{ taskId: string; updatedAt: string; runId: string }>;
  }): Promise<{ requirement: Requirement; tasks: Task[]; closed: boolean } | null>;
  generateTasks(input: CreateTasksFromDecompositionResultInput): Promise<{
    tasks: Task[];
    requirement: Requirement | null;
  }>;
  createDirectTask(input: CreateDirectTaskInput): Promise<Task>;
  createTasksFromDecompositionResult(
    input: CreateTasksFromDecompositionResultInput
  ): Promise<Task[]>;
  deleteTask(id: string): Promise<void>;
  listDeletedDirectTasks(projectId: string): Promise<Task[]>;
  restoreDirectTask(projectId: string, id: string): Promise<Task | null>;
  deleteTasksForRequirement(requirementId: string): Promise<void>;
  getTask(id: string): Promise<Task | null>;
  listTasksForRequirement(requirementId: string): Promise<Task[]>;
  listTasksById(ids: string[]): Promise<Task[]>;
  listTaskIds(projectId?: string): Promise<string[]>;
  listTasks(projectId?: string): Promise<Task[]>;
  updateTask(input: UpdateTaskInput): Promise<Task>;
  updateTaskStatus(input: {
    id: string; status: TaskStatus;
    expectedUpdatedAt?: string;
    reviewedTree?: string;
  }): Promise<Task>;
};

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
  status: NodeRunStatus;
  sortOrder: number;
  attemptCount: number;
  output: string | null;
  trace?: NodeRunTraceItem[];
  sessionId?: string | null;
  verificationOutput: string | null;
  reviewFeedback: string | null;
  errorMessage: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CreateWorkflowRunInput = {
  directPlan?: string;
  executorAssignments?: Record<string, unknown>;
  taskId: string;
  workflowFileId: string;
};

export type CreateNodeRunInput = {
  workflowRunId: string;
  nodeId: string;
  dependsOn: string[];
  status: NodeRunStatus;
  sortOrder: number;
};

export type UpdateWorkflowRunStatusInput = {
  id: string;
  status: WorkflowRunStatus;
};

export type UpdateNodeRunStatusInput = {
  id: string;
  status: NodeRunStatus;
  attemptCount?: number;
  output?: string | null;
  trace?: NodeRunTraceItem[];
  sessionId?: string | null;
  verificationOutput?: string | null;
  reviewFeedback?: string | null;
  errorMessage?: string | null;
  startedAt?: string | null;
  finishedAt?: string | null;
};

export type WorkflowRunWithNodes = { workflowRun: WorkflowRun; nodeRuns: NodeRun[] };

export type WorkflowRunRepository = {
  cancelWorkflowRun(input: { taskId: string; workflowRunId: string }): Promise<
    (WorkflowRunWithNodes & { task: Task | null }) | null
  >;
  getWorkflowRun(id: string): Promise<WorkflowRun | null>;
  listLatestWorkflowRuns(taskIds: string[]): Promise<WorkflowRunWithNodes[]>;
  listDeliveryMetrics(taskIds: string[]): Promise<Map<string, {
    runs: number; attempts: number; retries: number; lastFinishedAt: string | null;
    tokens: number | null; costUsd: number | null;
  }>>;
  listNodeUsage(since: string): Promise<Array<{
    taskId: string; at: string; total: number; model?: string;
  }>>;
  listWorkflowRunsWithNodes(taskId: string): Promise<WorkflowRunWithNodes[]>;
  getDirectPlan(runId: string): Promise<string | null>;
  createWorkflowRun(input: CreateWorkflowRunInput): Promise<WorkflowRun>;
  createWorkflowRunWithNodes(input: CreateWorkflowRunInput & {
    nodes: Omit<CreateNodeRunInput, "workflowRunId">[];
  }): Promise<WorkflowRunWithNodes>;
  createNodeRun(input: CreateNodeRunInput): Promise<NodeRun>;
  listWorkflowRuns(taskId?: string): Promise<WorkflowRun[]>;
  listNodeRuns(workflowRunId: string): Promise<NodeRun[]>;
  updateWorkflowRunStatus(
    input: UpdateWorkflowRunStatusInput
  ): Promise<WorkflowRun>;
  updateNodeRunStatus(input: UpdateNodeRunStatusInput): Promise<NodeRun>;
};

export type ProjectTrigger = {
  id: string;
  projectId: string;
  name: string;
  kind: TriggerKind;
  enabled: boolean;
  secret: string;
  cronExpression: string | null;
  workflowFileId: string;
  requirementTitleTemplate: string;
  requirementBodyTemplate: string;
  autoLoop: boolean;
  lastTriggeredAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CreateTriggerInput = {
  projectId: string;
  name: string;
  kind: TriggerKind;
  enabled?: boolean;
  secret?: string;
  cronExpression?: string | null;
  workflowFileId: string;
  requirementTitleTemplate?: string;
  requirementBodyTemplate?: string;
  autoLoop?: boolean;
};

export type UpdateTriggerInput = {
  id: string;
  name?: string;
  enabled?: boolean;
  secret?: string;
  cronExpression?: string | null;
  workflowFileId?: string;
  requirementTitleTemplate?: string;
  requirementBodyTemplate?: string;
  autoLoop?: boolean;
};

export type TriggerRepository = {
  createTrigger(input: CreateTriggerInput): Promise<ProjectTrigger>;
  deleteTrigger(id: string): Promise<void>;
  getTrigger(id: string): Promise<ProjectTrigger | null>;
  listTriggers(projectId?: string): Promise<ProjectTrigger[]>;
  markTriggerFired(id: string, triggeredAt?: string): Promise<ProjectTrigger>;
  updateTrigger(input: UpdateTriggerInput): Promise<ProjectTrigger>;
};

export type PublisherConfig = {
  webhookUrl?: string;
  secret?: string;
  githubRepo?: string;
  baseBranch?: string;
  draftPr?: boolean;
  githubToken?: string;
};

export type ProjectPublisher = {
  id: string;
  projectId: string;
  name: string;
  kind: PublisherKind;
  enabled: boolean;
  events: PublisherEvent[];
  config: PublisherConfig;
  lastPublishedAt: string | null;
  lastResult: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CreatePublisherInput = {
  projectId: string;
  name: string;
  kind: PublisherKind;
  enabled?: boolean;
  events: PublisherEvent[];
  config: PublisherConfig;
};

export type UpdatePublisherInput = {
  id: string;
  name?: string;
  enabled?: boolean;
  events?: PublisherEvent[];
  config?: PublisherConfig;
};

export type PublisherRepository = {
  createPublisher(input: CreatePublisherInput): Promise<ProjectPublisher>;
  deletePublisher(id: string): Promise<void>;
  getPublisher(id: string): Promise<ProjectPublisher | null>;
  listPublishers(projectId?: string): Promise<ProjectPublisher[]>;
  recordPublishResult(input: {
    id: string;
    lastResult?: string | null;
    lastError?: string | null;
    publishedAt?: string;
  }): Promise<ProjectPublisher>;
  updatePublisher(input: UpdatePublisherInput): Promise<ProjectPublisher>;
};
