import { goalStrategy, isCheckedAdjustment, parseTaskImages, taskImageBytes, taskImageLimit, taskImageTypes } from "@forge/core";
import { bodyLimit } from "hono/body-limit";
import { type TaskCollaborationMode, type TaskCollaborator } from "@forge/db";
import { type Hono } from "hono";
import { getErrorMessage } from "../shared/errors.js";
import { z } from "zod";
import { acceptanceChanges, canRecheckTask, checkedDirectory, checkWorkspace, removeWorkspace, workspaceTree } from "../workspace/task-workspace.js";
import { createDirectTaskSchema, updateDirectTaskSchema } from "./task-inputs.js";
import { type ExecutorResolver } from "../orchestration/executors.js";
import { type Services } from "../server/services.js";
import { resolveTeamMode } from "../orchestration/collaboration.js";

export function registerTaskRoutes(api: Hono, { executionSettings, tasks, projects, dispatchProjectPublishers, resolveTaskCollaborators, getProjectDefaults }: Services & ExecutorResolver) {
  api.post("/projects/:projectId/task-images", bodyLimit({ maxSize: taskImageBytes }), async c => {
    const projectId = c.req.param("projectId");
    if (!(await projects.listProjects()).some(project => project.id === projectId)) {
      return c.json({ error: "Project not found" }, 404);
    }
    const bytes = Buffer.from(await c.req.arrayBuffer());
    const type = c.req.header("content-type") ?? "";
    const signature = bytes.subarray(0, 12).toString("hex");
    const valid = type === "image/png" ? signature.startsWith("89504e470d0a1a0a")
      : type === "image/jpeg" ? signature.startsWith("ffd8ff")
      : type === "image/webp" && /^52494646.{8}57454250$/.test(signature);
    if (!valid || bytes.length < 16 || bytes.length > taskImageBytes || !taskImageTypes.includes(type)) {
      return c.json({ error: "Invalid task image" }, 415);
    }
    return c.json({ id: await tasks.saveImage(projectId, type, bytes.toString("base64")) }, 201);
  });

  api.get("/projects/:projectId/task-images/:id", async c => {
    const image = await tasks.getImage(c.req.param("projectId"), c.req.param("id"));
    if (!image) return c.notFound();
    return c.body(new Uint8Array(Buffer.from(image.data, "base64")), 200, {
      "Content-Type": image.mediaType, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store"
    });
  });

  api.use("/projects/:projectId/deleted-tasks/*", async (c, next) => {
    const projectId = c.req.param("projectId");
    if (!(await projects.listProjects()).some(project => project.id === projectId)) {
      return c.json({ error: "Project not found" }, 404);
    }
    return next();
  });

  api.get("/projects/:projectId/deleted-tasks", async (c) => {
    const deleted = await tasks.listDeletedDirectTasks(c.req.param("projectId"));
    return c.json({ tasks: deleted.map(({ id, title, deletedAt }) => ({ id, title, deletedAt })) });
  });

  api.post("/projects/:projectId/deleted-tasks/:id/restore", async (c) => {
    const task = await tasks.restoreDirectTask(c.req.param("projectId"), c.req.param("id"));
    if (!task) return c.json({ error: "Deleted Task not found" }, 404);
    return c.json({ task });
  });

  api.post("/tasks", async (c) => {
    const payload = createDirectTaskSchema.safeParse(
      await c.req.json().catch(() => null)
    );

    if (!payload.success) {
      return c.json({ error: "Invalid direct task payload" }, 400);
    }
    if (parseTaskImages(payload.data.body).ids.length > taskImageLimit) {
      return c.json({ error: "Too many task images" }, 400);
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
      const verifyCommands = payload.data.verifyCommands ??
        projectDefaults?.taskDefaults?.commands.split(/\r?\n/).map(command => command.trim()).filter(Boolean) ?? [];
      const adaptive = settings.dynamicStrategy && payload.data.collaborationMode !== "development" &&
        !(payload.data.collaborationMode === "sequential" && resolvedCollaborators.some(m => m.collaborator.duty));
      const strategy = payload.data.strategy ?? (adaptive
        ? projectDefaults?.taskDefaults?.strategy ?? goalStrategy(payload.data.body, verifyCommands.join("\n"))
        : "quick");
      const automatic = adaptive && (payload.data.automatic ||
        (!payload.data.strategy && !projectDefaults?.taskDefaults?.strategy));
      const reviewAfterRepair = automatic && strategy === "quick" &&
        isCheckedAdjustment(payload.data.body, verifyCommands.join("\n"));
      const collaborationMode = resolveTeamMode(payload.data.collaborationMode, resolvedCollaborators, strategy);
      const baseline = payload.data.baselineTaskId ? await tasks.getTask(payload.data.baselineTaskId) : undefined;
      if (payload.data.baselineTaskId && (strategy !== "analysis" || !payload.data.projectId ||
          !baseline || baseline.projectId !== payload.data.projectId || baseline.mode !== "direct" ||
          !baseline.execution?.findings?.length || baseline.status === "running")) {
        return c.json({ error: "Select a completed inspection from this project." }, 400);
      }
      if ((collaborationMode === "development" && strategy !== "quick") ||
          (collaborationMode === "smart" && strategy === "pair")) {
        throw new Error("Incompatible collaboration mode and task strategy.");
      }
      const executorLabel =
        resolvedCollaborators.length > 1
          ? resolvedCollaborators.map((entry) => entry.collaborator.label).join(" + ")
          : primary.executor.executorLabel;
      const task = await tasks.createDirectTask({
        execution: {
          ...(baseline ? { findings: structuredClone(baseline.execution?.findings) } : {}),
          ...(reviewAfterRepair ? { reviewAfterRepair: true } : {}),
          strategy, isolated: !["analysis", "plan"].includes(strategy) &&
            (collaborationMode === "development" || payload.data.isolated), pending: [],
          ...(["analysis", "plan"].includes(strategy) ? {
            implementation: { isolated: payload.data.isolated, commands: verifyCommands }
          } : {}),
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
        verifyCommands: ["analysis", "plan"].includes(strategy) ? [] : verifyCommands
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

      if (payload.data.decisions && (existing.mode !== "direct" || !existing.execution || existing.status === "running")) {
        return c.json({ error: "Edit decisions on an idle direct task." }, 409);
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
        const collaborationMode = resolveTeamMode(payload.data.collaborationMode ?? existing.collaborationMode,
          resolvedCollaborators, existing.execution?.strategy);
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
        ...(payload.data.decisions && existing.execution ? {
          execution: { ...existing.execution, decisions: [...new Set(payload.data.decisions)] }
        } : {}),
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
    try {
      if (existing?.execution?.workspace) {
        await removeWorkspace(existing.execution.workspace).catch(() => undefined);
        await tasks.updateTask({
          id: existing.id,
          execution: { ...existing.execution, workspace: undefined, checkpoints: [], isolated: false }
        });
      }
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

      if (task.execution?.pending.length) return c.json({ error: "Resolve pending instructions first." }, 409);
      if (task.status !== "pending_acceptance") {
        return c.json({ error: "Task is not pending acceptance" }, 409);
      }

      const body = await c.req.text();
      const input = z.object({
        reviewedRevision: z.string().min(1).optional(),
        force: z.boolean().optional()
      }).strict()
        .safeParse(body === "" ? {} : await c.req.json().catch(() => null));
      if (!input.success) return c.json({ error: "Invalid acceptance request" }, 400);
      const execution = task.execution;
      const ws = execution?.workspace;
      const verified = execution?.verifiedTree;
      let reviewedTree: string | undefined;
      if (ws || (execution?.directory && verified)) {
        const directory = (await getProjectDefaults(task))?.workspacePath;
        if (ws) await checkWorkspace(ws, directory);
        const path = ws?.path ?? await checkedDirectory(directory);
        if (!ws && path !== execution?.directory) return c.json({ error: "Project directory changed." }, 409);
        if (!verified) return c.json({ error: "Run again to verify this version." }, 409);
        const current = await workspaceTree(path);
        if (current !== verified) {
          const quick = await canRecheckTask(task, path, current);
          const commands = task.verifyCommands?.length;
          const { manual, ...changes } = await acceptanceChanges(path, verified, current,
            quick && !commands && !ws?.applied ? ws?.base : undefined);
          const revision = [task.updatedAt, verified, current].join("/");
          const confirmed = input.data.reviewedRevision === revision && (manual || Boolean(input.data.force));
          if (!confirmed) {
            return c.json({
              error: "Code changed since verification. Review changes before acceptance.",
              review: { ...changes, revision, action: manual ? "manual" : quick && commands ? "verify" : "rerun" }
            }, 409);
          }
          if (await workspaceTree(path) !== current) return c.json({ error: "Task changed. Refresh before acceptance." }, 409);
          reviewedTree = current;
        }
      }
      if (input.data.reviewedRevision && !reviewedTree) {
        return c.json({ error: "Task changed. Refresh before acceptance." }, 409);
      }
      let acceptedTask = await tasks.updateTaskStatus({
        id: task.id,
        expectedUpdatedAt: task.updatedAt,
        reviewedTree,
        status: "completed"
      });

      if (acceptedTask.mode === "direct") {
        await dispatchProjectPublishers({
          event: "task.accepted", title: task.title, projectId: task.projectId,
          summary: "Direct Task accepted.", branchSlug: task.id,
          delivery: ws && verified && !execution?.snapshot && !reviewedTree
            ? { tree: verified, base: ws.base, root: ws.root } : undefined
        });
      }
      if (ws?.applied && acceptedTask.execution) {
        await removeWorkspace(ws).catch(() => undefined);
        acceptedTask = await tasks.updateTask({
          id: acceptedTask.id,
          execution: {
            ...acceptedTask.execution,
            workspace: undefined,
            isolated: false,
            directory: ws.root,
            checkpoints: []
          }
        });
      }
      return c.json({ task: acceptedTask });
    } catch (error) {
      return c.json({ error: getErrorMessage(error) }, 400);
    }
  });
}
