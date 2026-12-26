import { classifyRequest, getLocalCliPreset, isCheckedAdjustment, planWorkflowDag, parseTaskImages, taskImageLimit } from "@forge/core";
import { type Task, type TaskCollaborationMode, type WorkflowFileMetadata, type WorkflowRun } from "@forge/db";
import { type Hono } from "hono";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { getErrorMessage } from "../shared/errors.js";
import { diagnostic } from "../shared/diagnostics.js";
import { readExecutorAssignments, type ExecutorAssignment } from "../orchestration/task-workflow-runner.js";
import { runVerifyCommands } from "../execution/verify-runner.js";
import { capturePreview, previewDir } from "../workspace/task-preview.js";
import {
  canRecheckTask,
  checkedDirectory,
  checkWorkspace,
  createTaskWorkspace,
  rebaseWorkspace,
  removeWorkspace,
  taskPatch,
  checkpoint,
  restoreCheckpoint,
  workspaceTree,
  gitTreeIfAvailable
} from "../workspace/task-workspace.js";
import { buildDirectTaskWorkflowPlan, restoreDirectPlan, saveDirectPlan, type DirectChatHistoryTurn } from "../orchestration/direct-task-plan.js";
import { resolveSettingsForExecutor, isModelConfigured } from "../execution/providers.js";
import { readOnlyArgs } from "../execution/workflow-executor.js";
import { runDirectTaskSchema } from "./task-inputs.js";
import { type ExecutorResolver } from "../orchestration/executors.js";
import { type Services } from "../server/services.js";
import { fixedHandoff, resolveTeamMode, routeSmartTeam } from "../orchestration/collaboration.js";
import { loadRoutingHistory } from "../orchestration/routing-history.js";

export function registerDirectTaskRoutes(api: Hono, {
    coordinator,
    executionSettings,
    tasks,
    workflowRuns,
    taskWorkflowRunner,
    verifyCommandRunner,
    resolvedExitEvaluator,
    resolveTaskCollaborators,
    getProjectDefaults
  }: Services & ExecutorResolver) {
  const startingDirectories = new Set<string>();
  const startingTasks = new Set<string>();
  function releaseDirectory(root: string) {
    startingDirectories.delete(root);
    coordinator?.release("directory:" + root);
  }

  async function reserveDirectory(root: string) {
    const conflict = "Project directory in use. Wait or choose an isolated worktree.";
    if (startingDirectories.has(root)) throw new Error(conflict);
    if (coordinator && !coordinator.claim("directory:" + root)) throw new Error(conflict);
    startingDirectories.add(root);
    try {
      for (const other of await tasks.listTasks()) {
        if (other.status !== "running" || other.execution?.isolated) continue;
        const path = other.execution?.directory ?? (await getProjectDefaults(other))?.workspacePath;
        if (path && await checkedDirectory(path).catch(() => null) === root) {
          throw new Error(`Project directory in use by "${other.title.slice(0, 60)}". Wait or choose an isolated worktree.`);
        }
      }
    } catch (error) {
      releaseDirectory(root);
      throw error;
    }
  }

  api.get("/tasks/:id/preview/:image", async c => {
    const preview = (await tasks.getTask(c.req.param("id")))?.execution?.preview;
    const name = c.req.param("image");
    const match = /^([a-f0-9-]+)-(desktop|mobile)\.jpg$/.exec(name);
    if (!match || !preview || ![preview.before, preview.after].includes(match[1])) return c.notFound();
    const file = join(previewDir, name);
    if (!existsSync(file)) return c.notFound();
    return c.body(readFileSync(file), 200, { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store" });
  });

  api.post("/tasks/:id/workspace", async (c) => {
    const input = z.object({
      action: z.enum(["diff", "apply", "discard", "verify", "clear", "restore", "fork", "rebase"]),
      checkpoint: z.string().optional(),
      title: z.string().trim().min(1).optional(),
      revision: z.string().optional()
    }).safeParse(await c.req.json().catch(() => null));
    if (!input.success) return c.json({ error: "Invalid task action" }, 400);
    let reserved: string | undefined;
    try {
      const task = await tasks.getTask(c.req.param("id"));
      if (!task?.execution) return c.json({ error: "Task not found" }, 404);
      const { action, revision } = input.data;
      diagnostic("workspace.action", { taskId: task.id, action, status: task.status });
      const ws = task.execution.workspace;
      if (action === "clear") {
        return c.json({ task: await tasks.updateTask({ id: task.id, execution: { ...task.execution, pending: [] } }) });
      }
      if (task.status === "running") throw new Error("Wait for execution to finish.");
      const directory = (await getProjectDefaults(task))?.workspacePath;
      if (ws) await checkWorkspace(ws, directory);
      if (action === "apply" || (!ws && action === "verify")) {
        const root = await checkedDirectory(directory);
        await reserveDirectory(root);
        reserved = root;
      }
      if (action === "verify") {
        if (["analysis", "plan"].includes(task.execution.strategy)) throw new Error("Read-only task.");
        const cwd = await checkedDirectory(ws?.path ?? directory);
        if (!ws && task.execution.directory && task.execution.directory !== cwd) throw new Error("Project directory changed.");
        const tree = ws ? await workspaceTree(ws.path) : await gitTreeIfAvailable(cwd);
        const commands = task.verifyCommands ?? [];
        const results = await (verifyCommandRunner ?? runVerifyCommands)({ cwd, commands });
        if (results.length !== commands.length || results.some((result, i) => result.command !== commands[i])) {
          throw new Error("Missing or mismatched verification result");
        }
        const checks = results.map(({ command, passed, stdout, stderr }) => ({
          command, passed, stdout: stdout.slice(-8000), stderr: stderr.slice(-8000)
        }));
        diagnostic("workspace.verified", { taskId: task.id, count: checks.length, failed: checks.filter(r => !r.passed).length });
        const rechecked = tree && results.length && results.every(r => r.passed) && await canRecheckTask(task, cwd, tree);
        if (tree && tree !== await workspaceTree(cwd)) throw new Error("Files changed during verification.");
        if ((await tasks.getTask(task.id))?.updatedAt !== task.updatedAt) throw new Error("Task changed. Refresh before acceptance.");
        const scope = task.execution.smartReview;
        await tasks.updateTask({ id: task.id, execution: { ...task.execution, checks,
          smartReview: rechecked && scope && !scope.reviewed ? { ...scope, reviewed: task.execution.verifiedTree } : scope,
          verifiedTree: rechecked ? tree : task.execution.verifiedTree } });
        if (["pending_acceptance", "completed"].includes(task.status) && results.some(r => !r.passed)) {
          await tasks.updateTaskStatus({ id: task.id, status: "failed" });
        }
        return c.json({ results, task: await tasks.getTask(task.id) });
      }
      if (!ws) throw new Error("No isolated workspace.");
      if (action === "rebase") {
        if (["analysis", "plan"].includes(task.execution.strategy)) throw new Error("Read-only task.");
        const rebased = await rebaseWorkspace(ws);
        const checkpoints = [
          ...(task.execution.checkpoints ?? []),
          ...(rebased.backup ? [rebased.backup] : [])
        ];
        if (rebased.conflicts.length > 0) {
          const patch = await taskPatch(rebased.workspace, "diff");
          let updated = await tasks.updateTask({
            id: task.id,
            execution: {
              ...task.execution,
              checks: undefined,
              verifiedTree: undefined,
              checkpoints,
              workspace: rebased.workspace
            }
          });
          if (["pending_acceptance", "completed"].includes(updated.status)) {
            updated = await tasks.updateTaskStatus({ id: task.id, status: "failed" });
          }
          return c.json({ ...patch, conflicts: rebased.conflicts, task: updated });
        }

        const commands = task.verifyCommands ?? [];
        const results = commands.length
          ? await (verifyCommandRunner ?? runVerifyCommands)({ cwd: rebased.workspace.path, commands })
          : [];
        if (results.length !== commands.length || results.some((result, i) => result.command !== commands[i])) {
          throw new Error("Missing or mismatched verification result");
        }
        const checks = commands.length
          ? results.map(({ command, passed, stdout, stderr }) => ({
              command, passed, stdout: stdout.slice(-8000), stderr: stderr.slice(-8000)
            }))
          : task.execution.checks;
        const postVerifyTree = await workspaceTree(rebased.workspace.path);
        if (postVerifyTree !== rebased.tree) {
          throw new Error("Files changed during verification.");
        }
        const passed = results.every(r => r.passed);
        const wasVerified = task.execution.verifiedTree === rebased.preRebaseTree;
        const verifiedTree = passed && (commands.length > 0 || wasVerified) ? rebased.tree : undefined;
        if (rebased.changedBase && passed) {
          checkpoints.push(await checkpoint(rebased.workspace, "Rebased", rebased.tree));
        }
        let updated = await tasks.updateTask({
          id: task.id,
          execution: {
            ...task.execution,
            checks,
            verifiedTree,
            checkpoints,
            workspace: rebased.workspace
          }
        });
        if (!passed && ["pending_acceptance", "completed"].includes(updated.status)) {
          updated = await tasks.updateTaskStatus({ id: task.id, status: "failed" });
        }
        const patch = await taskPatch(rebased.workspace, "diff");
        return c.json({ ...patch, conflicts: [] as string[], ...(commands.length ? { results: checks } : {}), task: updated });
      }
      if (action === "fork") {
        const point = await checkpoint(ws, "Fork");
        const copy = await createTaskWorkspace(ws.root, point.commit);
        const context = [...(task.execution.context ?? [])];
        for (const run of (await workflowRuns.listWorkflowRuns(task.id)).slice(-10)) {
          const nodes = await workflowRuns.listNodeRuns(run.id);
          context.push({ user: nodes[0]?.reviewFeedback || task.body, assistant: nodes.at(-1)?.output?.slice(-4000) ?? "" });
        }
        const fork = await tasks.createDirectTask({
          title: input.data.title ?? task.title + " · Fork", body: task.body, projectId: task.projectId,
          collaborators: task.collaborators, collaborationMode: task.collaborationMode, executorType: task.executorType,
          executorLabel: task.executorLabel, localCliPreset: task.localCliPreset, verifyCommands: task.verifyCommands,
          execution: { ...task.execution, pending: [], checks: undefined, checkpoints: [], preview: undefined,
            parentId: task.id, context: context.slice(-10), verifiedTree: undefined, workspace: { ...copy, base: ws.base } }
        });
        return c.json({ task: fork }, 201);
      }
      if (action === "restore") {
        const point = task.execution.checkpoints?.find(p => p.commit === input.data.checkpoint);
        if (!point) throw new Error("Unknown checkpoint");
        const current = await taskPatch(ws, "diff");
        if (revision !== current.revision) throw new Error("Refresh task diff first.");
        const backup = await checkpoint(ws, "Before restore", current.tree);
        await restoreCheckpoint(ws, point.commit, backup.commit);
        await tasks.updateTask({ id: task.id, execution: {
          ...task.execution, checks: undefined, verifiedTree: undefined, preview: undefined,
          checkpoints: [...(task.execution.checkpoints ?? []), backup], workspace: { ...ws, applied: false }
        } });
        return c.json({ task: await tasks.updateTaskStatus({ id: task.id, status: "init" }) });
      }
      if (action === "apply" && (task.execution.pending.length || !["pending_acceptance", "completed"].includes(task.status))) {
        throw new Error("Task has not passed its checks.");
      }
      if (action === "apply" && !task.execution.verifiedTree) throw new Error("Run again to verify this version.");
      const patch = await taskPatch(ws, action, revision, task.execution.verifiedTree);
      const applied = action === "apply" ? await checkpoint(ws, "Applied", patch.tree) : undefined;
      const updated = action === "diff" ? task : await tasks.updateTask({
        id: task.id, execution: { ...task.execution, autoApplyAfterRun: undefined, workspace: applied ? { ...ws, base: applied.commit, applied: true } : undefined, checkpoints: applied ? task.execution.checkpoints : [], verifiedTree: applied ? patch.tree : undefined }
      });
      if (action === "discard" && !ws.applied && task.status === "pending_acceptance") {
        return c.json({ ...patch, task: await tasks.updateTaskStatus({ id: task.id, status: "cancelled" }) });
      }
      return c.json({ ...patch, task: updated });
    } catch (error) { return c.json({ error: getErrorMessage(error) }, 409); }
    finally { if (reserved) releaseDirectory(reserved); }
  });

  api.post("/tasks/:id/run", async (c) => {
    const payload = runDirectTaskSchema.safeParse(
      await c.req.json().catch(() => ({}))
    );

    if (!payload.success) {
      return c.json({ error: "Invalid direct task run payload" }, 400);
    }

    let reservedRoot: string | undefined;
    let starting: string | undefined;
    try {
      let task = await tasks.getTask(c.req.param("id"));
      if (!task) return c.json({ error: "Task not found" }, 404);
      const originalExecution = task.execution;
      const execution = structuredClone(originalExecution ?? { strategy: "quick" as const, isolated: false, pending: [] });
      const { phase } = payload.data;
      if (phase && (task.mode !== "direct" || task.status === "running" ||
          execution.pending.length || payload.data.consumePending || !payload.data.feedback)) {
        return c.json({ error: "Send a separate follow-up after pending instructions finish." }, 409);
      }
      if (task.status !== "running") {
        if (startingTasks.has(task.id)) return c.json({ error: "Task already starting." }, 409);
        startingTasks.add(task.id);
        starting = task.id;
      }
      if (phase) {
        const last = (await workflowRuns.listWorkflowRuns(task.id)).at(-1);
        if (!last || last.id !== phase.runId || last.status !== "succeeded" ||
            !["pending_acceptance", "completed"].includes(task.status) || execution.workspace?.applied ||
            !["analysis", "plan", "quick"].includes(execution.strategy)) {
          return c.json({ error: "Review the latest successful run before changing phase." }, 409);
        }
        const ids = [...new Set(phase.ids ?? [])];
        if (phase.action === "implement") {
          const open = execution.findings?.filter(item => item.status === "open") ?? [];
          if ((execution.findings?.length && !ids.length) || ids.some(id => !open.some(item => item.id === id))) {
            throw new Error("Choose open findings from this task.");
          }
          execution.strategy = "quick";
          execution.isolated = execution.implementation?.isolated ?? execution.isolated;
          execution.selectedFindings = ids;
        } else {
          if (execution.strategy === "quick") {
            execution.implementation = { isolated: execution.isolated, commands: task.verifyCommands ?? [] };
          }
          execution.strategy = "analysis";
          execution.selectedFindings = [];
        }
      }
      task = { ...task, execution };
      const previousDirectory = execution.workspace?.path ?? execution.directory;
      if (parseTaskImages(payload.data.feedback ?? "").ids.length > taskImageLimit) {
        return c.json({ error: "Too many images in one message" }, 400);
      }
      if (task.status === "running") {
        if (!payload.data.feedback || task.mode !== "direct") return c.json({ error: "Already running" }, 409);
        const queued = await tasks.updateTask({ id: task.id, execution: {
          ...execution, pending: [...execution.pending, payload.data.feedback]
        } });
        // The run may have finished between the status read and the queue write.
        if ((await tasks.getTask(task.id))?.status === "pending_acceptance") {
          void api.request(`/tasks/${task.id}/run`, { method: "POST", body: JSON.stringify({ consumePending: true }) });
        }
        return c.json({ task: queued, queued: true }, 202);
      }
      let consumed = 0;
      if (payload.data.consumePending) {
        if (!execution.pending.length) return c.json({ error: "Queue empty" }, 409);
        let remaining = taskImageLimit;
        for (const message of execution.pending) {
          remaining -= parseTaskImages(message).ids.length;
          if (remaining < 0) break;
          consumed++;
        }
        payload.data.feedback = execution.pending.slice(0, consumed).join("\n\n");
      }
      const settings = await executionSettings.getExecutionSettings();
      const projectDefaults = await getProjectDefaults(task);
      const requestedCollaborators =
        payload.data.collaborators ??
        (payload.data.executorType !== undefined ||
        payload.data.localCliPreset !== undefined
          ? undefined
          : task.collaborators && task.collaborators.length > 0
            ? task.collaborators
            : undefined);
      const resolvedCollaborators = await resolveTaskCollaborators(
        settings,
        requestedCollaborators,
        {
          executorType: payload.data.executorType ?? task.executorType,
          localCliPreset:
            payload.data.localCliPreset !== undefined
              ? payload.data.localCliPreset
              : task.localCliPreset
        },
        projectDefaults
      );

      if (
        resolvedCollaborators.some(
          (entry) =>
            entry.executor.executorType === "model-api" &&
            !isModelConfigured(
              resolveSettingsForExecutor(settings, entry.executor)
            )
        )
      ) {
        throw new Error(
          "Configure a Local CLI or Model API key in Settings before running tasks"
        );
      }

      const collaborationMode: TaskCollaborationMode = resolveTeamMode(
        payload.data.collaborationMode ?? task.collaborationMode, resolvedCollaborators, execution.strategy);
      if (collaborationMode === "development") {
        if (execution.strategy !== "quick") throw new Error("Parallel development requires quick execution.");
        execution.isolated = true;
      }
      const readOnly = execution.strategy === "analysis" || execution.strategy === "plan";
      const verifyCommands = readOnly ? [] : payload.data.verifyCommands ??
        (phase ? execution.implementation?.commands : undefined) ?? task.verifyCommands ?? [];
      const request = [task.body, payload.data.feedback].join("\n");
      const { category } = classifyRequest(request);
      const history = settings.dynamicStrategy && collaborationMode === "smart" && resolvedCollaborators.length > 1 &&
        category !== "complex" && !readOnly &&
        !resolvedCollaborators.some(({ collaborator }) => collaborator.duty === "execute")
        ? await loadRoutingHistory(tasks, workflowRuns, task, verifyCommands,
            body => classifyRequest(body).category === category)
        : undefined;
      const smart = collaborationMode === "smart"
        ? routeSmartTeam(resolvedCollaborators, request, readOnly, history)
        : collaborationMode === "sequential" ? fixedHandoff(resolvedCollaborators) : undefined;
      if (smart && execution.strategy === "pair") throw new Error("Paired review requires a fixed team.");
      const progressive = execution.reviewAfterRepair && execution.strategy === "quick";
      const review = execution.strategy === "loop" || execution.strategy === "pair" || Boolean(smart?.reviewer) ||
        Boolean(progressive && (payload.data.feedback?.trim() || !["single", "smart"].includes(collaborationMode) ||
          smart?.planner || smart?.primary.collaborator.objective === "quality" ||
          !isCheckedAdjustment(task.body, verifyCommands.join("\n"))));
      const reviewOnRepair = progressive && !review && !smart?.onFailure;
      for (const member of [smart?.planner, smart?.reviewer, smart?.onFailure]) {
        if (member?.executor.executorType === "local-cli") readOnlyArgs(member.executor.localCliPreset);
      }
      if (execution.strategy === "pair" && resolvedCollaborators.length !== 2) {
        throw new Error("Select exactly two models for paired review.");
      }
      if ((review || smart?.onFailure || reviewOnRepair) && !resolvedExitEvaluator) throw new Error("Review evaluator unavailable.");
      const local = resolvedCollaborators.some(entry => entry.executor.executorType === "local-cli");
      for (const [index, { executor }] of resolvedCollaborators.entries()) {
        if (executor.executorType === "local-cli" &&
          (readOnly || executor.access === "read" || collaborationMode === "parallel" ||
            ((execution.strategy === "loop" || progressive) && !smart?.reviewer) || (execution.strategy === "pair" && index === 1))) {
          readOnlyArgs(executor.localCliPreset);
        }
      }
      let switchedToMainDirectory: string | undefined;
      if (local || verifyCommands.length || execution.isolated) {
        const root = await checkedDirectory(projectDefaults?.workspacePath);
        if (execution.workspace?.applied && collaborationMode !== "development") {
          await checkWorkspace(execution.workspace, root);
          if (!execution.verifiedTree) throw new Error("Legacy workspace. Review and remove it first.");
          const appliedWorkspace = execution.workspace;
          if (!readOnly) {
            await reserveDirectory(root);
            reservedRoot = root;
          }
          await removeWorkspace(appliedWorkspace);
          execution.workspace = undefined;
          execution.isolated = false;
          execution.checkpoints = [];
          execution.directory = root;
          switchedToMainDirectory = root;
        } else {
          if (!execution.isolated && !readOnly) {
            await reserveDirectory(root);
            reservedRoot = root;
            execution.directory = root;
          }
          if (execution.workspace) {
            await checkWorkspace(execution.workspace, root);
            if (execution.workspace.applied) {
              if (!execution.verifiedTree) throw new Error("Legacy workspace. Review and remove it first.");
              execution.workspace.applied = false;
            }
          } else if (execution.isolated) {
            execution.workspace = await createTaskWorkspace(root, execution.snapshot ? "snapshot" : undefined);
            if (phase && originalExecution) {
              await tasks.updateTask({ id: task.id, execution: { ...originalExecution, workspace: execution.workspace } });
            } else task = await tasks.updateTask({ id: task.id, execution });
          }
        }
      }
      const maxRetries = payload.data.maxRetries ?? Math.max(
        review ? 2 : verifyCommands.length > 0 || smart?.onFailure ? 1 : 0, smart?.upgrades.length ?? 0);
      const existingWorkflowRuns = await workflowRuns.listWorkflowRunsWithNodes(task.id);
      if (execution.workspace) {
        const ws = execution.workspace;
        if (!ws.initialized && execution.setupCommand && !readOnly) {
          const [setup] = await (verifyCommandRunner ?? runVerifyCommands)({ cwd: ws.path, commands: [execution.setupCommand] });
          if (!setup?.passed) throw new Error("Setup failed: " + (setup?.stderr || setup?.stdout || "").slice(-2000));
          ws.initialized = true;
        }
        const point = await checkpoint(ws, "Before run " + (existingWorkflowRuns.length + 1));
        execution.checkpoints = [...(execution.checkpoints ?? []), point];
      }
      execution.preview = await capturePreview(execution, "before");
      const conversationHistory: DirectChatHistoryTurn[] = [...(execution.context ?? [])];
      let matchedResumeSessionId: string | null = null;
      const primaryExecutor = smart && !smart.planner ? smart.primary.executor
        : collaborationMode === "single" ? resolvedCollaborators[0]?.executor : null;
      const canResumePrimaryCli =
        !phase && previousDirectory === (execution.workspace?.path ?? execution.directory) &&
        primaryExecutor?.executorType === "local-cli" &&
        getLocalCliPreset(primaryExecutor.localCliPreset)?.supportsSessionResume;

      for (const [runIndex, entry] of existingWorkflowRuns.entries()) {
        const { workflowRun: existingRun, nodeRuns: existingNodeRuns } = entry;
        const firstNode = existingNodeRuns[0];
        const feedbackText = firstNode?.reviewFeedback?.trim() ?? "";
        const userText =
          runIndex === 0
            ? feedbackText
              ? `${task.body}\n\n${feedbackText}`
              : task.body
            : feedbackText;
        const assistantNode =
          existingNodeRuns.find(
            (nodeRun) =>
              nodeRun.nodeId === "synthesize" && Boolean(nodeRun.output?.trim())
          ) ??
          [...existingNodeRuns]
            .reverse()
            .find((nodeRun) => Boolean(nodeRun.output?.trim()));
        const assistantText = assistantNode?.output?.trim() ?? "";

        if (canResumePrimaryCli && primaryExecutor && runIndex === existingWorkflowRuns.length - 1) {
          const executeNode = existingNodeRuns.find((nodeRun) => nodeRun.nodeId === "execute");
          const prevAssignment = (
            existingRun.executorAssignments as Record<string, ExecutorAssignment | undefined>
          )?.execute;
          if (
            existingRun.status === "succeeded" && executeNode?.sessionId &&
            existingNodeRuns.length === 1 && executeNode.attemptCount === 1 &&
            prevAssignment?.executorType === "local-cli" &&
            prevAssignment.localCliPreset === primaryExecutor.localCliPreset &&
            prevAssignment.model === primaryExecutor.model &&
            prevAssignment.effort === primaryExecutor.effort &&
            prevAssignment.access === primaryExecutor.access &&
            (prevAssignment.role ?? null) === (primaryExecutor.role ?? null) &&
            (prevAssignment.modelConfigId ?? null) ===
              (primaryExecutor.modelConfigId ?? null)
          ) {
            matchedResumeSessionId = executeNode.sessionId;
          }
        }

        if (userText || assistantText) {
          conversationHistory.push({
            assistant: assistantText,
            user: userText
          });
        }
      }

      if (switchedToMainDirectory) {
        conversationHistory.push({
          user: "[Forge workspace transition]",
          assistant: `The isolated worktree changes have been applied to the main project directory (${switchedToMainDirectory}) and the temporary worktree has been removed. This turn is now running directly in the main project directory (${switchedToMainDirectory}).`
        });
      }

      const { directWorkflow, executorAssignments } = buildDirectTaskWorkflowPlan({
        collaborationMode: execution.strategy === "pair" ? "single" : collaborationMode,
        collaborators: resolvedCollaborators,
        smart,
        conversationHistory,
        feedback: payload.data.feedback ?? (execution.parentId ? task.title : undefined),
        maxRetries,
        resumeSessionId:
          execution.strategy === "quick" && payload.data.feedback?.trim() ? matchedResumeSessionId : null,
        task,
        verifyCommands
      });
      if (smart?.onFailure) executorAssignments.failureReviewer = { ...smart.onFailure.executor, access: "read" };
      if (smart?.reviewer) executorAssignments.reviewer = { ...smart.reviewer.executor, access: "read" };
      if (reviewOnRepair) executorAssignments.failureReviewer = { ...executorAssignments.execute!, access: "read" };
      if (review || smart?.onFailure || reviewOnRepair) {
        const exit = directWorkflow.nodes.at(-1)!.exit;
        if (review) exit.review = "model";
        exit.criteria = [
          "Check the implementation against the task and inspect the actual changes when available.",
          "Check regressions, verification evidence and unresolved risks. Give actionable feedback for any failure."
        ];
        if (execution.strategy === "pair") executorAssignments.reviewer = resolvedCollaborators[1]!.executor;
      }
      const recentTurns = payload.data.feedback ? conversationHistory.slice(resolvedCollaborators.length > 1 ? -3 : -10) : [];
      const imageIds = [...new Set([task.body, ...recentTurns.map(turn => turn.user), payload.data.feedback ?? ""]
        .flatMap(message => parseTaskImages(message).ids))].slice(-taskImageLimit);
      if (imageIds.length) {
        for (const [key, assignment] of Object.entries(executorAssignments)) {
          executorAssignments[key] = { ...assignment, imageIds };
        }
      }
      const plannedNodes = planWorkflowDag(directWorkflow);
      const syntheticWorkflowFile: WorkflowFileMetadata = {
        createdAt: new Date().toISOString(),
        definition: JSON.stringify({ ...directWorkflow, scope: "task" }),
        id: "direct-task",
        name: directWorkflow.name,
        nodeCount: plannedNodes.length,
        templateType: "builtin"
      };

      if (!readOnly) {
        const base = collaborationMode === "smart" && execution.strategy === "quick" && reservedRoot && verifyCommands.length
          ? await gitTreeIfAvailable(reservedRoot) : undefined;
        execution.smartReview = base ? { base, commands: verifyCommands } : undefined;
      }
      const { workflowRun, nodeRuns: createdNodeRuns } = await workflowRuns.createWorkflowRunWithNodes({
        directPlan: saveDirectPlan({
          ...task, execution, verifyCommands: phase && !readOnly ? verifyCommands : task.verifyCommands
        }, directWorkflow, projectDefaults?.workspacePath),
        executorAssignments,
        taskId: task.id,
        workflowFileId: syntheticWorkflowFile.id,
        nodes: plannedNodes.map((node, sortOrder) => ({
          dependsOn: node.dependsOn,
          nodeId: node.id,
          sortOrder,
          status: "queued"
        }))
      });

      if (payload.data.feedback?.trim() && createdNodeRuns[0]) {
        await workflowRuns.updateNodeRunStatus({
          id: createdNodeRuns[0].id,
          reviewFeedback: payload.data.feedback.trim(),
          status: "queued"
        });
      }

      execution.autoApplyAfterRun = payload.data.autoApplyAfterRun;
      task = await tasks.updateTask({ id: task.id, ...(phase && !readOnly ? { verifyCommands } : {}), execution: {
        ...execution, pending: execution.pending.slice(consumed),
        ...(!readOnly ? { checks: undefined, verifiedTree: undefined } : {})
      } });
      task = await tasks.updateTaskStatus({ id: task.id, status: "running" });
      const advancedNodeRuns = await taskWorkflowRunner.advanceTaskWorkflowRun({
        deferModelExecution: true,
        executorAssignments,
        settings,
        task,
        workflow: directWorkflow,
        workflowFile: syntheticWorkflowFile,
        workflowRun
      });
      const updatedTask = (await tasks.getTask(task.id)) ?? task;

      return c.json(
        {
          nodeRuns: advancedNodeRuns,
          task: updatedTask,
          workflowRun
        },
        201
      );
    } catch (error) {
      return c.json({ error: getErrorMessage(error) }, 400);
    } finally {
      if (reservedRoot) releaseDirectory(reservedRoot);
      if (starting) startingTasks.delete(starting);
    }
  });

  return async function retryDirectNode(task: Task, workflowRun: WorkflowRun, nodeRunId: string) {
    if (startingTasks.has(task.id)) throw new Error("Task already starting.");
    startingTasks.add(task.id);
    let reservedRoot: string | undefined;
    try {
      const execution = task.execution;
      if (task.mode !== "direct" || task.status !== "failed" || !execution || execution.pending.length ||
          workflowRun.status !== "failed") throw new Error("Workflow Run is no longer retryable");
      const plan = await workflowRuns.getDirectPlan(workflowRun.id);
      if (!plan) throw new Error("No saved execution plan. Start a new run.");
      const directory = (await getProjectDefaults(task))?.workspacePath;
      const workflow = restoreDirectPlan(task, plan, directory);
      const settings = await executionSettings.getExecutionSettings();
      const executorAssignments = readExecutorAssignments(workflowRun);
      if (workflow.nodes.some(node => !executorAssignments[node.id]) ||
          (workflow.nodes.some(node => node.exit.review === "model") && !resolvedExitEvaluator)) {
        throw new Error("Saved executors or review unavailable.");
      }
      for (const executor of Object.values(executorAssignments)) {
        const effective = resolveSettingsForExecutor(settings, executor);
        if (executor.executorType === "model-api" && !isModelConfigured(effective)) {
          throw new Error("Configure a Local CLI or Model API key in Settings before running tasks");
        }
      }
      if (execution.workspace) await checkWorkspace(execution.workspace, directory);
      else if (execution.directory) {
        const root = await checkedDirectory(directory);
        if (root !== execution.directory) throw new Error("Task workspace no longer matches this project.");
        await reserveDirectory(root);
        reservedRoot = root;
      }
      const workflowFile: WorkflowFileMetadata = {
        id: workflowRun.workflowFileId, createdAt: workflowRun.createdAt, name: workflow.name,
        nodeCount: workflow.nodes.length, templateType: "builtin", definition: JSON.stringify(workflow)
      };
      return await taskWorkflowRunner.retryFailedNodeRun({
        task, workflowRun, nodeRunId, workflow, workflowFile, settings, executorAssignments, deferModelExecution: true
      });
    } finally {
      startingTasks.delete(task.id);
      if (reservedRoot) releaseDirectory(reservedRoot);
    }
  };
}
