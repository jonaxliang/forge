import { normalizeArtifactOutput } from "@forge/core";
import type { Requirement, Task, WorkflowFile, WorkflowFileMetadata, WorkflowNodeOutput, WorkflowRunWithNodes } from "@forge/sdk";
import { getRequirementFinalTask } from "../tasks";
import {
  getOrderedNodeRuns,
  getOrderedWorkflowRuns,
  getWorkflowOutputLabel,
  parseWorkflowDefinition
} from "../workflows";

export type ArtifactPreviewDialogState = {
  content: string;
  format: string;
  label: string;
  requirementTitle?: string;
  taskTitle?: string;
} | null;

function getWorkflowArtifactDescription(
  artifact: WorkflowFile["artifacts"][number] | undefined
) {
  const description = (artifact as { description?: unknown } | undefined)
    ?.description;

  return typeof description === "string" && description.trim()
    ? description.trim()
    : artifact?.path ?? "";
}

function getWorkflowArtifactFormat(
  artifact: WorkflowFile["artifacts"][number] | undefined,
  label: string
) {
  if (artifact?.type) {
    return artifact.type === "markdown" ? "markdown" : artifact.type;
  }

  const extension = label.split(".").at(-1)?.toLowerCase() ?? "";

  if (extension === "md" || extension === "markdown") {
    return "markdown";
  }
  if (extension === "json" || extension === "patch") {
    return extension;
  }

  return "markdown";
}

export function getArtifactFormatDisplayName(format: string) {
  return format === "markdown" ? "Markdown" : format.toUpperCase();
}

export function getArtifactFileBadge(format: string, label: string) {
  if (format === "markdown" || label.toLowerCase().endsWith(".md")) {
    return "MD";
  }

  return getArtifactFormatDisplayName(format);
}

function getWorkflowArtifactLabel({
  artifact,
  artifactId,
  fallback,
  output
}: {
  artifact: WorkflowFile["artifacts"][number] | undefined;
  artifactId: string;
  fallback: string;
  output: WorkflowNodeOutput | string | undefined;
}) {
  if (artifact?.path) {
    return artifact.path;
  }

  if (artifactId) {
    return artifact?.type === "markdown" ? `${artifactId}.md` : `artifact:${artifactId}`;
  }

  return output ? getWorkflowOutputLabel(output) : fallback;
}

type WorkflowRunAcceptanceArtifact = {
  description: string;
  format: string;
  id: string;
  label: string;
  output: string;
};

export function getWorkflowRunAcceptanceArtifact(
  run: WorkflowRunWithNodes,
  workflowFile: WorkflowFileMetadata | undefined
): WorkflowRunAcceptanceArtifact {
  const workflow = workflowFile
    ? parseWorkflowDefinition(workflowFile.definition)
    : null;
  const orderedNodeRuns = getOrderedNodeRuns(run);
  const finalOutputNodeRun =
    [...orderedNodeRuns]
      .reverse()
      .find((nodeRun) => nodeRun.status === "succeeded" && nodeRun.output) ??
    [...orderedNodeRuns].reverse().find((nodeRun) => nodeRun.status === "succeeded") ??
    orderedNodeRuns.at(-1) ??
    null;
  const nodeDefinition = finalOutputNodeRun
    ? workflow?.nodes.find((node) => node.id === finalOutputNodeRun.nodeId)
    : null;
  const primaryOutput = nodeDefinition?.outputs.at(-1);
  const artifactId =
    primaryOutput && typeof primaryOutput !== "string" && "artifact" in primaryOutput
      ? primaryOutput.artifact
      : "";
  const artifact = artifactId
    ? workflow?.artifacts.find((candidate) => candidate.id === artifactId)
    : undefined;
  const label = getWorkflowArtifactLabel({
    artifact,
    artifactId,
    fallback: finalOutputNodeRun?.nodeId ?? workflowFile?.name ?? "",
    output: primaryOutput
  });
  const content =
    typeof finalOutputNodeRun?.output === "string"
      ? normalizeArtifactOutput(finalOutputNodeRun.output)
      : "";

  return {
    description: getWorkflowArtifactDescription(artifact),
    format: getWorkflowArtifactFormat(artifact, label),
    id: `${run.workflowRun.id}:${finalOutputNodeRun?.id ?? "artifact"}`,
    label,
    output: content
  };
}

export function getProjectArtifacts({
  projectRequirements,
  projectTasks,
  workflowFiles,
  workflowRunsByTaskId
}: {
  projectRequirements: Requirement[];
  projectTasks: Task[];
  workflowFiles: WorkflowFileMetadata[];
  workflowRunsByTaskId: Record<string, WorkflowRunWithNodes[]>;
}) {
  const artifacts: Array<
    WorkflowRunAcceptanceArtifact & {
      requirementId: string;
      requirementTitle: string;
      taskId: string;
      taskTitle: string;
      updatedAt: string;
    }
  > = [];

  if (!projectRequirements.length) return artifacts;

  const tasksByRequirement = new Map<string, Task[]>();
  for (const task of projectTasks) {
    const { requirementId } = task;
    const group = tasksByRequirement.get(requirementId);
    if (group) group.push(task);
    else tasksByRequirement.set(requirementId, [task]);
  }

  for (const requirement of projectRequirements) {
    const linkedTasks = tasksByRequirement.get(requirement.id);
    if (!linkedTasks) continue;
    const finalTask = getRequirementFinalTask(linkedTasks);
    const finalRun = finalTask
      ? getOrderedWorkflowRuns(workflowRunsByTaskId[finalTask.id] ?? []).find(
          (run) => run.workflowRun.status === "succeeded"
        )
      : undefined;
    const workflowFile = finalRun
      ? workflowFiles.find(
          (candidate) => candidate.id === finalRun.workflowRun.workflowFileId
        )
      : undefined;
    const artifact = finalRun
      ? getWorkflowRunAcceptanceArtifact(finalRun, workflowFile)
      : null;

    if (!finalTask || !finalRun || !artifact || !artifact.output) {
      continue;
    }

    artifacts.push({
      ...artifact,
      requirementId: requirement.id,
      requirementTitle: requirement.title,
      taskId: finalTask.id,
      taskTitle: finalTask.title,
      updatedAt: finalRun.workflowRun.updatedAt
    });
  }

  return artifacts.sort(
    (left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt)
  );
}
