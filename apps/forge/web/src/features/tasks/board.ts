import type { Task, WorkflowFileMetadata, WorkflowRunWithNodes } from "@forge/sdk";

export function resolveTaskWorkflowSelection(
  taskId: string,
  selections: Record<string, string>,
  taskWorkflowFiles: WorkflowFileMetadata[]
) {
  const selectedWorkflowFileId = selections[taskId];

  return taskWorkflowFiles.some(
    (workflowFile) => workflowFile.id === selectedWorkflowFileId
  )
    ? selectedWorkflowFileId
    : taskWorkflowFiles[0]?.id ?? "";
}

export function areTaskDependenciesSatisfied(
  task: Task,
  workflowRunsByTaskId: Record<string, WorkflowRunWithNodes[]>
) {
  return task.dependsOn.every((dependencyId) =>
    (workflowRunsByTaskId[dependencyId] ?? []).some(
      (run) => run.workflowRun.status === "succeeded"
    )
  );
}

export function getTaskRunOrder(
  tasks: Array<Pick<Task, "dependsOn" | "id">>
) {
  const pendingTasks = new Map(tasks.map((task) => [task.id, task]));
  const orderedTaskIds: string[] = [];

  while (pendingTasks.size > 0) {
    const nextTask = tasks.find(
      (task) =>
        pendingTasks.has(task.id) &&
        task.dependsOn.every((dependencyId) => !pendingTasks.has(dependencyId))
    );

    if (!nextTask) {
      orderedTaskIds.push(...pendingTasks.keys());
      break;
    }

    orderedTaskIds.push(nextTask.id);
    pendingTasks.delete(nextTask.id);
  }

  return orderedTaskIds;
}

export function getVisibleTaskBoardTasks<T extends Pick<Task, "requirementId">>(
  tasks: T[],
  requirementId: string
) {
  return requirementId
    ? tasks.filter((task) => task.requirementId === requirementId)
    : tasks;
}

export function hasSucceededWorkflowRun(
  taskId: string,
  workflowRunsByTaskId: Record<string, WorkflowRunWithNodes[]>
) {
  return (workflowRunsByTaskId[taskId] ?? []).some(
    (run) => run.workflowRun.status === "succeeded"
  );
}

export function canStartTaskWorkflow(task: Task) {
  return !["completed", "pending_acceptance", "running"].includes(task.status);
}

function isTaskExecutionFinished(task: Pick<Task, "status">) {
  return task.status === "pending_acceptance" || task.status === "completed";
}

export function groupTasksByRequirement(tasks: Task[]) {
  const groups = new Map<string, Task[]>();
  for (const task of tasks) {
    const { requirementId } = task;
    const group = groups.get(requirementId);
    if (group) group.push(task);
    else groups.set(requirementId, [task]);
  }
  return groups;
}

export function getRequirementUnfinishedTaskCount(tasks: Array<Pick<Task, "status">>) {
  return tasks.filter((task) => !isTaskExecutionFinished(task)).length;
}

export function getRequirementFinalTask<T extends Pick<Task, "dependsOn" | "id">>(
  tasks: T[]
) {
  const finalTaskId = getTaskRunOrder(tasks).at(-1);

  return finalTaskId
    ? tasks.find((task) => task.id === finalTaskId) ?? null
    : null;
}
