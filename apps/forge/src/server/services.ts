import { createProjectPublisher } from "../integrations/project-publisher.js";
import {
  createSqliteAutomationRepository,
  createInMemoryDecompositionResultRepository,
  createInMemoryExecutionSettingsRepository,
  createInMemoryProjectRepository,
  createInMemoryPublisherRepository,
  createInMemoryExecutionRepositories,
  createInMemorySkillRepository,
  createInMemoryTriggerRepository,
  createInMemoryWorkflowFileRepository,
  type ExecutionSettings,
  type InstanceCoordinator,
  type ExecutionSettingsRepository,
  type DecompositionResultRepository,
  type ProjectRepository,
  type PublisherRepository,
  type RequirementRepository,
  type SkillRepository,
  type TaskRepository,
  type TriggerRepository,
  type WorkflowRunRepository,
  type WorkflowFileRepository
} from "@forge/db";
import { homedir } from "node:os";
import { join } from "node:path";
import { createRealtimeEventHub } from "../realtime/event-hub.js";
import { createRealtimeTaskRepository, createRealtimeWorkflowRunRepository } from "../realtime/repositories.js";
import { type PublishFetcher } from "../integrations/publishers.js";
import { detectInstalledLocalClis, executeLocalCliPrompt, type DetectedLocalCli } from "../execution/local-cli-runner.js";
import { type SkillSourceFetcher } from "../integrations/skill-source.js";
import {
  createTaskWorkflowRunner,
  type TaskWorkflowExitEvaluator,
  type TaskWorkflowNodeExecutor,
  type TaskWorkflowRunnerEvent
} from "../orchestration/task-workflow-runner.js";
import { type VerifyCommandRunner } from "../execution/verify-runner.js";
import { testModelApiWithProvider, type LocalCliPromptExecutor } from "../execution/providers.js";
import { planRequirementWithExecutor, type RequirementPlanner } from "../execution/planning.js";
import { executeTaskWorkflowNodeWithExecutor, evaluateTaskWorkflowNodeExit } from "../execution/workflow-executor.js";

type LocalCliDetector = () => Promise<DetectedLocalCli[]>;
export type AppDependencies = {
  coordinator?: InstanceCoordinator;
  automationRepository?: ReturnType<typeof createSqliteAutomationRepository>;
  apiToken?: string;
  decompositionResultRepository?: DecompositionResultRepository;
  enableCronScheduler?: boolean;
  executionSettingsRepository?: ExecutionSettingsRepository;
  exitEvaluator?: TaskWorkflowExitEvaluator;
  fetchSkillSource?: SkillSourceFetcher;
  localCliDetector?: LocalCliDetector;
  localCliExecutor?: LocalCliPromptExecutor;
  modelApiTester?: ModelApiTester;
  projectRepository?: ProjectRepository;
  publishFetcher?: PublishFetcher;
  publisherRepository?: PublisherRepository;
  requirementPlanner?: RequirementPlanner;
  requirementRepository?: RequirementRepository;
  skillRepository?: SkillRepository;
  skillStorageRoot?: string;
  taskWorkflowNodeExecutor?: TaskWorkflowNodeExecutor;
  taskRepository?: TaskRepository;
  triggerRepository?: TriggerRepository;
  verifyCommandRunner?: VerifyCommandRunner;
  workflowRunRepository?: WorkflowRunRepository;
  workflowFileRepository?: WorkflowFileRepository;
  releaseAssetsRoot?: string;
  requireApiToken?: boolean;
  webAssetsRoot?: string;
};

type ModelApiTester = (settings: ExecutionSettings) => Promise<void>;

export function createServices({
  coordinator,
  automationRepository,
  decompositionResultRepository,
  executionSettingsRepository,
  exitEvaluator,
  fetchSkillSource,
  localCliDetector,
  localCliExecutor,
  modelApiTester,
  projectRepository,
  publishFetcher,
  publisherRepository,
  requirementPlanner,
  requirementRepository,
  skillRepository,
  skillStorageRoot,
  taskRepository,
  taskWorkflowNodeExecutor,
  triggerRepository,
  verifyCommandRunner,
  workflowRunRepository,
  workflowFileRepository,
}: AppDependencies, handleWorkflowRunnerEvent: (event: TaskWorkflowRunnerEvent) => Promise<void>) {
  const executionSettings =
    executionSettingsRepository ?? createInMemoryExecutionSettingsRepository();
  const decompositionResults =
    decompositionResultRepository ?? createInMemoryDecompositionResultRepository();
  const projects = projectRepository ?? createInMemoryProjectRepository();
  const memory = requirementRepository && taskRepository && workflowRunRepository
    ? null
    : createInMemoryExecutionRepositories();
  const requirements = requirementRepository ?? memory!.requirements;
  const skills = skillRepository ?? createInMemorySkillRepository();
  const triggers = triggerRepository ?? createInMemoryTriggerRepository();
  const publishers = publisherRepository ?? createInMemoryPublisherRepository();
  const resolvedSkillStorageRoot =
    skillStorageRoot?.trim() || join(homedir(), ".forge", "skills");
  const realtimeEvents = createRealtimeEventHub(event => {
    coordinator?.changed();
    if (event.type === "task.updated" && event.task.status !== "running") {
      coordinator?.release("task:" + event.task.id);
    }
  });
  const tasks = createRealtimeTaskRepository(
    taskRepository ?? memory!.tasks,
    realtimeEvents.publish
  );
  const workflowRuns = createRealtimeWorkflowRunRepository(
    workflowRunRepository ?? memory!.workflowRuns,
    realtimeEvents.publish
  );
  const workflowFiles =
    workflowFileRepository ?? createInMemoryWorkflowFileRepository();
  const detectLocalClis =
    localCliDetector ?? (() => detectInstalledLocalClis({ includeVersion: true }));
  const runLocalCliPrompt = localCliExecutor ?? executeLocalCliPrompt;
  const planner: RequirementPlanner =
    requirementPlanner ??
    ((input) => planRequirementWithExecutor(input, runLocalCliPrompt));
  const taskNodeExecutor: TaskWorkflowNodeExecutor =
    taskWorkflowNodeExecutor ??
    ((input) => executeTaskWorkflowNodeWithExecutor(input, runLocalCliPrompt));
  const resolvedExitEvaluator: TaskWorkflowExitEvaluator | undefined =
    exitEvaluator ??
    (taskWorkflowNodeExecutor
      ? undefined
      : (input) => evaluateTaskWorkflowNodeExit(input, runLocalCliPrompt));
  const taskWorkflowRunner = createTaskWorkflowRunner({
    exitEvaluator: resolvedExitEvaluator,
    onWorkflowEvent: (event) => handleWorkflowRunnerEvent(event),
    resolveWorkspacePath: async (task) => {
      if (task.execution?.workspace) return task.execution.workspace.path;
      if (task.execution?.directory) return task.execution.directory;
      if (!task.projectId) {
        return null;
      }
      const project = (await projects.listProjects()).find(
        (candidate) => candidate.id === task.projectId
      );
      return project?.workspacePath ?? null;
    },
    taskNodeExecutor,
    tasks,
    verifyCommandRunner,
    workflowRuns
  });
  const testModelApi = modelApiTester ?? testModelApiWithProvider;
  const skillSourceFetcher = fetchSkillSource ?? fetch;
  return {
    coordinator,
    automations: automationRepository ?? createSqliteAutomationRepository(),
    dispatchProjectPublishers: createProjectPublisher(projects, publishers, publishFetcher),
    verifyCommandRunner,
    resolvedExitEvaluator,
    executionSettings,
    decompositionResults,
    projects,
    requirements,
    skills,
    triggers,
    publishers,
    resolvedSkillStorageRoot,
    realtimeEvents,
    tasks,
    workflowRuns,
    workflowFiles,
    detectLocalClis,
    runLocalCliPrompt,
    planner,
    taskWorkflowRunner,
    testModelApi,
    skillSourceFetcher,
    publishFetcher
  };
}

export type Services = ReturnType<typeof createServices>;
