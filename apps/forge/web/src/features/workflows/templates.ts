import { readLegacyWorkflowScope } from "@forge/core";
import type { WorkflowFile, WorkflowFileMetadata, WorkflowNodeOutput } from "@forge/sdk";
import type { getMessages } from "../../i18n";
import { defaultWorkflowTemplates } from "./default-workflow-templates";

type Messages = ReturnType<typeof getMessages>;

const defaultWorkflowTemplateNames = new Set(
  defaultWorkflowTemplates.map((template) => template.workflow.name.trim())
);

export function getWorkflowOutputLabel(output: WorkflowNodeOutput | string) {
  if (typeof output === "string") return output;
  return "artifact" in output ? `artifact:${output.artifact}` : output.ref;
}

export function parseWorkflowDefinition(definition: string): WorkflowFile | null {
  try {
    const parsed = JSON.parse(definition) as Partial<WorkflowFile>;

    if (
      typeof parsed.name !== "string" ||
      !Array.isArray(parsed.nodes)
    ) {
      return null;
    }

    return parsed as WorkflowFile;
  } catch {
    return null;
  }
}

function getWorkflowDefinitionScope(workflowFile: WorkflowFileMetadata) {
  const scope =
    getJsonWorkflowDefinitionScope(workflowFile.definition) ??
    readLegacyWorkflowScope(workflowFile.definition);

  return scope === "requirement" ? "requirement" : "task";
}

function getJsonWorkflowDefinitionScope(definition: string) {
  try {
    const parsed = JSON.parse(definition) as { scope?: unknown };

    return typeof parsed.scope === "string" ? parsed.scope : null;
  } catch {
    return null;
  }
}

export function isTaskWorkflowTemplate(workflowFile: WorkflowFileMetadata) {
  return getWorkflowDefinitionScope(workflowFile) === "task";
}

export function getVisibleWorkflowTemplates(workflowFiles: WorkflowFileMetadata[]) {
  return workflowFiles.filter(isTaskWorkflowTemplate);
}

export function templateScope(file: WorkflowFileMetadata) {
  if (file.templateType === "builtin") return "builtin";
  if (file.projectId) return "project";
  return "global";
}

export function templateScopeLabels(t: Messages) {
  return {
    builtin: t.templatePage.templateTypeLabels.builtin,
    global: t.workbench.globalScope,
    project: t.workbench.projectScope
  };
}

export function getWorkflowTemplateType(workflowFile: WorkflowFileMetadata) {
  return workflowFile.templateType === "builtin" ? "builtin" : "custom";
}

export function getWorkflowTemplateDisplayName(
  t: Messages,
  workflowFile: WorkflowFileMetadata
) {
  const parsedWorkflow = parseWorkflowDefinition(workflowFile.definition);
  const displayName = workflowFile.name.trim() || parsedWorkflow?.name.trim();

  return displayName || t.templatePage.unnamedWorkflowTemplate;
}

export function isDuplicateDefaultWorkflowTemplate(workflowFile: WorkflowFileMetadata) {
  if (getWorkflowTemplateType(workflowFile) !== "builtin") {
    return false;
  }

  const parsedWorkflow = parseWorkflowDefinition(workflowFile.definition);
  const displayName = workflowFile.name.trim() || parsedWorkflow?.name.trim() || "";

  return defaultWorkflowTemplateNames.has(displayName);
}
