import type { ExecutorType, Project, WorkflowFile } from "@forge/sdk";

export function getExecutorOptionValue(
  executorType: ExecutorType,
  localCliPreset?: string | null
) {
  if (executorType === "local-cli") {
    return localCliPreset?.trim()
      ? `local-cli:${localCliPreset.trim()}`
      : "local-cli";
  }
  return "model-api";
}

export function readExecutorOptionValue(value: string): {
  executorType: ExecutorType;
  localCliPreset?: string | null;
} {
  if (value === "local-cli" || value.startsWith("local-cli:")) {
    const preset = value.startsWith("local-cli:")
      ? value.replace("local-cli:", "")
      : null;
    return {
      executorType: "local-cli",
      localCliPreset: preset || null
    };
  }

  return {
    executorType: "model-api"
  };
}

export function getProjectDefaultExecutorValue(project: Project | null) {
  return getExecutorOptionValue(
    project?.defaultExecutorType ?? "model-api",
    project?.defaultLocalCliPreset ?? null
  );
}

export function createWorkflowRunExecutorAssignments(
  workflow: WorkflowFile,
  defaultExecutorValue: string
) {
  return Object.fromEntries(
    workflow.nodes.map((node) => [node.id, defaultExecutorValue])
  );
}
