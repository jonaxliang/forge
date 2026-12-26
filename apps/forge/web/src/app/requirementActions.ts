import {
  acceptRequirement,
  createRequirement,
  createRequirementDecompositionResult,
  deleteRequirement,
  generateTasksFromDecompositionResult,
  resetRequirement,
  startRequirementAutoLoop,
  stopRequirementAutoLoop,
  updateDecompositionResult,
  updateRequirement,
  type DecompositionResult,
  type Requirement
} from "@forge/sdk";
import { type FormEvent } from "react";
import { defaultWorkflowTemplates } from "../features/workflows/default-workflow-templates";
import { errorStatus } from "../shared/components/Feedback";
import { userError } from "../shared/user-error";
import { createEditableDecompositionItems } from "../features/requirements/planning";
import {
  readExecutorOptionValue,
  resolveDefaultExecutorOptionValue
} from "../features/settings/executors";
import type { WorkbenchState } from "./useWorkbenchState";

export function requirementActions(
  {
    navigation: { setActiveWorkbenchAction, t },
    projects: { selectedProjectId, projects },
    planning: {
      requirements, setRequirements, decompositionResultByRequirementId, decompositionResults, setDecompositionResults,
      editedDecompositionSummaries, setEditedDecompositionSummaries, editedDecompositionItems,
      setEditedDecompositionItems, editedRequirementTitles, setEditedRequirementTitles,
      editedRequirementBodies, setEditedRequirementBodies, setEditingRequirementId,
      clarificationRequirementId, setClarificationRequirementId, clarificationAnswers,
      setClarificationAnswers, requirementTitle, setRequirementTitle, requirementBody,
      setRequirementBody,
      setPendingRequirementAction, setRequirementStatus, setDecompositionDialog,
      setRequirementAcceptanceDialogRequirementId, acceptance, setAcceptance,
      setSelectedDecompositionExecutorValue, setAutoLoopBusyRequirementIds,
      activeClarificationRequirement
    },
    board: { setTaskBoardStatus, dispatchTasks, setFocusedRequirementId, setWorkflowView },
    settings: { executionSettings, executorOptions }
  }: Pick<WorkbenchState, "navigation" | "projects" | "templates" | "planning" | "board" | "settings">,
  refreshWorkspaceAfterIntegration: () => Promise<void>
) {

  function clearBusy(requirementId: string) {
    setAutoLoopBusyRequirementIds(prev => {
      const next = new Set(prev);
      next.delete(requirementId);
      return next;
    });
  }

  async function saveDraftIfEdited(plan: DecompositionResult) {
    if (editedDecompositionSummaries[plan.id] === undefined && !editedDecompositionItems[plan.id]) return true;
    return savePlan(plan);
  }

  async function handleStartRequirementAutoLoop(requirementId: string) {
    setAutoLoopBusyRequirementIds((prev) => new Set(prev).add(requirementId));
    try {
      const plan = decompositionResultByRequirementId.get(requirementId);
      if (plan && requirements.some(req => req.id === requirementId && req.status === "ready_to_generate_tasks")
        && !await saveDraftIfEdited(plan)) return;
      const updated = await startRequirementAutoLoop(requirementId);
      setRequirements((prev) =>
        prev.map((req) => (req.id === updated.id ? updated : req))
      );
      await refreshWorkspaceAfterIntegration();
    } catch (error) {
      setRequirementStatus(errorStatus(error, "autoLoopStartFailed"));
    } finally {
      clearBusy(requirementId);
    }
  }

  async function handleStopRequirementAutoLoop(requirementId: string) {
    setAutoLoopBusyRequirementIds((prev) => new Set(prev).add(requirementId));
    try {
      const updated = await stopRequirementAutoLoop(requirementId);
      setRequirements((prev) =>
        prev.map((req) => (req.id === updated.id ? updated : req))
      );
    } catch (error) {
      setRequirementStatus(errorStatus(error, "autoLoopStopFailed"));
    } finally {
      clearBusy(requirementId);
    }
  }

  async function handleCreateRequirement(
    workflowMode: "dynamic" | "predefined",
    selectedId: string,
    action: "draft" | "preview" | "run",
    isolated?: boolean
  ) {
    setRequirementStatus({
      kind: "status",
      key: "runningRequirementWorkflow"
    });

    try {
      const builtin = defaultWorkflowTemplates.find(template => "builtin:" + template.key === selectedId);
      const result = await createRequirement({
        body: requirementBody,
        projectId: selectedProjectId || null,
        title: requirementTitle.trim() || requirementBody.trim().split("\n")[0].slice(0, 100),
        workflowMode,
        ...(isolated ? { isolated: true } : {}),
        ...(workflowMode === "dynamic" ? {} : builtin ? { workflowSource: builtin.source } : { workflowFileId: selectedId })
      });
      setRequirements((currentRequirements) => [
        ...currentRequirements,
        result.requirement
      ]);
      setFocusedRequirementId(result.requirement.id);
      setWorkflowView("requirements");
      setEditedRequirementTitles((currentTitles) => ({
        ...currentTitles,
        [result.requirement.id]: result.requirement.title
      }));
      setEditedRequirementBodies((currentBodies) => ({
        ...currentBodies,
        [result.requirement.id]: result.requirement.body
      }));

      setRequirementTitle("");
      setRequirementBody("");
      setActiveWorkbenchAction(null);
      setRequirementStatus({ kind: "status", key: "createdRequirement" });
      if (action === "run") await handleStartRequirementAutoLoop(result.requirement.id);
      if (action === "preview") await handleCreateDecompositionResult(result.requirement.id);
      return true;
    } catch (error) {
      setRequirementStatus(errorStatus(error, "requirementCreationFailed"));
      return false;
    }
  }

  async function handleDeleteRequirement(requirementId: string) {
    setRequirementStatus({ kind: "status", key: "deletingRequirement" });

    try {
      await deleteRequirement(requirementId);
      setRequirements((currentRequirements) =>
        currentRequirements.filter((requirement) => requirement.id !== requirementId)
      );
      setEditedRequirementTitles((currentTitles) => {
        const remainingTitles = { ...currentTitles };

        delete remainingTitles[requirementId];

        return remainingTitles;
      });
      setEditedRequirementBodies((currentBodies) => {
        const remainingBodies = { ...currentBodies };

        delete remainingBodies[requirementId];

        return remainingBodies;
      });
      setEditingRequirementId((currentRequirementId) =>
        currentRequirementId === requirementId ? "" : currentRequirementId
      );
      dispatchTasks({ type: "tasks.deleted", requirementId });
      setPendingRequirementAction(null);
      setRequirementStatus({ kind: "status", key: "deletedRequirement" });
    } catch (error) {
      setRequirementStatus(errorStatus(error, "requirementDeletionFailed"));
    }
  }

  async function handleResetRequirement(requirementId: string) {
    setRequirementStatus({ kind: "status", key: "resettingRequirement" });

    try {
      const result = await resetRequirement(requirementId);
      const removedDecompositionResultIds = new Set(
        decompositionResults
          .filter((decompositionResult) =>
            decompositionResult.requirementId === requirementId
          )
          .map((decompositionResult) => decompositionResult.id)
      );

      setRequirements((currentRequirements) =>
        currentRequirements.map((requirement) =>
          requirement.id === requirementId ? result.requirement : requirement
        )
      );
      dispatchTasks({ type: "tasks.deleted", requirementId });
      setDecompositionResults((currentResults) =>
        currentResults.filter(
          (decompositionResult) =>
            decompositionResult.requirementId !== requirementId
        )
      );
      setEditedDecompositionSummaries((currentSummaries) =>
        Object.fromEntries(
          Object.entries(currentSummaries).filter(
            ([decompositionResultId]) =>
              !removedDecompositionResultIds.has(decompositionResultId)
          )
        )
      );
      setEditedDecompositionItems((currentItems) =>
        Object.fromEntries(
          Object.entries(currentItems).filter(
            ([decompositionResultId]) =>
              !removedDecompositionResultIds.has(decompositionResultId)
          )
        )
      );
      setDecompositionDialog((currentDialog) =>
        currentDialog?.requirementId === requirementId ? null : currentDialog
      );
      setPendingRequirementAction(null);
      setRequirementStatus({ kind: "status", key: "resetRequirement" });
    } catch (error) {
      setRequirementStatus(errorStatus(error, "requirementResetFailed"));
    }
  }

  function openDecompositionDialog(requirement: Requirement) {
    if (requirement.status === "decomposing") {
      setDecompositionDialog({
        estimatedSeconds: 30,
        executorLabel: t.workspace.executorInProgressLabel,
        mode: "running",
        requirementId: requirement.id
      });
      return;
    }

    const project = projects.find(item => item.id === requirement.projectId);
    setSelectedDecompositionExecutorValue(
      resolveDefaultExecutorOptionValue(
        executorOptions,
        project ?? null,
        executionSettings
      )
    );
    setDecompositionDialog({
      estimatedSeconds: 0,
      executorLabel: "",
      mode: "select",
      requirementId: requirement.id
    });
  }

  function openClarificationDialog(requirement: Requirement) {
    setClarificationAnswers((currentAnswers) => ({
      ...currentAnswers,
      [requirement.id]: ""
    }));
    setClarificationRequirementId(requirement.id);
  }

  async function handleCreateDecompositionResult(requirementId: string, executorValue?: string) {
    setRequirementStatus({ kind: "status", key: "runningRequirementWorkflow" });

    try {
      const result = await createRequirementDecompositionResult(
        requirementId,
        executorValue ? readExecutorOptionValue(executorValue, executorOptions) : {}
      );
      setRequirements((currentRequirements) =>
        currentRequirements.map((requirement) =>
          requirement.id === result.requirement.id
            ? result.requirement
            : requirement
        )
      );
      if (result.decompositionResult) {
        setDecompositionResults((currentResults) => [
          ...currentResults.filter(
            (decompositionResult) =>
              decompositionResult.requirementId !== result.requirement.id
          ),
          result.decompositionResult!
        ]);
      }
      setDecompositionDialog({
        estimatedSeconds: result.estimatedSeconds ?? 30,
        executorLabel: result.executor?.executorLabel ?? t.workspace.executorInProgressLabel,
        mode: "running",
        requirementId
      });
      setRequirementStatus(
        result.decompositionResult
          ? { kind: "status", key: "decompositionReady" }
          : { kind: "status", key: "runningRequirementWorkflow" }
      );
    } catch (error) {
      setRequirementStatus(errorStatus(error, "decompositionFailed"));
      setDecompositionDialog((currentDialog) =>
        currentDialog?.requirementId === requirementId ? null : currentDialog
      );
    }
  }

  async function handleGenerateTasksFromDecompositionResult(
    decompositionResultId: string
  ) {
    const plan = decompositionResults.find(result => result.id === decompositionResultId);
    if (!plan) return;
    setAutoLoopBusyRequirementIds(prev => new Set(prev).add(plan.requirementId));
    try {
      if (!await saveDraftIfEdited(plan)) return;
      setRequirementStatus({ kind: "status", key: "generatingTasks" });
      const result = await generateTasksFromDecompositionResult(
        decompositionResultId
      );

      setRequirements((currentRequirements) =>
        currentRequirements.map((requirement) =>
          requirement.id === result.requirement.id
            ? result.requirement
            : requirement
        )
      );
      dispatchTasks({ type: "merge", tasks: result.tasks });
      setFocusedRequirementId(result.requirement.id);
      setWorkflowView("requirements");
      setRequirementStatus({
        kind: "count",
        key: "generatedTasks",
        count: result.tasks.length
      });
    } catch (error) {
      setRequirementStatus(errorStatus(error, "taskGenerationFailed"));
    } finally {
      clearBusy(plan.requirementId);
    }
  }

  async function handleSaveDecompositionResult(decompositionResult: DecompositionResult) {
    setAutoLoopBusyRequirementIds(prev => new Set(prev).add(decompositionResult.requirementId));
    try {
      await savePlan(decompositionResult);
    } finally {
      clearBusy(decompositionResult.requirementId);
    }
  }

  async function savePlan(decompositionResult: DecompositionResult) {
    setRequirementStatus({ kind: "status", key: "savingDecompositionResult" });

    try {
      const updatedDecompositionResult = await updateDecompositionResult(
        decompositionResult.id,
        {
          summary:
            editedDecompositionSummaries[decompositionResult.id] ??
            decompositionResult.summary,
          tasks:
            editedDecompositionItems[decompositionResult.id] ??
            createEditableDecompositionItems(decompositionResult)
        }
      );

      setDecompositionResults((currentResults) =>
        currentResults.map((currentResult) =>
          currentResult.id === updatedDecompositionResult.id
            ? updatedDecompositionResult
            : currentResult
        )
      );
      const { id } = updatedDecompositionResult;
      setEditedDecompositionSummaries(current => {
        const next = { ...current };
        delete next[id];
        return next;
      });
      setEditedDecompositionItems(current => {
        const next = { ...current };
        delete next[id];
        return next;
      });
      setRequirementStatus({ kind: "status", key: "decompositionResultSaved" });
      return true;
    } catch (error) {
      setRequirementStatus(errorStatus(error, "requirementUpdateFailed"));
      return false;
    }
  }

  async function handleUpdateRequirement(
    event: FormEvent<HTMLFormElement>,
    requirementId: string
  ) {
    event.preventDefault();
    setRequirementStatus({ kind: "status", key: "savingRequirement" });

    try {
      const original = requirements.find(item => item.id === requirementId);
      const updatedRequirement = await updateRequirement(requirementId, {
        body: editedRequirementBodies[requirementId] ?? original?.body ?? "",
        title: editedRequirementTitles[requirementId] ?? original?.title ?? ""
      });

      setRequirements((currentRequirements) =>
        currentRequirements.map((requirement) =>
          requirement.id === updatedRequirement.id
            ? updatedRequirement
            : requirement
        )
      );
      setEditedRequirementTitles((currentTitles) => ({
        ...currentTitles,
        [updatedRequirement.id]: updatedRequirement.title
      }));
      setEditedRequirementBodies((currentBodies) => ({
        ...currentBodies,
        [updatedRequirement.id]: updatedRequirement.body
      }));
      setEditingRequirementId("");
      setRequirementStatus({ kind: "status", key: "renamedRequirement" });
    } catch (error) {
      setRequirementStatus(errorStatus(error, "requirementUpdateFailed"));
    }
  }

  function closeClarificationDialog() {
    setClarificationAnswers((currentAnswers) => {
      if (!clarificationRequirementId) {
        return currentAnswers;
      }

      const nextAnswers = { ...currentAnswers };
      delete nextAnswers[clarificationRequirementId];
      return nextAnswers;
    });
    setClarificationRequirementId("");
  }

  async function handleSaveClarificationAnswer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!activeClarificationRequirement) {
      return;
    }

    const answer = (clarificationAnswers[activeClarificationRequirement.id] ?? "")
      .trim();

    if (!answer) {
      return;
    }

    setRequirementStatus({ kind: "status", key: "savingRequirement" });

    try {
      const updatedRequirement = await updateRequirement(
        activeClarificationRequirement.id,
        {
          body: [
            activeClarificationRequirement.body.trim(),
            "",
            t.workspace.clarificationAnswerSectionTitle,
            answer
          ]
            .filter((line, index) => index === 1 || line)
            .join("\n"),
          title: activeClarificationRequirement.title
        }
      );
      const resetResult = await resetRequirement(activeClarificationRequirement.id);
      const nextRequirement = {
        ...resetResult.requirement,
        body: updatedRequirement.body,
        title: updatedRequirement.title
      };

      setRequirements((currentRequirements) =>
        currentRequirements.map((requirement) =>
          requirement.id === nextRequirement.id ? nextRequirement : requirement
        )
      );
      setEditedRequirementTitles((currentTitles) => ({
        ...currentTitles,
        [nextRequirement.id]: nextRequirement.title
      }));
      setEditedRequirementBodies((currentBodies) => ({
        ...currentBodies,
        [nextRequirement.id]: nextRequirement.body
      }));
      closeClarificationDialog();

      if (activeClarificationRequirement.workflowMode && activeClarificationRequirement.loopStatus === "waiting_human") {
        await handleStartRequirementAutoLoop(nextRequirement.id);
        return;
      }
      const decompositionResponse = await createRequirementDecompositionResult(nextRequirement.id);
      const decomposingRequirement = {
        ...decompositionResponse.requirement,
        body: updatedRequirement.body,
        title: updatedRequirement.title
      };

      setRequirements((currentRequirements) =>
        currentRequirements.map((requirement) =>
          requirement.id === decomposingRequirement.id
            ? decomposingRequirement
            : requirement
        )
      );

      const nextDecompositionResult = decompositionResponse.decompositionResult;
      if (nextDecompositionResult) {
        setDecompositionResults((currentResults) => [
          ...currentResults.filter(
            (result) =>
              result.requirementId !== decomposingRequirement.id
          ),
          nextDecompositionResult
        ]);
      }

      setDecompositionDialog({
        estimatedSeconds: decompositionResponse.estimatedSeconds ?? 30,
        executorLabel:
          decompositionResponse.executor?.executorLabel ??
          t.workspace.executorInProgressLabel,
        mode: "running",
        requirementId: nextRequirement.id
      });
      setRequirementStatus(
        nextDecompositionResult
          ? { kind: "status", key: "decompositionReady" }
          : { kind: "status", key: "runningRequirementWorkflow" }
      );
    } catch (error) {
      setRequirementStatus(errorStatus(error, "requirementUpdateFailed"));
    }
  }

  async function handleAcceptRequirement(requirementId: string, versions: Array<{ taskId: string; updatedAt: string; runId: string }>) {
    if (acceptance?.busy) return;
    setAcceptance({ requirementId, busy: true });

    try {
      const result = await acceptRequirement(requirementId, "", versions);
      dispatchTasks({ type: "merge", tasks: result.tasks });
      setRequirements((currentRequirements) =>
        currentRequirements.map((requirement) =>
          requirement.id === result.requirement.id
            ? result.requirement
            : requirement
        )
      );
      setRequirementAcceptanceDialogRequirementId(current => current === requirementId ? "" : current);
      setAcceptance(null);
      setTaskBoardStatus({ kind: "status", key: "requirementAccepted" });
    } catch (error) {
      setAcceptance({
        requirementId, busy: false,
        error: userError(error, t.locale, t.status.requirementAcceptanceFailed)
      });
    }
  }

  return {
    handleStartRequirementAutoLoop, handleStopRequirementAutoLoop, handleCreateRequirement,
    handleDeleteRequirement, handleResetRequirement, openDecompositionDialog,
    openClarificationDialog, handleCreateDecompositionResult,
    handleGenerateTasksFromDecompositionResult, handleSaveDecompositionResult,
    handleUpdateRequirement, closeClarificationDialog, handleSaveClarificationAnswer,
    handleAcceptRequirement
  };
}
