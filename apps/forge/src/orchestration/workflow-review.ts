import type { NodeRun } from "@forge/db";
import type { TaskWorkflowRunnerInput, RetryFailedNodeRunInput, ReviewNodeRunInput } from "./workflow-runner-types.js";

function retainedAttempts(node: NodeRun) {
  const trace = [...(node.trace ?? [])];
  const seen = new Set(trace.map(item => /^attempt:(\d+):/.exec(item.id)?.[1]));
  for (let attempt = 1; attempt <= node.attemptCount; attempt++) {
    if (!seen.has(String(attempt))) trace.push({
      id: "attempt:" + attempt + ":unknown", kind: "status", status: "failed", title: "Usage unavailable"
    });
  }
  return trace;
}

export function createReviewActions({ tasks, workflowRuns }: Pick<TaskWorkflowRunnerInput, "tasks" | "workflowRuns">) {
  async function prepareRetry(input: RetryFailedNodeRunInput) {
    const currentNodeRuns = await workflowRuns.listNodeRuns(input.workflowRun.id);
    const targetNodeRun = currentNodeRuns.find(
      (nodeRun) => nodeRun.id === input.nodeRunId
    );

    if (!targetNodeRun) {
      throw new Error(`Node Run not found: ${input.nodeRunId}`);
    }

    if (targetNodeRun.status !== "failed" && targetNodeRun.status !== "blocked") {
      throw new Error("Only failed or blocked Workflow Nodes can be retried");
    }

    const statusByNodeId = new Map(
      currentNodeRuns.map((nodeRun) => [nodeRun.nodeId, nodeRun.status])
    );
    const unfinishedDependency = targetNodeRun.dependsOn.find(
      (dependency) => statusByNodeId.get(dependency) !== "succeeded"
    );

    if (unfinishedDependency) {
      throw new Error(
        `Workflow Node dependency is not complete: ${unfinishedDependency}`
      );
    }

    const retryNodeIds = collectNodeRunDescendantIds(
      currentNodeRuns,
      targetNodeRun.nodeId
    );
    if (input.workflowRun.hasDirectPlan) {
      const failed = input.workflow.nodes.find(node => node.id === targetNodeRun.nodeId);
      if (!failed?.instruction || currentNodeRuns.some(node =>
        retryNodeIds.has(node.nodeId) && node.status === "succeeded")) {
        throw new Error("Workflow Run is no longer retryable");
      }
      failed.instruction.text += "\n\nRetry this step only. Inspect existing work first. Preserve completed steps and do not repeat external side effects.";
    }
    retryNodeIds.add(targetNodeRun.nodeId);

    for (const nodeRun of currentNodeRuns) {
      if (retryNodeIds.has(nodeRun.nodeId)) {
        await workflowRuns.updateNodeRunStatus({
          attemptCount: 0,
          trace: retainedAttempts(nodeRun),
          errorMessage: null,
          finishedAt: null,
          id: nodeRun.id,
          output: null,
          status: "queued",
          verificationOutput: null
        });
      }
    }

    const workflowRun = await workflowRuns.updateWorkflowRunStatus({
      id: input.workflowRun.id,
      status: "running"
    });
    await tasks.updateTaskStatus({
      id: input.task.id,
      status: "running"
    });

    return workflowRun;
  }

  async function applyReview(input: ReviewNodeRunInput) {
    const currentNodeRuns = await workflowRuns.listNodeRuns(input.workflowRun.id);
    const targetNodeRun = currentNodeRuns.find(
      (nodeRun) => nodeRun.id === input.nodeRunId
    );

    if (!targetNodeRun) {
      throw new Error(`Node Run not found: ${input.nodeRunId}`);
    }

    if (targetNodeRun.status !== "reviewing") {
      throw new Error("Only Workflow Nodes awaiting review can be reviewed");
    }

    if (input.decision === "approve") {
      await workflowRuns.updateNodeRunStatus({
        errorMessage: null,
        finishedAt: new Date().toISOString(),
        id: targetNodeRun.id,
        reviewFeedback: input.feedback?.trim() || null,
        status: "succeeded"
      });

      return input.workflowRun;
    }

    const targetNode = input.workflow.nodes.find(
      (node) => node.id === targetNodeRun.nodeId
    );
    const feedback = input.feedback?.trim() || "Changes requested by human reviewer.";
    const retryTargetNodeId = targetNode?.exit.retryTargetNodeId ?? targetNodeRun.nodeId;
    const resetIds = collectNodeRunDescendantIds(currentNodeRuns, retryTargetNodeId);
    resetIds.add(retryTargetNodeId);

    for (const nodeRun of currentNodeRuns) {
      if (!resetIds.has(nodeRun.nodeId)) {
        continue;
      }

      await workflowRuns.updateNodeRunStatus({
        attemptCount: 0,
        trace: retainedAttempts(nodeRun),
        errorMessage: null,
        finishedAt: null,
        id: nodeRun.id,
        output: null,
        reviewFeedback: nodeRun.nodeId === retryTargetNodeId ? feedback : null,
        status: "queued",
        verificationOutput: null
      });
    }

    const workflowRun = await workflowRuns.updateWorkflowRunStatus({
      id: input.workflowRun.id,
      status: "running"
    });
    await tasks.updateTaskStatus({
      id: input.task.id,
      status: "running"
    });

    return workflowRun;
  }

  return { prepareRetry, applyReview };
}

export function collectNodeRunDescendantIds(nodeRuns: NodeRun[], nodeId: string) {
  const descendants = new Set<string>();
  let changed = true;

  while (changed) {
    changed = false;

    for (const candidate of nodeRuns) {
      if (
        !descendants.has(candidate.nodeId) &&
        candidate.dependsOn.some(
          (dependency) => dependency === nodeId || descendants.has(dependency)
        )
      ) {
        descendants.add(candidate.nodeId);
        changed = true;
      }
    }
  }

  return descendants;
}
