/// <reference types="vite/client" />
import softwareChangeTask from "../../../../workflows/software-change-task.wf?raw";
import researchWritingTask from "../../../../workflows/research-writing-task.wf?raw";
import creativeWritingTask from "../../../../workflows/creative-writing-task.wf?raw";
import { parseWorkflowFile, type WorkflowFile } from "@forge/core";

export type DefaultWorkflowTemplateKey =
  | "software-change-task"
  | "research-writing-task"
  | "creative-writing-task";

export type DefaultWorkflowTemplate = {
  key: DefaultWorkflowTemplateKey;
  source: string;
  workflow: WorkflowFile;
};

function createDefaultWorkflowTemplate(
  key: DefaultWorkflowTemplateKey,
  source: string
): DefaultWorkflowTemplate {
  return { key, source, workflow: parseWorkflowFile(source) };
}

export const defaultWorkflowTemplates: readonly DefaultWorkflowTemplate[] = [
  createDefaultWorkflowTemplate("software-change-task", softwareChangeTask),
  createDefaultWorkflowTemplate("research-writing-task", researchWritingTask),
  createDefaultWorkflowTemplate("creative-writing-task", creativeWritingTask)
];
