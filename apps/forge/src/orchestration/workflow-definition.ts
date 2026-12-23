import { type WorkflowFile, workflowFileSchema, readLegacyWorkflowScope } from "@forge/core";

export function isTaskWorkflowDefinition(definition: string) {
  const scope = readLegacyWorkflowScope(definition);
  if (scope !== null) return scope === "task";
  try {
    const value = JSON.parse(definition);
    return value?.version === "1.1" && !("scope" in value) && workflowFileSchema.safeParse(value).success;
  } catch {
    return false;
  }
}

export function parseRunnableWorkflowDefinition(definition: string): WorkflowFile {
  return workflowFileSchema.parse(
    normalizeStoredWorkflowDefinition(JSON.parse(definition))
  );
}

function normalizeStoredWorkflowDefinition(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return value;
  }

  const workflow = value as Record<string, unknown>;
  const nodes = Array.isArray(workflow.nodes) ? workflow.nodes : [];
  const hasLegacyNodeFields = nodes.some((node) => {
    if (!node || typeof node !== "object" || Array.isArray(node)) {
      return false;
    }

    const record = node as Record<string, unknown>;

    return (
      "executor" in record ||
      (Array.isArray(record.outputs) &&
        record.outputs.some((output) => typeof output === "string"))
    );
  });
  const isLegacyTaskWorkflow =
    workflow.scope === "task" || hasLegacyNodeFields;
  const { scope: _legacyScope, ...normalizedWorkflow } = workflow;
  void _legacyScope;

  return {
    ...normalizedWorkflow,
    ...(isLegacyTaskWorkflow && workflow.version === undefined
      ? { version: "1.1" }
      : {}),
    ...(Array.isArray(workflow.nodes)
      ? {
          nodes: workflow.nodes.map((node) =>
            normalizeStoredWorkflowNode(node, isLegacyTaskWorkflow)
          )
        }
      : {})
  };
}

function normalizeStoredWorkflowNode(
  value: unknown,
  isLegacyTaskWorkflow: boolean
): unknown {
  if (
    !isLegacyTaskWorkflow ||
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    return value;
  }

  const { executor: _legacyExecutor, outputs, ...node } =
    value as Record<string, unknown>;
  void _legacyExecutor;

  return {
    ...node,
    ...(outputs === undefined
      ? {}
      : {
          outputs: normalizeStoredWorkflowOutputs(outputs)
        })
  };
}

function normalizeStoredWorkflowOutputs(outputs: unknown): unknown {
  if (!Array.isArray(outputs)) {
    return outputs;
  }

  return outputs.map((output) =>
    typeof output === "string" ? { kind: "file", ref: output } : output
  );
}
