import { planWorkflowDag } from "@forge/core";
import { executorTypes, type Task } from "@forge/db";
import { z } from "zod";
import { isTaskWorkflowDefinition, parseRunnableWorkflowDefinition } from "./workflow-definition.js";
import { serializeExecutorAssignments, type ExecutorAssignment } from "./task-workflow-runner.js";
import { isModelConfigured, resolveSettingsForExecutor } from "../execution/providers.js";
import { checkedDirectory, checkWorkspace, createTaskWorkspace } from "../workspace/task-workspace.js";
import { type ExecutorSelection, type ExecutorResolver } from "./executors.js";
import { type Services } from "../server/services.js";

export const nodeExecutorAssignmentSchema = z.object({
  executorType: z.enum(executorTypes),
  localCliPreset: z.string().trim().nullable().optional(),
  modelConfigId: z.string().trim().min(1).nullable().optional(),
  nodeId: z.string().trim().min(1)
}).strict();

export function createWorkflowStarter({
    coordinator,
    executionSettings,
    requirements,
    realtimeEvents,
    tasks,
    workflowRuns,
    workflowFiles,
    taskWorkflowRunner,
    getExecutorAssignment,
    getProjectDefaults
  }: Services & ExecutorResolver) {
  async function ensureRequirementWorkspace(requirementId: string) {
    const requirement = await requirements.getRequirement(requirementId);
    if (!requirement?.isolated) return requirement;
    const projectDefaults = await getProjectDefaults(requirement);
    const root = await checkedDirectory(projectDefaults?.workspacePath);
    if (requirement.workspace?.path) {
      await checkWorkspace(requirement.workspace, root);
      if (requirement.workspace.applied) {
        const reopened = await requirements.updateRequirementWorkspace({
          id: requirement.id,
          isolated: true,
          workspace: { ...requirement.workspace, applied: false, verifiedTree: undefined }
        });
        realtimeEvents.publish({ type: "requirement.updated", requirement: reopened });
        return reopened;
      }
      return requirement;
    }
    const created = await createTaskWorkspace(root, "snapshot", "req-");
    const updated = await requirements.updateRequirementWorkspace({
      id: requirement.id,
      isolated: true,
      workspace: created
    });
    realtimeEvents.publish({ type: "requirement.updated", requirement: updated });
    return updated;
  }

  async function start(input: {
    deferModelExecution?: boolean;
    nodeExecutorAssignments?: Array<z.infer<typeof nodeExecutorAssignmentSchema>>;
    task: Task;
    workflowFileId: string;
  }) {
    let workflowFile = await workflowFiles.getWorkflowFileMetadata(
      input.workflowFileId
    );

    if (!workflowFile) {
      throw new Error("Selected workflow file was not found");
    }

    const owner = await requirements.getRequirement(input.task.requirementId);
    if (owner?.isolated) {
      await ensureRequirementWorkspace(owner.id);
    }
    if (workflowFile.projectId && workflowFile.projectId !== input.task.projectId) {
      throw new Error("Workflow does not match the project");
    }
    if (owner?.workflowMode) {
      if (owner.workflowFileId !== workflowFile.id || workflowFile.templateType !== "snapshot") {
        throw new Error("Workflow does not match the requirement snapshot");
      }
    } else if (workflowFile.templateType === "snapshot" && owner?.workflowFileId !== workflowFile.id) {
      const history = await workflowRuns.listWorkflowRuns(input.task.id);
      if (!history.some(run => run.workflowFileId === input.workflowFileId)) {
        throw new Error("Workflow snapshot does not belong to this task");
      }
    }

    if (!isTaskWorkflowDefinition(workflowFile.definition)) {
      throw new Error("Task Workflow File must declare scope: task");
    }

    const settings = await executionSettings.getExecutionSettings();
    const projectDefaults = await getProjectDefaults(input.task);
    const workflow = parseRunnableWorkflowDefinition(workflowFile.definition);
    const plannedNodes = planWorkflowDag(workflow);
    const requestedExecutorByNodeId = new Map(
      (input.nodeExecutorAssignments ?? []).map((assignment) => [
        assignment.nodeId,
        assignment
      ])
    );
    const unknownAssignment = [...requestedExecutorByNodeId.keys()].find(
      (nodeId) => !plannedNodes.some((node) => node.id === nodeId)
    );

    if (unknownAssignment) {
      throw new Error(`Unknown Workflow Node executor assignment: ${unknownAssignment}`);
    }

    const taskDefaultSelection: ExecutorSelection | undefined =
      input.task.executorType === "local-cli"
        ? {
            executorType: "local-cli",
            localCliPreset:
              input.task.localCliPreset ??
              projectDefaults?.defaultLocalCliPreset ??
              undefined
          }
        : undefined;

    const executorAssignments = new Map<string, ExecutorAssignment>();

    for (const node of plannedNodes) {
      executorAssignments.set(
        node.id,
        await getExecutorAssignment(
          settings,
          requestedExecutorByNodeId.get(node.id) ?? taskDefaultSelection,
          projectDefaults
        )
      );
    }

    const unconfiguredModelApi = [...executorAssignments.values()].some(
      (executor) =>
        executor.executorType === "model-api" &&
        !isModelConfigured(resolveSettingsForExecutor(settings, executor))
    );

    if (unconfiguredModelApi) {
      throw new Error("Model configuration is required before starting Task Workflows");
    }

    if (workflowFile.filename) {
      workflowFile = await workflowFiles.createWorkflowFileMetadata({
        templateType: "snapshot", name: workflowFile.name, nodeCount: workflow.nodes.length,
        definition: workflowFile.definition, projectId: input.task.projectId
      });
    }
    const serializedExecutorAssignments =
      serializeExecutorAssignments(executorAssignments);
    const { workflowRun } = await workflowRuns.createWorkflowRunWithNodes({
      executorAssignments: serializedExecutorAssignments,
      taskId: input.task.id,
      workflowFileId: workflowFile.id,
      nodes: plannedNodes.map((node, sortOrder) => ({
        dependsOn: node.dependsOn,
        nodeId: node.id,
        sortOrder,
        status: "queued"
      }))
    });

    const nodeRuns = await taskWorkflowRunner.advanceTaskWorkflowRun({
      deferModelExecution: input.deferModelExecution ?? true,
      executorAssignments: serializedExecutorAssignments,
      settings,
      task: input.task,
      workflow,
      workflowFile,
      workflowRun
    });

    const latestTask = (await tasks.getTask(input.task.id)) ?? input.task;
    const updatedTask =
      latestTask.status === input.task.status && latestTask.status !== "running"
        ? await tasks.updateTaskStatus({
            id: input.task.id,
            status: "running"
          })
        : latestTask;

    return {
      nodeRuns,
      task: updatedTask,
      workflowRun
    };
  }

  async function startTaskWorkflowExecution(input: Parameters<typeof start>[0]) {
    if (!coordinator) return start(input);
    const key = "task:" + input.task.id;
    if (!coordinator.enter(key)) throw Object.assign(new Error("Task is already in use"), { statusCode: 409 });
    try {
      const task = await tasks.getTask(input.task.id);
      if (!task || task.status === "running") {
        throw Object.assign(new Error("Task is unavailable or running"), { statusCode: 409 });
      }
      return await start({ ...input, task });
    } finally {
      coordinator.leave(key, (await tasks.getTask(input.task.id))?.status === "running");
    }
  }
  return { ensureRequirementWorkspace, startTaskWorkflowExecution };
}

export type WorkflowStarter = ReturnType<typeof createWorkflowStarter>;
