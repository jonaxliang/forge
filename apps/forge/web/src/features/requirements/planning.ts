import type { Requirement, ExecutorType, DecompositionResult } from "@forge/sdk";
import type { getMessages } from "../../i18n";

type Messages = ReturnType<typeof getMessages>;

type ClarificationPrompt = {
  questions: string[];
  summary: string;
};

export type EditableDecompositionItem = {
  id: string;
  title: string;
  body: string;
  dependsOn: string[];
  orderOnly?: string[];
  executorType: ExecutorType;
  executorLabel: string;
};

export function getRequirementStatusLabel(t: Messages, status: string) {
  const labels = t.workspace.requirementStatus as Record<string, string>;

  return labels[status] ?? status.replace(/_/g, " ");
}

export function canPlanRequirementStatus(status: string) {
  return ["draft", "init", "open", "decomposition_failed"].includes(status);
}

export function getRequirementClarificationPrompt(
  requirement: Requirement
): ClarificationPrompt | null {
  if (
    requirement.status !== "decomposition_failed" ||
    !requirement.errorMessage
  ) {
    return null;
  }

  const lines = requirement.errorMessage
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const questions = lines
    .filter((line) => line.startsWith("-"))
    .map((line) => line.replace(/^-\s*/, "").trim())
    .filter(Boolean);

  if (questions.length === 0) {
    return null;
  }

  return {
    questions,
    summary: lines.find((line) => !line.startsWith("-")) ?? ""
  };
}

export function createEditableDecompositionItems(
  decompositionResult: DecompositionResult
): EditableDecompositionItem[] {
  return decompositionResult.items.map((item) => ({
    id: item.id,
    body: item.body,
    dependsOn: item.dependsOn,
    orderOnly: item.orderOnly,
    executorLabel: item.executorLabel,
    executorType: item.executorType,
    title: item.title
  }));
}
