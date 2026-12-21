import type { Task, WorkflowRunWithNodes } from "@forge/sdk";
import { describe, expect, it } from "vitest";
import { taskStateReducer as reduce } from "./task-state";

const createdAt = "2026-01-01T00:00:00.000Z";
const updatedAt = "2026-01-01T00:00:01.000Z";
const task: Task = {
  id: "task", requirementId: "req", projectId: "project", sourceItemId: "item",
  title: "Task", body: "", executorLabel: "Model API", executorType: "model-api",
  status: "init", dependsOn: [], deletedAt: null, createdAt, updatedAt: createdAt
};
const run: WorkflowRunWithNodes = {
  workflowRun: {
    id: "run", taskId: task.id, workflowFileId: "wf", executorAssignments: {},
    status: "running", createdAt, updatedAt: createdAt
  },
  nodeRuns: [{
    id: "node", workflowRunId: "run", nodeId: "work", status: "running",
    sortOrder: 0, dependsOn: [], output: null, errorMessage: null, createdAt, updatedAt: createdAt
  }]
};
const empty = { tasks: [], workflowRunsByTaskId: {}, deletedIds: new Set<string>() };
const initial = reduce(empty, { type: "merge", tasks: [task], runs: { task: [run] } });

describe("task synchronization", () => {
  it("accepts restores via SSE and fresh snapshots, ignoring pre-delete snapshots", () => {
    const deleted = reduce(initial, { type: "task.deleted", taskId: task.id });
    const restored = { ...task, updatedAt };
    const snapshot = { type: "merge" as const, tasks: [restored], baseline: deleted.tasks };
    expect(reduce(deleted, { ...snapshot, deletedAtStart: initial.deletedIds }).tasks).toEqual([]);
    expect(reduce(deleted, { ...snapshot, deletedAtStart: deleted.deletedIds }).tasks).toEqual([restored]);
    const live = reduce(deleted, { type: "task.restored", task: restored });
    expect(live.tasks).toEqual([restored]);
    expect(live.deletedIds.has(task.id)).toBe(false);
  });

  it("merges HTTP and SSE creation in both orders and keeps run history", () => {
    const creation = { type: "task.created", task } as const;
    const generated = { type: "merge" as const, tasks: [task] };
    for (const [first, last] of [[creation, generated], [generated, creation]] as const) {
      const state = reduce(reduce(empty, first), { type: "workflowRun.created", workflowRun: run.workflowRun });
      const result = reduce(reduce(state, last), creation);
      expect(result.tasks).toEqual([task]);
      expect(result.workflowRunsByTaskId.task).toHaveLength(1);
    }
  });

  it("keeps newer task, run and node events through stale snapshots", () => {
    const changed = reduce(initial, { type: "task.updated", task: { ...task, status: "running", updatedAt } });
    const finished = reduce(changed, {
      type: "workflowRun.updated", workflowRun: { ...run.workflowRun, status: "succeeded", updatedAt }
    });
    const progressed = reduce(finished, {
      type: "nodeRun.updated", workflowRun: run.workflowRun,
      nodeRun: { ...run.nodeRuns[0]!, output: "done", updatedAt }
    });
    const refreshed = reduce(progressed, { type: "merge", tasks: [], baseline: initial.tasks });
    expect(reduce(refreshed, { type: "merge", tasks: [task], runs: { task: [run] } })).toEqual(progressed);
  });

  it("retains earlier runs even if the newest node event arrived first", () => {
    const next = { ...run.workflowRun, id: "next" };
    const state = reduce(initial, {
      type: "nodeRun.created", workflowRun: next, nodeRun: { ...run.nodeRuns[0]!, workflowRunId: next.id }
    });
    expect(state.workflowRunsByTaskId.task?.map((entry) => entry.workflowRun.id)).toEqual(["run", "next"]);
  });

  it("does not restore deleted tasks from in-flight requests", () => {
    for (const deleted of [
      reduce(initial, { type: "task.deleted", taskId: task.id }),
      reduce(initial, { type: "tasks.deleted", requirementId: task.requirementId }),
      reduce(empty, { type: "tasks.deleted", requirementId: task.requirementId, taskIds: [task.id] }),
      reduce(initial, { type: "merge", tasks: [], baseline: initial.tasks })
    ]) {
      const current = reduce(deleted, { type: "merge", tasks: [task], runs: { task: [run] } });
      expect(current.tasks).toEqual([]);
      expect(current.workflowRunsByTaskId).toEqual({});
    }
  });
});
