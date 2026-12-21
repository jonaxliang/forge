import type { TaskRepository, WorkflowRunRepository } from "@forge/db";
import { parseRunnableWorkflowDefinition } from "./workflow-definition.js";
import { getWorkflowRunOutcome } from "./task-workflow-runner.js";
import { isModelConfigured } from "../execution/providers.js";
import { type ExecutorResolver } from "./executors.js";
import { type Services } from "../server/services.js";

export async function recoverInterruptedTasks(taskRepository: TaskRepository, workflowRunRepository: WorkflowRunRepository) {
  const runs = await workflowRunRepository.listWorkflowRuns();
  for (const run of new Map(runs.map(run => [run.taskId, run])).values()) {
    if (run.workflowFileId !== "direct-task" || run.status !== "running") continue;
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
  }
}

export function createRecovery({
    executionSettings,
    tasks,
    workflowRuns,
    workflowFiles,
    taskWorkflowRunner,
    resolveWorkflowRunExecutorAssignments
  }: Services & ExecutorResolver) {
  async function recoverWorkflows() {
    const settings = await executionSettings.getExecutionSettings();
    const runs = await workflowRuns.listWorkflowRuns();
    const latest = [...new Map(runs.map(run => [run.taskId, run])).values()]
      .filter(run => run.workflowFileId !== "direct-task");
    if (!latest.length) return;
    const tasksById = new Map(
      (await tasks.listTasksById(latest.map(run => run.taskId))).map(task => [task.id, task])
    );
    for (const workflowRun of latest) {
      const existing = tasksById.get(workflowRun.taskId);
      if (!existing) continue;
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

      try {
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
      }
    }
  }

  return { recoverWorkflows };
}
