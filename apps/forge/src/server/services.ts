import { createWorkflowLibrary } from "../workspace/workflow-library.js";
import { listAvailableSkills, resolveEffectiveSkills } from "../workspace/skill-library.js";
import { createProjectPublisher } from "../integrations/project-publisher.js";
import {
  createSqliteAutomationRepository,
  createInMemoryDecompositionResultRepository,
  createInMemoryExtensionRegistrationRepository,
  createInMemoryExecutionSettingsRepository,
  createInMemoryProjectRepository,
  createInMemoryPublisherRepository,
  createInMemoryExecutionRepositories,
  createInMemorySkillRepository,
  createInMemoryTriggerRepository,
  createInMemoryWorkflowFileRepository,
  type ExecutionSettings,
  type ExtensionRegistrationRepository,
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
import { diagnostic, failureKind } from "../shared/diagnostics.js";
import { createRealtimeTaskRepository, createRealtimeWorkflowRunRepository } from "../realtime/repositories.js";
import { type PublishFetcher } from "../integrations/publishers.js";
import { createLocalCliDetector, executeLocalCliPrompt } from "../execution/local-cli-runner.js";
import { createLocalCliQuotaReader, type LocalCliQuotaReader } from "../execution/local-cli-quota.js";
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

type LocalCliDetector = ReturnType<typeof createLocalCliDetector>;
export type AppDependencies = {
  coordinator?: InstanceCoordinator;
  automationRepository?: ReturnType<typeof createSqliteAutomationRepository>;
  apiToken?: string;
  decompositionResultRepository?: DecompositionResultRepository;
  extensionRegistrationRepository?: ExtensionRegistrationRepository;
  enableCronScheduler?: boolean;
  executionSettingsRepository?: ExecutionSettingsRepository;
  exitEvaluator?: TaskWorkflowExitEvaluator;
  fetchSkillSource?: SkillSourceFetcher;
  localCliDetector?: LocalCliDetector;
  localCliExecutor?: LocalCliPromptExecutor;
  localCliQuotaReader?: LocalCliQuotaReader;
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
  workflowStorageRoot?: string;
  releaseAssetsRoot?: string;
  requireApiToken?: boolean;
  webAssetsRoot?: string;
};

type ModelApiTester = (settings: ExecutionSettings) => Promise<void>;

export function createServices({
  coordinator,
  automationRepository,
  decompositionResultRepository,
  extensionRegistrationRepository,
  executionSettingsRepository,
  exitEvaluator,
  fetchSkillSource,
  localCliDetector,
  localCliExecutor,
  localCliQuotaReader,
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
  workflowStorageRoot,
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
  const extensionRegistrations =
    extensionRegistrationRepository ?? createInMemoryExtensionRegistrationRepository();
  const triggers = triggerRepository ?? createInMemoryTriggerRepository();
  const publishers = publisherRepository ?? createInMemoryPublisherRepository();
  const resolvedSkillStorageRoot =
    skillStorageRoot?.trim() || join(homedir(), ".forge", "skills");
  const activeAttempts = new Map<string, number>();
  const realtimeEvents = createRealtimeEventHub(event => {
    if ("task" in event) {
      const { id, projectId, requirementId, status, executorType, execution } = event.task;
      diagnostic(event.type, { taskId: id, projectId, requirementId, status, executorType,
        strategy: execution?.strategy, isolated: execution?.isolated, pending: execution?.pending.length });
    } else if ("nodeRun" in event) {
      const node = event.nodeRun;
      if (node.status !== "running" || activeAttempts.get(node.id) !== node.attemptCount) {
        if (node.status === "running") activeAttempts.set(node.id, node.attemptCount);
        else activeAttempts.delete(node.id);
        const usage = node.trace?.flatMap(item => item.usage ? [item.usage.total] : []);
        diagnostic(event.type, { nodeRunId: node.id, workflowRunId: node.workflowRunId, taskId: event.workflowRun?.taskId,
          status: node.status, attempt: node.attemptCount, order: node.sortOrder, traceCount: node.trace?.length,
          tokens: usage?.length ? usage.reduce((sum, total) => sum + total, 0) : undefined,
          reason: node.errorMessage ? failureKind(node.errorMessage) : undefined });
      }
    } else if ("workflowRun" in event) {
      const { id, taskId, status } = event.workflowRun;
      diagnostic(event.type, { workflowRunId: id, taskId, status });
    } else if ("requirement" in event) {
      const { id, projectId, status, loopStatus, autoLoop } = event.requirement;
      diagnostic(event.type, { requirementId: id, projectId, status, loopStatus, autoLoop });
    } else if (event.type === "task.deleted") diagnostic(event.type, { taskId: event.taskId });
    else if (event.type === "tasks.deleted") diagnostic(event.type, { requirementId: event.requirementId, count: event.taskIds.length });
    else if (event.type === "automation.updated") diagnostic(event.type, { projectId: event.projectId });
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
  const storedFiles = workflowFileRepository ?? createInMemoryWorkflowFileRepository();
  const workflowFiles = workflowStorageRoot
    ? createWorkflowLibrary(storedFiles, projects, workflowStorageRoot)
    : storedFiles;
  const detectLocalClis = localCliDetector ?? createLocalCliDetector();
  const readLocalCliQuotas = localCliQuotaReader ?? createLocalCliQuotaReader();
  const runLocalCliPrompt = localCliExecutor ?? executeLocalCliPrompt;
  async function loadEffectiveSkills(projectId: string | null, workspacePath: string | null) {
    return resolveEffectiveSkills(
      await listAvailableSkills({
        projectId,
        projects,
        skills,
        workspacePath
      }),
      projectId
    );
  }
  const planner: RequirementPlanner =
    requirementPlanner ??
    (async (input) => {
      const resolvedSkills =
        input.skills ??
        (await loadEffectiveSkills(input.requirement.projectId ?? null, input.workspacePath ?? null)).map(
          ({ description, name, ref }) => ({ description, name, ref })
        );
      return planRequirementWithExecutor({ ...input, skills: resolvedSkills }, runLocalCliPrompt);
    });
  async function loadImages(input: { task: { projectId?: string | null }; executor?: { imageIds?: string[] } | null }) {
    return Promise.all((input.executor?.imageIds ?? []).map(async id => {
      const image = await tasks.getImage(input.task.projectId ?? "", id);
      if (!image) throw new Error("Task image unavailable. Please attach it again.");
      return { ...image, id };
    }));
  }
  const taskNodeExecutor: TaskWorkflowNodeExecutor =
    taskWorkflowNodeExecutor ??
    (async input => {
      const hasSkillUses = (input.node.uses ?? []).some(entry => entry.startsWith("skill:"));
      const [images, availableSkills] = await Promise.all([
        loadImages(input),
        hasSkillUses
          ? loadEffectiveSkills(input.task.projectId ?? null, input.workspacePath ?? null)
          : Promise.resolve([])
      ]);
      return executeTaskWorkflowNodeWithExecutor(
        input,
        runLocalCliPrompt,
        images,
        availableSkills
      );
    });
  const resolvedExitEvaluator: TaskWorkflowExitEvaluator | undefined =
    exitEvaluator ??
    (taskWorkflowNodeExecutor
      ? undefined
      : async input => evaluateTaskWorkflowNodeExit(input, runLocalCliPrompt, await loadImages(input)));
  const taskWorkflowRunner = createTaskWorkflowRunner({
    exitEvaluator: resolvedExitEvaluator,
    onWorkflowEvent: (event) => handleWorkflowRunnerEvent(event),
    resolveWorkspacePath: async (task) => {
      if (task.execution?.workspace) return task.execution.workspace.path;
      if (task.execution?.directory) return task.execution.directory;
      if (task.requirementId && !task.requirementId.startsWith("direct:")) {
        const owner = await requirements.getRequirement(task.requirementId);
        if (owner?.workspace?.path) return owner.workspace.path;
      }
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
    extensionRegistrations,
    triggers,
    publishers,
    resolvedSkillStorageRoot,
    realtimeEvents,
    tasks,
    workflowRuns,
    workflowFiles,
    detectLocalClis,
    readLocalCliQuotas,
    runLocalCliPrompt,
    planner,
    taskWorkflowRunner,
    testModelApi,
    skillSourceFetcher,
    publishFetcher
  };
}

export type Services = ReturnType<typeof createServices>;
