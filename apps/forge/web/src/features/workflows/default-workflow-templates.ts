/// <reference types="vite/client" />
import softwareChangeTask from "../../../../workflows/software-change-task.wf?raw";
import researchWritingTask from "../../../../workflows/research-writing-task.wf?raw";
import creativeWritingTask from "../../../../workflows/creative-writing-task.wf?raw";
import bugFixTask from "../../../../workflows/bug-fix-task.wf?raw";
import optionComparisonTask from "../../../../workflows/option-comparison-task.wf?raw";
import releaseNotesTask from "../../../../workflows/release-notes-task.wf?raw";
import { parseWorkflowFile, type WorkflowFile } from "@forge/core";

export type DefaultWorkflowTemplateKey =
  | "software-change-task"
  | "research-writing-task"
  | "creative-writing-task"
  | "bug-fix-task"
  | "option-comparison-task"
  | "release-notes-task";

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
  createDefaultWorkflowTemplate("creative-writing-task", creativeWritingTask),
  createDefaultWorkflowTemplate("bug-fix-task", bugFixTask),
  createDefaultWorkflowTemplate("option-comparison-task", optionComparisonTask),
  createDefaultWorkflowTemplate("release-notes-task", releaseNotesTask)
];
