import type { RealtimeEvent, Task, WorkflowRunWithNodes } from "@forge/sdk";

type Runs = Record<string, WorkflowRunWithNodes[]>;
type State = {
  tasks: Task[];
  workflowRunsByTaskId: Runs;
  deletedIds: ReadonlySet<string>;
};

type Action =
  | RealtimeEvent
  | { type: "merge"; tasks?: Task[]; runs?: Runs; baseline?: Task[]; deletedAtStart?: ReadonlySet<string> }
  | { type: "project.deleted"; projectId: string };

function mergeRecords<T extends { id: string; updatedAt: string }>(
  current: T[],
  incoming: T[],
  preferIncoming: boolean
) {
  const records = new Map(current.map((item) => [item.id, item]));
  for (const item of incoming) {
    const previous = records.get(item.id);
    if (!previous || item.updatedAt > previous.updatedAt ||
        (preferIncoming && item.updatedAt === previous.updatedAt)) {
      records.set(item.id, item);
    }
  }
  return [...records.values()];
}

function mergeRuns(
  current: WorkflowRunWithNodes[],
  incoming: WorkflowRunWithNodes[],
  event?: RealtimeEvent["type"]
) {
  const runs = new Map(current.map((run) => [run.workflowRun.id, run]));
  for (const { workflowRun, nodeRuns } of incoming) {
    const previous = runs.get(workflowRun.id);
    const previousRun = previous?.workflowRun;
    runs.set(workflowRun.id, {
      workflowRun: previousRun && (previousRun.updatedAt > workflowRun.updatedAt ||
        (event !== "workflowRun.updated" && previousRun.updatedAt === workflowRun.updatedAt))
        ? previousRun : workflowRun,
      nodeRuns: mergeRecords(previous?.nodeRuns ?? [], nodeRuns, event === "nodeRun.updated")
    });
  }
  return [...runs.values()];
}

export function applyRealtimeTaskEvent(tasks: Task[], event: RealtimeEvent) {
  if (event.type === "tasks.deleted") {
    return tasks.filter((task) => task.requirementId !== event.requirementId);
  }
  if (event.type === "task.deleted") {
    return tasks.filter((task) => task.id !== event.taskId);
  }
  if ("task" in event) {
    return mergeRecords(tasks, [event.task], event.type === "task.updated");
  }
  return tasks;
}

export function applyRealtimeWorkflowRunEvent(runs: Runs, event: RealtimeEvent) {
  if (!("workflowRun" in event) || !event.workflowRun) return runs;
  const { workflowRun } = event;
  const nodeRuns = "nodeRun" in event ? [event.nodeRun] : [];
  return {
    ...runs,
    [workflowRun.taskId]: mergeRuns(
      runs[workflowRun.taskId] ?? [], [{ workflowRun, nodeRuns }],
      event.type
    )
  };
}

function removeTasks(state: State, removed: string[]): State {
  if (!removed.length) return state;
  const deletedIds = new Set([...state.deletedIds, ...removed]);
  const runs = { ...state.workflowRunsByTaskId };
  for (const id of removed) delete runs[id];
  return {
    deletedIds,
    tasks: state.tasks.filter((task) => !deletedIds.has(task.id)),
    workflowRunsByTaskId: runs
  };
}

export function taskStateReducer(state: State, action: Action): State {
  const { tasks, workflowRunsByTaskId, deletedIds } = state;

  if (action.type === "task.restored") {
    const remaining = new Set(deletedIds);
    remaining.delete(action.task.id);
    return { ...state, deletedIds: remaining, tasks: applyRealtimeTaskEvent(tasks, action) };
  }

  if (action.type === "task.deleted" || action.type === "tasks.deleted" || action.type === "project.deleted") {
    let removed: string[];
    if (action.type === "task.deleted") {
      removed = [action.taskId];
    } else if (action.type === "tasks.deleted" && action.taskIds) {
      removed = action.taskIds;
    } else {
      removed = tasks.filter((task) => action.type === "project.deleted"
        ? task.projectId === action.projectId
        : task.requirementId === action.requirementId).map((task) => task.id);
    }
    return removeTasks(state, removed);
  }

  if (action.type === "merge") {
    let next = state;
    // A missing row only represents a deletion if it hasn't changed during the request.
    if (action.baseline && action.tasks) {
      if (action.deletedAtStart === deletedIds && deletedIds.size) {
        const remaining = new Set(deletedIds);
        for (const task of action.tasks) remaining.delete(task.id);
        next = { ...next, deletedIds: remaining };
      }
      const before = new Set(action.baseline);
      const ids = new Set(action.tasks.map((task) => task.id));
      const missing = tasks.filter((task) => before.has(task) && !ids.has(task.id));
      next = removeTasks(next, missing.map((task) => task.id));
    }
    const nextTasks = action.tasks
      ? mergeRecords(next.tasks, action.tasks.filter((task) => !next.deletedIds.has(task.id)), false)
      : next.tasks;
    const runs = action.runs ? { ...next.workflowRunsByTaskId } : next.workflowRunsByTaskId;
    for (const [id, entries] of Object.entries(action.runs ?? {})) {
      if (!next.deletedIds.has(id)) runs[id] = mergeRuns(runs[id] ?? [], entries);
    }
    return { ...next, tasks: nextTasks, workflowRunsByTaskId: runs };
  }

  if (("task" in action && deletedIds.has(action.task.id)) ||
      ("workflowRun" in action && action.workflowRun && deletedIds.has(action.workflowRun.taskId))) {
    return state;
  }
  return {
    ...state,
    tasks: applyRealtimeTaskEvent(tasks, action),
    workflowRunsByTaskId: applyRealtimeWorkflowRunEvent(workflowRunsByTaskId, action)
  };
}
