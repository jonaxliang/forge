import { type TaskCollaborationMode, type TaskCollaborator } from "@forge/db";
import { type Hono } from "hono";
import { getErrorMessage } from "../shared/errors.js";
import { checkedDirectory, checkWorkspace, workspaceTree } from "../workspace/task-workspace.js";
import { createDirectTaskSchema, updateDirectTaskSchema } from "./task-inputs.js";
import { type ExecutorResolver } from "../orchestration/executors.js";
import { type Services } from "../server/services.js";

export function registerTaskRoutes(api: Hono, { executionSettings, tasks, dispatchProjectPublishers, resolveTaskCollaborators, getProjectDefaults }: Services & ExecutorResolver) {
  api.post("/tasks", async (c) => {
    const payload = createDirectTaskSchema.safeParse(
      await c.req.json().catch(() => null)
    );

    if (!payload.success) {
      return c.json({ error: "Invalid direct task payload" }, 400);
    }

    try {
      const settings = await executionSettings.getExecutionSettings();
      const projectDefaults = await getProjectDefaults({
        projectId: payload.data.projectId ?? null
      });
      const resolvedCollaborators = await resolveTaskCollaborators(
        settings,
        payload.data.collaborators,
        {
          executorType: payload.data.executorType,
          localCliPreset: payload.data.localCliPreset
        },
        projectDefaults
      );
      const primary = resolvedCollaborators[0]!;
      const collaborationMode: TaskCollaborationMode =
        resolvedCollaborators.length <= 1
          ? "single"
          : payload.data.collaborationMode === "parallel"
            ? "parallel"
            : "sequential";
      const executorLabel =
        resolvedCollaborators.length > 1
          ? resolvedCollaborators.map((entry) => entry.collaborator.label).join(" + ")
          : primary.executor.executorLabel;
      const task = await tasks.createDirectTask({
        execution: {
          strategy: payload.data.strategy, isolated: payload.data.isolated, pending: [],
          snapshot: payload.data.snapshot ?? true, setupCommand: payload.data.setupCommand,
          previewUrl: payload.data.previewUrl, previewSelector: payload.data.previewSelector
        },
        body: payload.data.body,
        collaborationMode,
        collaborators: resolvedCollaborators.map((entry) => entry.collaborator),
        executorLabel,
        executorType: primary.executor.executorType,
        localCliPreset: primary.executor.localCliPreset ?? null,
        projectId: payload.data.projectId ?? null,
        title: payload.data.title,
        verifyCommands: ["analysis", "plan"].includes(payload.data.strategy) ? [] : payload.data.verifyCommands ?? []
      });

      return c.json({ task }, 201);
    } catch (error) {
      return c.json({ error: getErrorMessage(error) }, 400);
    }
  });

  api.patch("/tasks/:id", async (c) => {
    const payload = updateDirectTaskSchema.safeParse(
      await c.req.json().catch(() => null)
    );

    if (!payload.success) {
      return c.json({ error: "Invalid task update payload" }, 400);
    }

    try {
      const existing = await tasks.getTask(c.req.param("id"));

      if (!existing) {
        return c.json({ error: "Task not found" }, 404);
      }

      let executorPatch: {
        collaborationMode?: TaskCollaborationMode;
        collaborators?: TaskCollaborator[];
        executorLabel?: string;
        executorType?: "model-api" | "local-cli";
        localCliPreset?: string | null;
      } = {};

      if (
        payload.data.collaborators !== undefined ||
        payload.data.collaborationMode !== undefined ||
        payload.data.executorType !== undefined ||
        payload.data.localCliPreset !== undefined
      ) {
        const settings = await executionSettings.getExecutionSettings();
        const projectDefaults = await getProjectDefaults(existing);
        const resolvedCollaborators = await resolveTaskCollaborators(
          settings,
          payload.data.collaborators ??
            (payload.data.executorType === undefined &&
            payload.data.localCliPreset === undefined
              ? existing.collaborators
              : undefined),
          {
            executorType: payload.data.executorType ?? existing.executorType,
            localCliPreset:
              payload.data.localCliPreset !== undefined
                ? payload.data.localCliPreset
                : existing.localCliPreset
          },
          projectDefaults
        );
        const primary = resolvedCollaborators[0]!;
        const collaborationMode: TaskCollaborationMode =
          resolvedCollaborators.length <= 1
            ? "single"
            : (payload.data.collaborationMode ?? existing.collaborationMode) === "parallel"
              ? "parallel"
              : "sequential";
        executorPatch = {
          collaborationMode,
          collaborators: resolvedCollaborators.map((entry) => entry.collaborator),
          executorLabel:
            resolvedCollaborators.length > 1
              ? resolvedCollaborators.map((entry) => entry.collaborator.label).join(" + ")
              : primary.executor.executorLabel,
          executorType: primary.executor.executorType,
          localCliPreset: primary.executor.localCliPreset ?? null
        };
      }

      const task = await tasks.updateTask({
        body: payload.data.body,
        id: existing.id,
        title: payload.data.title,
        verifyCommands: payload.data.verifyCommands,
        ...executorPatch
      });

      return c.json({ task });
    } catch (error) {
      return c.json({ error: getErrorMessage(error) }, 400);
    }
  });

  const taskLocks = new Map<string, Promise<void>>();
  api.use("/tasks/:id/*", async (c, next) => {
    if (c.req.method === "GET") return next();
    const id = c.req.param("id")!;
    const previous = taskLocks.get(id);
    let release!: () => void;
    const current = new Promise<void>((resolve) => { release = resolve; });
    taskLocks.set(id, current);
    await previous;
    try { await next(); } finally {
      release();
      if (taskLocks.get(id) === current) taskLocks.delete(id);
    }
  });

  api.delete("/tasks/:id", async (c) => {
    const existing = await tasks.getTask(c.req.param("id"));
    if (existing?.status === "running") return c.json({ error: "Stop execution first." }, 409);
    if (existing?.execution?.workspace) return c.json({ error: "Remove the isolated worktree first." }, 409);
    try {
      await tasks.deleteTask(c.req.param("id"));
      return c.json({ ok: true });
    } catch (error) {
      return c.json({ error: getErrorMessage(error) }, 404);
    }
  });

  api.post("/tasks/:id/acceptance", async (c) => {
    try {
      const task = await tasks.getTask(c.req.param("id"));

      if (!task) {
        return c.json({ error: "Task not found" }, 404);
      }

      if (!task.execution?.workspace && task.execution?.directory && task.execution.verifiedTree) {
        const root = await checkedDirectory((await getProjectDefaults(task))?.workspacePath);
        if (root !== task.execution.directory || task.execution.verifiedTree !== await workspaceTree(root)) {
          return c.json({ error: "Project changed. Run verification before acceptance." }, 409);
        }
      }
      if (task.execution?.workspace) {
        await checkWorkspace(task.execution.workspace, (await getProjectDefaults(task))?.workspacePath);
        if (task.execution.verifiedTree !== await workspaceTree(task.execution.workspace.path)) {
          return c.json({ error: "Code changed since verification. Run again before acceptance." }, 409);
        }
      }
      if (task.execution?.pending.length) return c.json({ error: "Resolve pending instructions first." }, 409);
      if (task.status !== "pending_acceptance") {
        return c.json({ error: "Task is not pending acceptance" }, 409);
      }

      const acceptedTask = await tasks.updateTaskStatus({
        expectedUpdatedAt: task.updatedAt,
        id: task.id,
        status: "completed"
      });

      if (acceptedTask.mode === "direct") {
        const execution = task.execution;
        const ws = execution?.workspace;
        const verified = execution?.verifiedTree;
        await dispatchProjectPublishers({
          event: "task.accepted", title: task.title, projectId: task.projectId,
          summary: "Direct Task accepted.", branchSlug: task.id,
          delivery: ws && verified && !execution?.snapshot
            ? { tree: verified, base: ws.base, root: ws.root } : undefined
        });
      }
      return c.json({ task: acceptedTask });
    } catch (error) {
      return c.json({ error: getErrorMessage(error) }, 400);
    }
  });
}
