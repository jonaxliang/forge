import type { WorkflowFile, WorkflowRunWithNodes } from "@forge/sdk";
import type { getMessages } from "../../i18n";

type Messages = ReturnType<typeof getMessages>;

export function getOrderedNodeRuns(run: WorkflowRunWithNodes) {
  return [...run.nodeRuns].sort((left, right) => left.sortOrder - right.sortOrder);
}

function getWorkflowRunSortTimestamp(run: WorkflowRunWithNodes) {
  return Date.parse(run.workflowRun.updatedAt || run.workflowRun.createdAt);
}

export function getOrderedWorkflowRuns(runs: WorkflowRunWithNodes[]) {
  return [...runs].sort((left, right) => {
    const timestampDifference =
      getWorkflowRunSortTimestamp(right) - getWorkflowRunSortTimestamp(left);

    if (timestampDifference !== 0) {
      return timestampDifference;
    }

    return right.workflowRun.id.localeCompare(left.workflowRun.id);
  });
}

function getWorkflowRunFocusNodeRun(run: WorkflowRunWithNodes) {
  const orderedNodeRuns = getOrderedNodeRuns(run);

  return (
    orderedNodeRuns.find((nodeRun) => nodeRun.status === "running") ??
    orderedNodeRuns.find((nodeRun) => nodeRun.status === "failed") ??
    orderedNodeRuns.find((nodeRun) => nodeRun.status === "queued") ??
    orderedNodeRuns.at(-1) ??
    null
  );
}

export function getWorkflowRunProgress(
  run: WorkflowRunWithNodes,
  workflow: WorkflowFile | null
) {
  const focusNodeRun = getWorkflowRunFocusNodeRun(run);
  const orderedNodeRuns = getOrderedNodeRuns(run);
  const workflowNodeCount = workflow?.nodes.length ?? 0;
  const total = Math.max(workflowNodeCount, orderedNodeRuns.length);

  if (!focusNodeRun || total === 0) {
    return { current: 0, focusNodeRun, total };
  }

  const workflowIndex =
    workflow?.nodes.findIndex((node) => node.id === focusNodeRun.nodeId) ?? -1;
  const nodeRunIndex = orderedNodeRuns.findIndex(
    (nodeRun) => nodeRun.id === focusNodeRun.id
  );
  const current = (workflowIndex >= 0 ? workflowIndex : nodeRunIndex) + 1;

  return { current, focusNodeRun, total };
}

export function getWorkflowRunNoProcessDetailsMessage(
  nodeRun: WorkflowRunWithNodes["nodeRuns"][number],
  messages: Messages
) {
  if (nodeRun.status === "running") {
    return messages.workspace.workflowRunRunningNoProcessDetails;
  }

  if (nodeRun.status === "failed") {
    return messages.workspace.workflowRunFailedNoProcessDetails;
  }

  if (nodeRun.status === "succeeded") {
    return messages.workspace.workflowRunSucceededNoProcessDetails;
  }

  return messages.workspace.workflowRunNoProcessDetails;
}
