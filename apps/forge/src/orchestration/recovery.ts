import type { InstanceCoordinator, TaskRepository, WorkflowRunRepository } from "@forge/db";
import { parseRunnableWorkflowDefinition } from "./workflow-definition.js";
import { getWorkflowRunOutcome } from "./task-workflow-runner.js";
import { isModelConfigured } from "../execution/providers.js";
import { type ExecutorResolver } from "./executors.js";
import { type Services } from "../server/services.js";
import type { RequirementLoop } from "./requirements.js";
import { getErrorMessage } from "../shared/errors.js";

export async function recoverInterruptedTasks(taskRepository: TaskRepository, workflowRunRepository: WorkflowRunRepository, coordinator?: InstanceCoordinator) {
  const runs = await workflowRunRepository.listWorkflowRuns();
  for (const run of new Map(runs.map(run => [run.taskId, run])).values()) {
    if (run.workflowFileId !== "direct-task" || run.status !== "running") continue;
    const key = "task:" + run.taskId;
    if (coordinator && !coordinator.claim(key)) continue;
    try {
      if ((await workflowRunRepository.getWorkflowRun(run.id))?.status !== "running") continue;
      for (const node of await workflowRunRepository.listNodeRuns(run.id)) {
        if (node.status === "running" || node.status === "queued") {
          await workflowRunRepository.updateNodeRunStatus({
            id: node.id, status: "failed", finishedAt: new Date().toISOString(),
            errorMessage: "Forge restarted during execution. Review the workspace and retry."
          });
        }
      }
      await workflowRunRepository.updateWorkflowRunStatus({ id: run.id, status: "failed" });
      if ((await taskRepository.getTask(run.taskId))?.status === "running") {
        await taskRepository.updateTaskStatus({ id: run.taskId, status: "failed" });
      }
    } finally {
      coordinator?.release(key);
    }
  }
}

export function createRecovery({
    coordinator,
    requirements,
    realtimeEvents,
    driveRequirementAutoLoop,
    executionSettings,
    tasks,
    workflowRuns,
    workflowFiles,
    taskWorkflowRunner,
    resolveWorkflowRunExecutorAssignments
  }: Services & ExecutorResolver & RequirementLoop) {
  async function recoverWorkflows() {
    const settings = await executionSettings.getExecutionSettings();
    const runs = await workflowRuns.listWorkflowRuns();
    const latest = [...new Map(runs.map(run => [run.taskId, run])).values()]
      .filter(run => run.workflowFileId !== "direct-task");
    const resuming = new Set(latest.filter(run => run.status === "running").map(run => run.taskId));
    const tasksById = new Map(
      (await tasks.listTasksById(latest.map(run => run.taskId))).map(task => [task.id, task])
    );
    for (const workflowRun of latest) {
      const existing = tasksById.get(workflowRun.taskId);
      if (!existing) continue;
      if (existing.status !== "running" && workflowRun.status !== "running") continue;
      const key = "task:" + existing.id;
      if (coordinator && !coordinator.claim(key)) continue;
      try {
        if (coordinator && (await workflowRuns.getWorkflowRun(workflowRun.id))?.status !== workflowRun.status) continue;
        if (workflowRun.status !== "running") {
          if (existing.status === "running") {
            await tasks.updateTaskStatus({
              id: existing.id,
              status: workflowRun.status === "succeeded" ? "pending_acceptance" : workflowRun.status
            });
          }
          continue;
        }
        const task = existing.status === "init"
          ? await tasks.updateTaskStatus({ id: existing.id, status: "running" })
          : existing;
        if (task.status !== "running") continue;
        const workflowFile = await workflowFiles.getWorkflowFileMetadata(workflowRun.workflowFileId);
        if (!workflowFile) continue;
        const workflow = parseRunnableWorkflowDefinition(workflowFile.definition);
        const nodeRuns = await workflowRuns.listNodeRuns(workflowRun.id);
        const byId = new Map(nodeRuns.map(node => [node.nodeId, node]));
        const complete = nodeRuns.length === workflow.nodes.length && workflow.nodes.every(node => {
          const persisted = byId.get(node.id);
          return persisted && persisted.dependsOn.length === node.dependsOn.length &&
            node.dependsOn.every(id => persisted.dependsOn.includes(id));
        });
        if (!complete) {
          console.error("Persisted Workflow Nodes do not match the Workflow File", workflowRun.id);
          await workflowRuns.updateWorkflowRunStatus({ id: workflowRun.id, status: "failed" });
          await tasks.updateTaskStatus({ id: task.id, status: "failed" });
          continue;
        }
        const terminal = getWorkflowRunOutcome(nodeRuns);
        const executorAssignments = terminal ? {} : await resolveWorkflowRunExecutorAssignments({
          settings, task, workflow, workflowRun
        });
        if (!isModelConfigured(settings) &&
          Object.values(executorAssignments).some(executor => executor.executorType === "model-api")) continue;

        // Only replay nodes from the pre-advance snapshot. Newly claimed nodes are scheduled by the runner.
        await taskWorkflowRunner.advanceTaskWorkflowRun({
          deferModelExecution: true, executorAssignments, settings, task, workflow, workflowFile, workflowRun
        });
        if (!nodeRuns.some(node => node.status === "running") || terminal) continue;
        const taskDependencyOutputs = await taskWorkflowRunner.collectTaskDependencyOutputs(task);
        for (const nodeRun of nodeRuns) {
          if (nodeRun.status !== "running") continue;
          const node = workflow.nodes.find(candidate => candidate.id === nodeRun.nodeId);
          if (!node) continue;
          void taskWorkflowRunner.executeModelNodeAndAdvance({
            executor: executorAssignments[node.id],
            executorAssignments, node, nodeRun, nodeRuns, settings, task,
            taskDependencyOutputs, workflow, workflowFile, workflowRun
          }).catch(error => console.error("Workflow Node recovery failed", nodeRun.id, error));
        }
      } catch (error) {
        console.error("Workflow Run recovery failed", workflowRun.id, error);
      } finally {
        if (coordinator && (await tasks.getTask(existing.id))?.status !== "running") coordinator.release(key);
      }
    }

    for (const requirement of await requirements.listRequirements()) {
      if ((!requirement.autoLoop && !requirement.workflowMode) || requirement.loopStatus !== "running") continue;
      const id = requirement.id;
      if (coordinator?.owner("planning:" + id) || coordinator?.owner("loop:" + id) ||
          coordinator?.owner("requirement:" + id)) continue;
      try {
        if (requirement.status === "decomposing") {
          await requirements.updateRequirementStatus({
            id, status: "decomposition_failed",
            errorMessage: "Forge restarted while planning. Review the requirement and restart Auto-Loop."
          });
          const waiting = await requirements.updateRequirementLoop({ id, loopStatus: "waiting_human" });
          realtimeEvents.publish({ requirement: waiting, type: "requirement.updated" });
          continue;
        }
        if (requirement.status !== "tasks_generated" && requirement.status !== "ready_to_generate_tasks") continue;
        const linked = await tasks.listTasksForRequirement(id);
        // Running workflows advance their own loop through completion events.
        if (linked.some(task => resuming.has(task.id) || task.status === "running")) continue;
        if (linked.some(task => task.status === "failed" || task.status === "cancelled")) {
          const stopped = await requirements.updateRequirementLoop({ id, loopStatus: "failed" });
          realtimeEvents.publish({ requirement: stopped, type: "requirement.updated" });
          continue;
        }
        await driveRequirementAutoLoop(id);
      } catch (error) {
        const current = await requirements.getRequirement(id);
        if ((!current?.autoLoop && !current?.workflowMode) || current.loopStatus !== "running") continue;
        await requirements.updateRequirementStatus({ id, status: current.status, errorMessage: getErrorMessage(error) });
        const failed = await requirements.updateRequirementLoop({ id, loopStatus: "failed" });
        realtimeEvents.publish({ requirement: failed, type: "requirement.updated" });
      }
    }
  }

  return { recoverWorkflows };
}
