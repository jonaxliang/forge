import { adjustmentFile, buildRetryContextBlock, type ExitEvaluationResult, type NodeVerificationRecord } from "@forge/core";
import type { NodeRun } from "@forge/db";
import { getErrorMessage } from "../shared/errors.js";
import { executeNodeAttempt } from "../execution/node-attempt.js";
import { resolveExecutorUsageModel } from "../execution/providers.js";
import { adjustmentEvidence, workspaceTree, checkpoint, gitTreeIfAvailable } from "../workspace/task-workspace.js";
import { capturePreview } from "../workspace/task-preview.js";
import { runVerifyCommands } from "../execution/verify-runner.js";
import { collectNodeRunDescendantIds } from "./workflow-review.js";
import { diagnoseFailure } from "./repair.js";
import { setTimeout as delay } from "node:timers/promises";
import type {
  AdvanceTaskWorkflowRunInput, ExecuteNodeAndAdvanceInput, FailWorkflowRunInput,
  TaskWorkflowRunnerInput, TaskWorkflowRunnerEvent
} from "./workflow-runner-types.js";

type NodeExecutionDependencies = Omit<TaskWorkflowRunnerInput, "onWorkflowEvent"> & {
  activeControllers: Map<string, Set<AbortController>>;
  advanceTaskWorkflowRun: (input: AdvanceTaskWorkflowRunInput) => Promise<NodeRun[]>;
  emitWorkflowEvent: (event: TaskWorkflowRunnerEvent) => Promise<void>;
  failTaskWorkflowRun: (input: FailWorkflowRunInput) => Promise<void>;
};

export function createNodeExecution({
  activeControllers, advanceTaskWorkflowRun, emitWorkflowEvent, failTaskWorkflowRun,
  exitEvaluator, resolveWorkspacePath, taskNodeExecutor, tasks, verifyCommandRunner = runVerifyCommands, workflowRuns
}: NodeExecutionDependencies) {
  async function executeNodeAndAdvance(input: ExecuteNodeAndAdvanceInput) {
    const controller = new AbortController();
    let controllers = activeControllers.get(input.workflowRun.id);
    if (!controllers) {
      controllers = new Set<AbortController>();
      activeControllers.set(input.workflowRun.id, controllers);
    }
    controllers.add(controller);

    const workspacePath =
      input.workspacePath ??
      (resolveWorkspacePath ? await resolveWorkspacePath(input.task) : null);
    const nodeTimeoutSeconds =
      input.node.exit.timeoutSeconds ?? input.settings.nodeTimeoutSeconds ?? 600;
    const timeoutMs = Math.max(1, nodeTimeoutSeconds) * 1000;

    let currentNodeRun = input.nodeRun;
    const direct = input.workflowFile.id === "direct-task";
    // Direct tasks keep the user turn in reviewFeedback, including its image references.
    let retryContext = direct ? null : currentNodeRun.reviewFeedback?.trim() || null;
    let repairSession: { executor: typeof input.executor; id: string } | undefined;
    const budget = direct && input.node.type !== "development-merge" ? input.executor.tokenBudget : undefined;
    async function checkBudget() {
      if (!budget) return;
      const runs = await workflowRuns.listNodeRuns(input.workflowRun.id);
      const used = runs.reduce((sum, node) =>
        sum + (node.trace ?? []).reduce((n, item) => n + (item.usage?.total ?? 0), 0), 0);
      if (used >= budget) throw new Error(`Token budget exhausted (${used}/${budget}).`);
    }

    try {
      while (true) {
        if (controller.signal.aborted) {
          return;
        }

        const latestRun = await workflowRuns.getWorkflowRun(input.workflowRun.id);
        if (latestRun?.status !== "running" || controller.signal.aborted) return;

        const maxDurationSeconds = input.settings.maxWorkflowDurationSeconds ?? 3600;
        if (maxDurationSeconds > 0) {
          const elapsedMs = Date.now() - Date.parse(input.workflowRun.createdAt);
          if (Number.isFinite(elapsedMs) && elapsedMs > maxDurationSeconds * 1000) {
            await failTaskWorkflowRun({
              blocked: true,
              errorMessage: `Workflow duration budget exceeded (${maxDurationSeconds}s)`,
              node: input.node,
              nodeRun: currentNodeRun,
              task: input.task,
              workflowRun: input.workflowRun,
              workflowRunId: input.workflowRun.id
            });
            return;
          }
        }

        await checkBudget();
        const attempt = currentNodeRun.attemptCount + 1;
        const assignments = input.executorAssignments;
        const progressive = direct && input.node.id === "execute" && input.task.execution?.reviewAfterRepair &&
          input.node.exit.review === "none" && assignments.failureReviewer;
        const target = progressive && attempt === 1 && adjustmentFile(input.task.body);
        const confirmAdjustment = target && workspacePath
          ? await adjustmentEvidence(workspacePath, target, input.task.body).catch(() => undefined) : undefined;
        const upgraded = direct && input.node.id === "execute" && attempt > 1
          ? assignments["upgrade-" + Math.min(attempt - 1, 2)] ?? assignments["upgrade-1"] : undefined;
        const executor = upgraded ?? input.executor;
        const previous = (currentNodeRun.trace ?? []).filter(item =>
          item.usage || /^(attempt|routing|review|repair|checks):/.test(item.id));
        const usageAttempt = previous.reduce((next, item) =>
          Math.max(next, Number(/^(?:attempt|review|repair):(\d+)/.exec(item.id)?.[1] ?? 0) + 1), attempt);
        const repairSessionId = repairSession?.executor === executor ? repairSession.id : undefined;
        repairSession = undefined;
        const previousError = currentNodeRun.errorMessage;
        currentNodeRun = await workflowRuns.updateNodeRunStatus({
          attemptCount: attempt,
          errorMessage: null,
          id: currentNodeRun.id,
          output: null,
          startedAt: new Date().toISOString(),
          status: "running",
          trace: previous
        });

        const focus = direct && input.node.id === "execute" && executor.role?.trim();
        const { output, latestTrace: attemptTrace, latestSessionId, executionError } = await executeNodeAttempt(
          taskNodeExecutor,
          workflowRuns,
          {
            ...input,
            executor: repairSessionId ? { ...executor, repairSessionId } : executor,
            node: focus ? { ...input.node, instruction: {
              text: [input.node.instruction?.text, "Focus: " + focus].join("\n")
            } } : input.node,
            nodeRun: currentNodeRun,
            retryContext,
            signal: controller.signal,
            timeoutMs,
            workspacePath
          }
        );
        if (controller.signal.aborted) return;

        const executorModel = resolveExecutorUsageModel(executor);
        const latestTrace = [...previous, ...attemptTrace.map(item => item.usage
          ? {
              ...item,
              id: "attempt:" + usageAttempt + ":" + item.id,
              usage: item.usage.model?.trim()
                ? item.usage
                : { ...item.usage, ...(executorModel ? { model: executorModel } : {}) }
            }
          : item)];
        if (direct) {
          if (upgraded || executor.duty || executor.tier || executor.objective || executor.effort || executor.model ||
              input.task.collaborationMode === "smart") {
            latestTrace.push({
              id: "routing:" + attempt, kind: "status", status: executionError === null ? "succeeded" : "failed",
              title: [upgraded ? "Retry" : input.node.description, executor.model || executor.executorLabel,
                executor.tier, executor.effort, executor.access === "read" ? "Read only" : ""].filter(Boolean).join(" · "),
              detail: upgraded ? previousError ?? undefined : undefined,
              startedAt: currentNodeRun.startedAt ?? undefined, finishedAt: new Date().toISOString()
            });
          }
        }
        if (latestTrace.length || executionError !== null) {
          currentNodeRun = await workflowRuns.updateNodeRunStatus({
            id: currentNodeRun.id, status: "running", trace: latestTrace, output
          });
        }
        async function repairDecision(message: string, review = false) {
          const failure = diagnoseFailure(message, review);
          const repeated = attempt > 1 && previous.some(entry =>
            entry.id === "repair:" + (usageAttempt - 1) + ":" + failure.fingerprint);
          const exhausted = attempt > input.node.exit.maxRetries;
          const reason = failure.stop ? failure.instruction : exhausted ? "exhausted " + input.node.exit.maxRetries + " retries"
            : repeated ? "repeated failure, automatic retries stopped" : "";
          latestTrace.push({
            id: "repair:" + usageAttempt + ":" + failure.fingerprint, kind: "status", status: "failed",
            title: "Failure · " + failure.cause, detail: reason || failure.instruction
          });
          currentNodeRun = await workflowRuns.updateNodeRunStatus({
            id: currentNodeRun.id, status: "running", trace: latestTrace
          });
          if (!reason && failure.cause === "transient") {
            await delay(Math.min(4000, 250 * 2 ** (attempt - 1)), undefined, { signal: controller.signal });
          }
          controller.signal.throwIfAborted();
          return { reason, instruction: [failure.instruction, input.node.exit.retryInstruction].filter(Boolean).join("\n") };
        }
        if (executionError !== null) {
          const repair = await repairDecision(executionError);
          if (!repair.reason) {
            retryContext = buildRetryContextBlock({
              attempt: attempt + 1,
              errorMessage: executionError,
              maxRetries: input.node.exit.maxRetries,
              retryInstruction: repair.instruction
            });
            currentNodeRun = await workflowRuns.updateNodeRunStatus({
              errorMessage: executionError,
              id: currentNodeRun.id,
              ...(!direct && { reviewFeedback: retryContext }),
              status: "queued"
            });

            if (await maybeLoopBackToTargetNode(input, currentNodeRun, retryContext)) {
              return;
            }
            continue;
          }

          await failTaskWorkflowRun({
            errorMessage: executionError + " (" + repair.reason + ")",
            node: input.node,
            nodeRun: currentNodeRun,
            task: input.task,
            workflowRun: input.workflowRun,
            workflowRunId: input.workflowRun.id
          });
          return;
        }

        const finalExecution = input.workflowFile.id === "direct-task" &&
          input.workflow.nodes.at(-1)?.id === input.node.id ? input.task.execution : undefined;
        const ws = finalExecution?.workspace;
        const checkedPath = ws?.path ?? (input.node.exit.verifyCommands?.length ? finalExecution?.directory : undefined);
        const verifiedTree = ws ? await workspaceTree(ws.path)
          : checkedPath ? await gitTreeIfAvailable(checkedPath) : undefined;
        // Step 1: Deterministic verification commands
        const verifyCommands = (input.node.exit.verifyCommands ?? []).map(command => command.trim()).filter(Boolean);
        const reported = verifyCommands.length ? await verifyCommandRunner({
          commands: verifyCommands,
          cwd: workspacePath ?? undefined,
          signal: controller.signal,
          timeoutMs
        }).catch(error => verifyCommands.map(command => ({
          command, durationMs: 0, exitCode: -1, passed: false, stdout: "",
          stderr: getErrorMessage(error)
        }))) : [];
        if (controller.signal.aborted) return;
        const verifyResults = verifyCommands.map((command, index) =>
          reported[index]?.command === command ? { ...reported[index], passed: reported[index].passed && reported[index].exitCode === 0 } : {
            command, durationMs: 0, exitCode: -1, passed: false, stdout: "",
            stderr: "Missing or mismatched verification result"
          }
        );
        const verifyPassed = verifyResults.every((result) => result.passed);
        if (direct && verifyResults.length) {
          latestTrace.push({
            id: "checks:" + usageAttempt, kind: "status", status: verifyPassed ? "succeeded" : "failed",
            title: verifyResults.filter(result => result.passed).length + "/" + verifyResults.length,
            detail: verifyResults.filter(result => !result.passed).map(result => result.command).join(", ") || undefined
          });
        }

        // Step 2: Independent model Evaluator (only when deterministic checks pass)
        let evaluation: ExitEvaluationResult | null = null;
        const confirmed = progressive && verifyPassed && verifyResults.length > 0 &&
          await confirmAdjustment?.(verifiedTree).catch(() => false);
        if (progressive && verifyPassed) {
          latestTrace.push({
            id: "decision:" + usageAttempt, kind: "status", status: "succeeded",
            title: confirmed ? "Verified single numeric change" : "Review required",
            detail: confirmed ? "First attempt passed all checks. Optional review skipped."
              : attempt > 1 ? "Review after repair" : "Change scope could not be confirmed"
          });
        }
        const failureReviewer = direct && (attempt > 1 || (progressive && !confirmed)) ? assignments.failureReviewer : undefined;
        const shouldRunEvaluator =
          verifyPassed &&
          (input.node.exit.review === "model" || Boolean(failureReviewer)) &&
          input.node.exit.criteria.length > 0 &&
          Boolean(exitEvaluator);

        if (shouldRunEvaluator && exitEvaluator) {
          await checkBudget();
          const reviewer = direct ? failureReviewer ?? assignments.reviewer ?? executor : executor;
          try {
            const result = await exitEvaluator({
              executor: reviewer,
              node: input.node,
              output,
              settings: input.settings,
              signal: controller.signal,
              task: input.task,
              verifyResults,
              workspacePath
            });
            evaluation = result;
            const reviewerModel = result.usage?.model?.trim() || resolveExecutorUsageModel(reviewer);
            latestTrace.push({
              id: "review:" + usageAttempt, kind: "status", status: result.passed ? "succeeded" : "failed",
              title: ["Review", result.usage?.model || reviewer.model || reviewer.executorLabel,
                reviewer.effort].filter(Boolean).join(" · "),
              detail: result.passed ? undefined : result.summary,
              usage: result.usage?.totalTokens === undefined ? undefined :
                { total: result.usage.totalTokens, model: reviewerModel, costUsd: result.usage.costUsd }
            });
          } catch (error) {
            latestTrace.push({
              id: "review:" + usageAttempt, kind: "status", status: "failed",
              title: ["Review failed", reviewer.model || reviewer.executorLabel, reviewer.effort].filter(Boolean).join(" · ")
            });
            evaluation = {
              feedback: getErrorMessage(error),
              failedCriteria: ["Evaluator execution failed"],
              passed: false,
              summary: `Evaluator error: ${getErrorMessage(error)}`
            };
          }
          if (controller.signal.aborted) return;
          currentNodeRun = await workflowRuns.updateNodeRunStatus({
            id: currentNodeRun.id, status: "running", trace: latestTrace
          });
        }

        if (controller.signal.aborted) return;
        const preview = finalExecution?.previewUrl ? await capturePreview(finalExecution, "after") : undefined;
        if (controller.signal.aborted) return;
        const ranPostExecutionChecks =
          verifyCommands.length > 0 || shouldRunEvaluator || Boolean(finalExecution?.previewUrl);
        if (ranPostExecutionChecks && verifiedTree && checkedPath && verifiedTree !== await workspaceTree(checkedPath)) {
          throw new Error("Files changed during verification. Run again to check this version.");
        }
        if (preview?.checked === false) {
          evaluation = { passed: false, failedCriteria: ["Browser check"], summary: "Browser check failed",
            feedback: preview.errors.join("\n") };
        }
        if (finalExecution && (verifiedTree || preview)) {
          const point = ws ? await checkpoint(ws, input.task.title, verifiedTree) : undefined;
          const latest = await tasks.getTask(input.task.id);
          if (!latest?.execution || latest.status !== "running" || controller.signal.aborted) return;
          await tasks.updateTask({ id: latest.id, execution: {
            ...latest.execution, preview,
            verifiedTree: ["analysis", "plan"].includes(finalExecution.strategy)
              ? latest.execution.verifiedTree : verifiedTree,
            checkpoints: point ? [...(latest.execution.checkpoints ?? []), point] : undefined
          } });
        }
        const verificationRecord: NodeVerificationRecord = {
          attempt,
          checkedAt: new Date().toISOString(),
          evaluation,
          verifyCommands: verifyResults
        };
        const serializedVerification =
          verifyResults.length > 0 || evaluation !== null
            ? JSON.stringify(verificationRecord)
            : null;
        const exitPassed = verifyPassed && (evaluation === null || evaluation.passed);

        if (!exitPassed) {
          const failureSummary = !verifyPassed
            ? `Deterministic verification failed (${verifyResults
                .filter((result) => !result.passed)
                .map((result) => result.command)
                .join(", ")})`
            : evaluation?.summary || "Exit criteria evaluation failed";

          const diagnostic = verifyPassed ? JSON.stringify(evaluation) : verifyResults.filter(r => !r.passed)
            .map(r => "exit " + r.exitCode + " " + r.command + "\n" + r.stderr + "\n" + r.stdout).join("\n");
          const repair = await repairDecision(diagnostic, verifyPassed);
          if (!repair.reason) {
            retryContext = buildRetryContextBlock({
              attempt: attempt + 1,
              evaluation,
              maxRetries: input.node.exit.maxRetries,
              retryInstruction: repair.instruction,
              verifyResults
            });
            if (direct && input.node.id === "execute" && latestSessionId && executor.executorType === "local-cli") {
              repairSession = { executor, id: latestSessionId };
            }
            currentNodeRun = await workflowRuns.updateNodeRunStatus({
              errorMessage: failureSummary,
              id: currentNodeRun.id,
              output,
              ...(!direct && { reviewFeedback: retryContext }),
              sessionId: latestSessionId,
              status: "queued",
              trace: latestTrace,
              verificationOutput: serializedVerification
            });

            if (await maybeLoopBackToTargetNode(input, currentNodeRun, retryContext)) {
              return;
            }
            continue;
          }

          await failTaskWorkflowRun({
            blocked: true,
            errorMessage: `${failureSummary} (${repair.reason})`,
            node: input.node,
            nodeRun: currentNodeRun,
            task: input.task,
            verificationOutput: serializedVerification,
            workflowRun: input.workflowRun,
            workflowRunId: input.workflowRun.id
          });
          return;
        }

        // Step 3: Human review gate if required
        const requiresHumanReview =
          Boolean(input.node.humanReview?.required) ||
          input.node.exit.review === "human";

        if (requiresHumanReview) {
          const reviewingNodeRun = await workflowRuns.updateNodeRunStatus({
            errorMessage: null,
            finishedAt: new Date().toISOString(),
            id: currentNodeRun.id,
            output,
            sessionId: latestSessionId,
            status: "reviewing",
            trace: latestTrace,
            verificationOutput: serializedVerification
          });
          await emitWorkflowEvent({
            node: input.node,
            nodeRun: reviewingNodeRun,
            task: input.task,
            type: "node.reviewing",
            workflowRun: input.workflowRun
          });
          return;
        }

        // Step 4: Node succeeded — advance DAG
        await workflowRuns.updateNodeRunStatus({
          errorMessage: null,
          finishedAt: new Date().toISOString(),
          id: currentNodeRun.id,
          output,
          ...(input.workflowFile.id === "direct-task"
            ? {}
            : { reviewFeedback: null }),
          sessionId: latestSessionId,
          status: "succeeded",
          trace: latestTrace,
          verificationOutput: serializedVerification
        });

        await advanceTaskWorkflowRun({
          executorAssignments: input.executorAssignments,
          settings: input.settings,
          task: input.task,
          workflow: input.workflow,
          workflowFile: input.workflowFile,
          workflowRun: input.workflowRun
        });
        return;
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        await failTaskWorkflowRun({
          nodeRun: currentNodeRun, node: input.node, task: input.task, workflowRun: input.workflowRun,
          workflowRunId: input.workflowRun.id, errorMessage: getErrorMessage(error)
        });
      }
    } finally {
      const set = activeControllers.get(input.workflowRun.id);
      if (set) {
        set.delete(controller);
        if (set.size === 0) {
          activeControllers.delete(input.workflowRun.id);
        }
      }
    }
  }

  async function maybeLoopBackToTargetNode(
    input: ExecuteNodeAndAdvanceInput,
    failedNodeRun: NodeRun,
    retryContext: string
  ): Promise<boolean> {
    const targetNodeId = input.node.exit.retryTargetNodeId;
    if (!targetNodeId || targetNodeId === input.node.id) {
      return false;
    }

    const currentNodeRuns = await workflowRuns.listNodeRuns(input.workflowRun.id);
    const resetIds = collectNodeRunDescendantIds(currentNodeRuns, targetNodeId);
    resetIds.add(targetNodeId);

    for (const nodeRun of currentNodeRuns) {
      if (!resetIds.has(nodeRun.nodeId)) {
        continue;
      }

      await workflowRuns.updateNodeRunStatus({
        errorMessage: null,
        id: nodeRun.id,
        output: nodeRun.id === failedNodeRun.id ? failedNodeRun.output : null,
        reviewFeedback:
          nodeRun.nodeId === targetNodeId ? retryContext : null,
        status: "queued"
      });
    }

    await advanceTaskWorkflowRun({
      executorAssignments: input.executorAssignments,
      settings: input.settings,
      task: input.task,
      workflow: input.workflow,
      workflowFile: input.workflowFile,
      workflowRun: input.workflowRun
    });

    return true;
  }

  return executeNodeAndAdvance;
}
