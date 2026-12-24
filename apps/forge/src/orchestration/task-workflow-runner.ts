import { canCancelWorkflowRun, getRunnableNodeRuns, type WorkflowNode } from "@forge/core";
import type { NodeRun, Task } from "@forge/db";
import { getErrorMessage } from "../shared/errors.js";
import { createParallelWorkspaces } from "./parallel-workspaces.js";
import { createNodeExecution } from "./workflow-node-execution.js";
import { createReviewActions } from "./workflow-review.js";
import { reconcileFindings } from "./task-findings.js";
import type {
  AdvanceTaskWorkflowRunInput, ExecuteNodeAndAdvanceInput, ExecutorAssignment,
  FailWorkflowRunInput, RetryFailedNodeRunInput, ReviewNodeRunInput, TaskDependencyOutput,
  TaskWorkflowRunnerEvent, TaskWorkflowRunnerInput
} from "./workflow-runner-types.js";

export type {
  ExecutorAssignment, NodeExecutionProgress, NodeExecutionResult, TaskDependencyOutput,
  TaskWorkflowNodeExecutorInput, TaskWorkflowNodeExecutor, TaskWorkflowExitEvaluatorInput,
  TaskWorkflowExitEvaluator, TaskWorkflowRunnerEvent
} from "./workflow-runner-types.js";

export function serializeExecutorAssignments(
  executorAssignments: Map<string, ExecutorAssignment>
) {
  return Object.fromEntries(executorAssignments.entries());
}

export function readExecutorAssignments(payload: unknown) {
  if (!payload || typeof payload !== "object") {
    return {};
  }

  const assignments = (payload as { executorAssignments?: unknown })
    .executorAssignments;

  if (!assignments || typeof assignments !== "object" || Array.isArray(assignments)) {
    return {};
  }

  return assignments as Record<string, ExecutorAssignment>;
}

export function getWorkflowRunOutcome(nodes: NodeRun[]) {
  if (nodes.length > 0 && nodes.every(node => node.status === "succeeded" || node.status === "skipped")) {
    return "succeeded";
  }
  if (nodes.some(node => node.status === "failed" || node.status === "blocked")) {
    return "failed";
  }
  return null;
}

export function createTaskWorkflowRunner(options: TaskWorkflowRunnerInput) {
  const { onWorkflowEvent, tasks, workflowRuns } = options;
  const activeControllers = new Map<string, Set<AbortController>>();
  const development = new Map<string, Awaited<ReturnType<typeof createParallelWorkspaces>>>();
  const advanceLocks = new Map<string, Promise<unknown>>();
  const { prepareRetry, applyReview } = createReviewActions(options);
  const executeNodeAndAdvance = createNodeExecution({
    ...options, activeControllers, advanceTaskWorkflowRun, emitWorkflowEvent, failTaskWorkflowRun,
    async taskNodeExecutor(input) {
      if (input.workflowFile.id === "direct-task" && input.node.type === "development-merge") {
        const group = development.get(input.workflowRun.id);
        if (!group) throw new Error("Parallel workspaces unavailable. Restart the task.");
        await group.merge(input.signal);
        return input.nodeRuns.filter(run => input.node.dependsOn.includes(run.nodeId))
          .map(run => `## ${run.nodeId}\n${run.output ?? ""}`).join("\n\n");
      }
      return options.taskNodeExecutor(input);
    }
  });

  async function runDevelopmentBatch(inputs: ExecuteNodeAndAdvanceInput[]) {
    const { task, workflowRun, node, nodeRun } = inputs[0]!;
    const id = workflowRun.id;
    try {
      if (!task.execution?.isolated || !task.execution.workspace) {
        throw new Error("Parallel development requires an isolated task workspace.");
      }
      const group = await createParallelWorkspaces(task.execution.workspace.path, inputs.map(input => ({
        nodeId: input.node.id, paths: input.executor.scope ?? []
      })));
      development.set(id, group);
      // The last worker recursively advances the merge and verification before returning.
      await Promise.all(inputs.map(input => executeNodeAndAdvance({
        ...input, workspacePath: group.pathFor(input.node.id)
      })));
    } catch (error) {
      await failTaskWorkflowRun({ workflowRunId: id, node, nodeRun, task, errorMessage: getErrorMessage(error) });
    } finally {
      const group = development.get(id);
      development.delete(id);
      await group?.cleanup().catch(() => console.warn("Failed to remove parallel worktrees for run", id));
    }
  }

  async function withAdvanceLock<T>(
    workflowRunId: string,
    fn: () => Promise<T>
  ): Promise<T> {
    const previous = advanceLocks.get(workflowRunId) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = previous.catch(() => undefined).then(() => next);
    advanceLocks.set(workflowRunId, chained);

    await previous.catch(() => undefined);
    try {
      return await fn();
    } finally {
      release();
      if (advanceLocks.get(workflowRunId) === chained) {
        advanceLocks.delete(workflowRunId);
      }
    }
  }

  async function emitWorkflowEvent(event: TaskWorkflowRunnerEvent) {
    if (!onWorkflowEvent) {
      return;
    }

    try {
      await onWorkflowEvent(event);
    } catch {
      // Event listeners (auto-loop, publishers) should never break core workflow transitions.
    }
  }

  async function failTaskWorkflowRun(input: FailWorkflowRunInput) {
    return withAdvanceLock(input.workflowRunId, async () => {
      const run = await workflowRuns.getWorkflowRun(input.workflowRunId);
      if (run?.status !== "running") return;
      const finishedAt = new Date().toISOString();
      const updatedNodeRun = await workflowRuns.updateNodeRunStatus({
        id: input.nodeRun.id,
        ...(input.errorMessage === undefined
          ? {}
          : { errorMessage: input.errorMessage }),
        ...(input.verificationOutput === undefined
          ? {}
          : { verificationOutput: input.verificationOutput }),
        finishedAt,
        status: input.blocked ? "blocked" : "failed"
      });
      const updatedWorkflowRun = await workflowRuns.updateWorkflowRunStatus({
        id: input.workflowRunId,
        status: "failed"
      });
      if (development.has(run.id) || (run.workflowFileId === "direct-task" && input.node?.type === "development-worker")) {
        for (const controller of activeControllers.get(run.id) ?? []) controller.abort();
        for (const other of await workflowRuns.listNodeRuns(run.id)) {
          if (other.status === "running" || other.status === "queued") {
            await workflowRuns.updateNodeRunStatus({ id: other.id, status: "skipped", finishedAt,
              errorMessage: "Parallel development stopped after a failure." });
          }
        }
      }
      const resolvedTaskId = input.task?.id ?? input.taskId;
      const updatedTask = resolvedTaskId
        ? await tasks.updateTaskStatus({
            id: resolvedTaskId,
            status: "failed"
          })
        : null;

      if (updatedTask) {
        const reason = input.errorMessage ?? "Workflow node failed";
        if (input.blocked && input.node) {
          await emitWorkflowEvent({
            node: input.node,
            nodeRun: updatedNodeRun,
            reason,
            task: updatedTask,
            type: "node.blocked",
            workflowRun: updatedWorkflowRun
          });
        } else {
          await emitWorkflowEvent({
            nodeRun: updatedNodeRun,
            reason,
            task: updatedTask,
            type: "run.failed",
            workflowRun: updatedWorkflowRun
          });
        }
      }
    });
  }

  async function advanceTaskWorkflowRun(input: AdvanceTaskWorkflowRunInput) {
    const scheduled = await withAdvanceLock(input.workflowRun.id, async () => {
      const currentNodeRuns = await workflowRuns.listNodeRuns(input.workflowRun.id);
      const run = await workflowRuns.getWorkflowRun(input.workflowRun.id);
      if (run?.status !== "running") {
        return { nodeRuns: currentNodeRuns, runInputs: [] as ExecuteNodeAndAdvanceInput[] };
      }

      const outcome = getWorkflowRunOutcome(currentNodeRuns);
      if (outcome === "succeeded") {
        if (input.task.mode === "direct" && input.task.execution) {
          const findings = reconcileFindings(input.task.execution, currentNodeRuns.at(-1)?.output ?? "", run.id);
          if (findings.length || input.task.execution.selectedFindings) {
            const latest = await tasks.getTask(input.task.id);
            if (latest?.status === "running" && latest.execution) {
              await tasks.updateTask({ id: latest.id, execution: {
                ...latest.execution, findings, selectedFindings: undefined
              } });
            }
          }
        }
        const succeededRun = await workflowRuns.updateWorkflowRunStatus({
          id: input.workflowRun.id,
          status: "succeeded"
        });
        const updatedTask = await tasks.updateTaskStatus({
          id: input.task.id,
          status: "pending_acceptance"
        });
        await emitWorkflowEvent({
          task: updatedTask,
          type: "workflowRun.succeeded",
          workflowRun: succeededRun
        });
        return { nodeRuns: currentNodeRuns, runInputs: [] as ExecuteNodeAndAdvanceInput[] };
      }

      if (outcome === "failed") {
        await workflowRuns.updateWorkflowRunStatus({
          id: input.workflowRun.id,
          status: "failed"
        });
        await tasks.updateTaskStatus({
          id: input.task.id,
          status: "failed"
        });
        return { nodeRuns: currentNodeRuns, runInputs: [] as ExecuteNodeAndAdvanceInput[] };
      }

      if (currentNodeRuns.some((nodeRun) => nodeRun.status === "reviewing")) {
        return { nodeRuns: currentNodeRuns, runInputs: [] as ExecuteNodeAndAdvanceInput[] };
      }

      const runnableNodeRuns = getRunnableNodeRuns(currentNodeRuns);

      if (runnableNodeRuns.length === 0) {
        return { nodeRuns: currentNodeRuns, runInputs: [] as ExecuteNodeAndAdvanceInput[] };
      }

      const taskDependencyOutputs = await collectTaskDependencyOutputs(input.task);
      const updatedNodeRunById = new Map<string, NodeRun>();
      const preparedNodes: Array<{
        executor: ExecutorAssignment;
        node: WorkflowNode;
        nodeRun: NodeRun;
      }> = [];

      for (const candidate of runnableNodeRuns) {
        const nextNode = input.workflow.nodes.find(
          (node) => node.id === candidate.nodeId
        );

        if (!nextNode) {
          throw new Error(`Workflow Node not found: ${candidate.nodeId}`);
        }

        const executor = input.executorAssignments[nextNode.id];

        if (!executor) {
          throw new Error(`Missing executor assignment for Workflow Node ${nextNode.id}`);
        }

        const runningNodeRun = await workflowRuns.updateNodeRunStatus({
          id: candidate.id,
          startedAt: new Date().toISOString(),
          status: "running"
        });
        updatedNodeRunById.set(runningNodeRun.id, runningNodeRun);
        preparedNodes.push({
          executor,
          node: nextNode,
          nodeRun: runningNodeRun
        });
      }

      const nextNodeRuns = currentNodeRuns.map(
        (nodeRun) => updatedNodeRunById.get(nodeRun.id) ?? nodeRun
      );

      const runInputs: ExecuteNodeAndAdvanceInput[] = preparedNodes.map((prepared) => ({
        executor: prepared.executor,
        executorAssignments: input.executorAssignments,
        node: prepared.node,
        nodeRun: prepared.nodeRun,
        nodeRuns: nextNodeRuns,
        settings: input.settings,
        task: input.task,
        taskDependencyOutputs,
        workflow: input.workflow,
        workflowFile: input.workflowFile,
        workflowRun: input.workflowRun
      }));

      return { nodeRuns: nextNodeRuns, runInputs };
    });

    if (scheduled.runInputs.length === 0) {
      return scheduled.nodeRuns;
    }

    if (input.workflowFile.id === "direct-task" && scheduled.runInputs.every(item => item.node.type === "development-worker")) {
      if (input.deferModelExecution) {
        setTimeout(() => void runDevelopmentBatch(scheduled.runInputs), 0);
        return scheduled.nodeRuns;
      }
      await runDevelopmentBatch(scheduled.runInputs);
      return workflowRuns.listNodeRuns(input.workflowRun.id);
    }

    if (input.deferModelExecution) {
      for (const runInput of scheduled.runInputs) {
        setTimeout(() => {
          void executeNodeAndAdvance(runInput);
        }, 0);
      }
      return scheduled.nodeRuns;
    }

    await Promise.all(
      scheduled.runInputs.map((runInput) => executeNodeAndAdvance(runInput))
    );
    return workflowRuns.listNodeRuns(input.workflowRun.id);
  }

  async function retryFailedNodeRun(input: RetryFailedNodeRunInput) {
    const workflowRun = await withAdvanceLock(input.workflowRun.id, async () => {
      const latest = (await workflowRuns.listLatestWorkflowRuns([input.task.id])).at(-1);
      if (latest?.workflowRun.id !== input.workflowRun.id ||
          latest.workflowRun.status !== "failed") {
        throw new Error("Workflow Run is no longer retryable");
      }
      return prepareRetry(input);
    });
    return advanceTaskWorkflowRun({ ...input, workflowRun });
  }

  async function reviewNodeRun(input: ReviewNodeRunInput) {
    const workflowRun = await withAdvanceLock(input.workflowRun.id, async () => {
      const latest = (await workflowRuns.listLatestWorkflowRuns([input.task.id])).at(-1);
      if (latest?.workflowRun.id !== input.workflowRun.id ||
          latest.workflowRun.status !== "running") {
        throw new Error("Workflow Run is no longer reviewable");
      }
      return applyReview(input);
    });
    return advanceTaskWorkflowRun({ ...input, workflowRun });
  }

  async function cancelWorkflowRun(input: {
    taskId: string;
    workflowRunId: string;
  }) {
    return withAdvanceLock(input.workflowRunId, async () => {
      const latest = (await workflowRuns.listLatestWorkflowRuns([input.taskId])).at(-1);
      if (!canCancelWorkflowRun(latest?.workflowRun, input.workflowRunId)) return null;
      const cancelled = await workflowRuns.cancelWorkflowRun(input);
      if (!cancelled) return null;

      for (const controller of activeControllers.get(input.workflowRunId) ?? []) {
        controller.abort();
      }
      const task = cancelled.task ?? await tasks.updateTaskStatus({
        id: input.taskId,
        status: "cancelled"
      });
      return { ...cancelled, task };
    });
  }

  async function collectTaskDependencyOutputs(
    task: Task
  ): Promise<TaskDependencyOutput[]> {
    const dependencyOutputs: TaskDependencyOutput[] = [];

    const inputs = task.dependsOn.filter(id => !task.orderOnly?.includes(id));
    if (!inputs.length) return dependencyOutputs;
    const dependencies = await tasks.listTasksById(inputs);
    const taskById = new Map(dependencies.map(task => [task.id, task]));
    const summaries = await workflowRuns.listLatestWorkflowRuns(inputs);
    const successful = new Map(summaries
      .filter(entry => entry.workflowRun.status === "succeeded")
      .map(entry => [entry.workflowRun.taskId, entry]));

    for (const dependencyTaskId of inputs) {
      const dependencyTask = taskById.get(dependencyTaskId);
      const latest = successful.get(dependencyTaskId);
      if (!dependencyTask || !latest) continue;

      const outputs = latest.nodeRuns
        .filter(
          (nodeRun) =>
            nodeRun.status === "succeeded" &&
            typeof nodeRun.output === "string" &&
            nodeRun.output.trim().length > 0
        )
        .map((nodeRun) => ({
          nodeId: nodeRun.nodeId,
          output: nodeRun.output!,
          workflowRunId: latest.workflowRun.id
        }));

      if (outputs.length > 0) {
        dependencyOutputs.push({
          outputs,
          taskId: dependencyTask.id,
          taskTitle: dependencyTask.title
        });
      }
    }

    return dependencyOutputs;
  }

  return {
    advanceTaskWorkflowRun,
    cancelWorkflowRun,
    collectTaskDependencyOutputs,
    executeModelNodeAndAdvance: executeNodeAndAdvance,
    failTaskWorkflowRun,
    retryFailedNodeRun,
    reviewNodeRun
  };
}
