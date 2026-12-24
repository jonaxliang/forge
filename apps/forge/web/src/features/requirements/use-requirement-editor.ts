import { useState } from "react";
import type { Requirement } from "@forge/sdk";

type PendingRequirementAction = {
  kind: "delete" | "reset";
  requirementId: string;
} | null;

export function useRequirementEditor(
  requirements: Requirement[],
  initialEditingRequirementId: string,
  initialClarificationRequirementId: string,
  initialRequirementAcceptanceDialog: string
) {
  const [editingRequirementId, setEditingRequirementId] = useState(
    initialEditingRequirementId
  );
  const [clarificationRequirementId, setClarificationRequirementId] = useState(
    initialClarificationRequirementId
  );
  const [clarificationAnswers, setClarificationAnswers] = useState<
    Record<string, string>
  >({});
  const [requirementTitle, setRequirementTitle] = useState("");
  const [requirementBody, setRequirementBody] = useState("");
  const [selectedRequirementWorkflowId, setSelectedRequirementWorkflowId] =
    useState("");
  const [pendingRequirementAction, setPendingRequirementAction] =
    useState<PendingRequirementAction>(null);
  const [
    requirementAcceptanceDialogRequirementId,
    setRequirementAcceptanceDialogRequirementId
  ] = useState(initialRequirementAcceptanceDialog);
  const [acceptance, setAcceptance] = useState<{
    requirementId: string;
    busy: boolean;
    error?: string;
  } | null>(null);
  const [autoLoopBusyRequirementIds, setAutoLoopBusyRequirementIds] = useState<
    Set<string>
  >(() => new Set());
  const activeClarificationRequirement = clarificationRequirementId
    ? requirements.find(
        (requirement) => requirement.id === clarificationRequirementId
      )
    : undefined;

  return {
    editingRequirementId, setEditingRequirementId, clarificationRequirementId,
    setClarificationRequirementId, clarificationAnswers, setClarificationAnswers,
    requirementTitle, setRequirementTitle, requirementBody, setRequirementBody,
    selectedRequirementWorkflowId, setSelectedRequirementWorkflowId,
    pendingRequirementAction, setPendingRequirementAction, requirementAcceptanceDialogRequirementId,
    setRequirementAcceptanceDialogRequirementId, acceptance, setAcceptance, autoLoopBusyRequirementIds,
    setAutoLoopBusyRequirementIds, activeClarificationRequirement
  };
}
