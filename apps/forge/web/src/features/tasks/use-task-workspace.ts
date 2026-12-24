import {
  listLatestTaskWorkflowRuns,
  listTasks,
  listTaskWorkflowRuns,
  type RealtimeEvent,
  type Requirement,
  type Task,
  type WorkflowRunWithNodes
} from "@forge/sdk";
import { useCallback, useEffect, useReducer, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { taskStateReducer } from "./task-state";

export function useTaskWorkspace({
  selectedProjectId,
  initialTasks,
  initialWorkflowRunsByTaskId,
  detailTaskId,
  setRequirements
}: {
  selectedProjectId: string | null;
  initialTasks: Task[];
  initialWorkflowRunsByTaskId: Record<string, WorkflowRunWithNodes[]>;
  detailTaskId?: string;
  setRequirements: Dispatch<SetStateAction<Requirement[]>>;
}) {
  const [{ tasks, workflowRunsByTaskId, deletedIds }, dispatchTasks] = useReducer(taskStateReducer, {
    tasks: initialTasks,
    workflowRunsByTaskId: initialWorkflowRunsByTaskId,
    deletedIds: new Set<string>()
  });

  const [automationVersion, refreshAutomations] = useReducer((version: number) => version + 1, 0);
  const [workspaceVersion, refreshWorkspace] = useReducer((version: number) => version + 1, 0);
  const [reconnectVersion, reconnect] = useReducer((version: number) => version + 1, 0);
  const latestTasks = useRef({ tasks, deletedIds });
  useEffect(() => { latestTasks.current = { tasks, deletedIds }; }, [tasks, deletedIds]);

  const request = useRef(0);
  const [loadingTasks, setLoadingTasks] = useState(initialTasks.length === 0 && typeof window !== "undefined");
  const refreshTasks = useCallback(async () => {
    const id = ++request.current;
    const { tasks: baseline, deletedIds: deletedAtStart } = latestTasks.current;
    try {
      const snapshot = await listTasks();
      if (id === request.current) dispatchTasks({ type: "merge", tasks: snapshot, baseline, deletedAtStart });
    } finally {
      if (id === request.current) setLoadingTasks(false);
    }
  }, []);

  useEffect(() => {
    void refreshTasks().catch(() => {
      // Keep live tasks if the snapshot is temporarily unavailable.
    });
  }, [refreshTasks, reconnectVersion]);

  function mergeExecution(result: WorkflowRunWithNodes & { task: Task }) {
    dispatchTasks({ type: "merge", tasks: [result.task], runs: { [result.task.id]: [result] } });
  }

  async function waitForTaskWorkflowRunCompletion(taskId: string, workflowRunId: string) {
    for (let attempt = 0; attempt < 600; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 1000));
      const runs = await listTaskWorkflowRuns(taskId);
      dispatchTasks({ type: "merge", runs: { [taskId]: runs } });
      const run = runs.find(entry => entry.workflowRun.id === workflowRunId);
      if (run && run.workflowRun.status !== "running") {
        await refreshTasks();
        return { run, runs };
      }
    }
    throw new Error("Task Workflow did not finish before the run-all timeout");
  }

  useEffect(() => {
    if (typeof EventSource === "undefined") {
      return;
    }

    const eventSource = new EventSource("/api/events");
    eventSource.addEventListener("automation.updated", refreshAutomations);
    eventSource.addEventListener("workspace.updated", refreshWorkspace);
    eventSource.addEventListener("instance.changed", () => {
      reconnect();
      refreshAutomations();
    });
    let interrupted = false;
    eventSource.addEventListener("error", () => { interrupted = true; });
    eventSource.addEventListener("open", () => {
      if (interrupted) reconnect();
      interrupted = false;
    });
    const eventTypes = [
      "task.created",
      "task.restored",
      "task.updated",
      "task.deleted",
      "tasks.deleted",
      "requirement.updated",
      "workflowRun.created",
      "workflowRun.updated",
      "nodeRun.created",
      "nodeRun.updated"
    ];
    const handleRealtimeEvent = (message: Event) => {
      try {
        const event = JSON.parse(
          (message as MessageEvent<string>).data
        ) as RealtimeEvent;

        if (event.type === "requirement.updated") {
          if (event.requirement.triggerSource === "automation") {
            setRequirements(current => current.some(r => r.id === event.requirement.id)
              ? current.map(r => r.id === event.requirement.id && r.updatedAt <= event.requirement.updatedAt ? event.requirement : r)
              : [...current, event.requirement]);
            return;
          }
          setRequirements((currentRequirements) =>
            currentRequirements.map((req) =>
              req.id === event.requirement.id && req.updatedAt <= event.requirement.updatedAt
                ? event.requirement : req
            )
          );
          return;
        }

        dispatchTasks(event);
      } catch {
        // Ignore malformed realtime messages and keep the current board state.
      }
    };

    for (const eventType of eventTypes) {
      eventSource.addEventListener(eventType, handleRealtimeEvent);
    }

    return () => {
      eventSource.close();
    };
  }, [setRequirements]);

  useEffect(() => {
    if (selectedProjectId === null) return;
    let cancelled = false;
    void listLatestTaskWorkflowRuns(selectedProjectId || undefined)
      .then((runs) => {
        if (!cancelled) dispatchTasks({ type: "merge", runs });
      })
      .catch(() => {
        // Preserve live updates when the summary request fails.
      });
    return () => { cancelled = true; };
  }, [selectedProjectId, reconnectVersion]);

  useEffect(() => {
    if (!detailTaskId) return;
    let cancelled = false;
    void listTaskWorkflowRuns(detailTaskId)
      .then((runs) => {
        if (!cancelled) dispatchTasks({ type: "merge", runs: { [detailTaskId]: runs } });
      })
      .catch(() => {
        // The summary remains available while offline.
      });
    return () => { cancelled = true; };
  }, [detailTaskId, reconnectVersion]);
  return {
    loadingTasks,
    workspaceVersion,
    automationVersion,
    tasks, workflowRunsByTaskId, dispatchTasks, mergeExecution,
    refreshTasks, reconnectVersion, waitForTaskWorkflowRunCompletion
  };
}
