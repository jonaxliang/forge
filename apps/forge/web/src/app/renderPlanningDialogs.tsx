import { ExecutorSelect } from "../shared/components/ExecutorSelect";
import { ForgeButton, ForgeDialog, ForgeForm, ForgeInput, ForgeSelect, ForgeTextarea, StatusBadge } from "@forge/ui";
import { MascotCue, StatusMascotMessage } from "../shared/components/Feedback";
import { getRequirementStatusLabel, getRequirementClarificationPrompt } from "../features/requirements/planning";
import { resolveDefaultExecutorOptionValue } from "../features/settings/executors";
import type { Workbench } from "./useWorkbench";

export function renderPlanningDialogs(
  {
    navigation: { activePage, t },
    projects: { selectedProject },
    planning: {
      requirements, requirementStatus, editedRequirementTitles, setEditedRequirementTitles, editedRequirementBodies,
      setEditedRequirementBodies, editingRequirementId, setEditingRequirementId,
      clarificationAnswers, setClarificationAnswers, pendingRequirementAction,
      setPendingRequirementAction, decompositionDialog, setDecompositionDialog,
      selectedDecompositionExecutorValue, setSelectedDecompositionExecutorValue,
      activeClarificationRequirement
    },
    requirementActions: {
      handleDeleteRequirement, handleResetRequirement, handleCreateDecompositionResult, handleStartRequirementAutoLoop,
      handleUpdateRequirement, closeClarificationDialog, handleSaveClarificationAnswer
    },
    settings: { executionSettings, executorOptions }
  }: Pick<Workbench, "navigation" | "projects" | "planning" | "requirementActions" | "settings">
) {
  const activeDecompositionRequirement = decompositionDialog
    ? requirements.find(
        (requirement) => requirement.id === decompositionDialog.requirementId
      )
    : undefined;
  const activeRequirementActionRequirement = pendingRequirementAction
    ? requirements.find(
        (requirement) => requirement.id === pendingRequirementAction.requirementId
      )
    : undefined;
  const activeRequirementNameDialogRequirement =
    activePage !== "requirements" && editingRequirementId
      ? requirements.find((requirement) => requirement.id === editingRequirementId)
      : undefined;

  const activeClarificationPrompt = activeClarificationRequirement
    ? getRequirementClarificationPrompt(activeClarificationRequirement)
    : null;
  const effectiveDecompositionExecutorValue = executorOptions.some(
    (option) => option.value === selectedDecompositionExecutorValue
  )
    ? selectedDecompositionExecutorValue
    : resolveDefaultExecutorOptionValue(
        executorOptions,
        selectedProject,
        executionSettings
      );
  const selectedDecompositionExecutorLabel =
    executorOptions.find(
      (option) => option.value === effectiveDecompositionExecutorValue
    )?.label ?? t.settings.modelMissing;

  function renderDecompositionDialog() {
    if (!decompositionDialog || !activeDecompositionRequirement) {
      return null;
    }

    const requirement = activeDecompositionRequirement;
    const running = decompositionDialog.mode === "running";
    const preview = decompositionDialog.mode === "select";
    const executeLabel = requirement.workflowMode ? t.workbench.start : t.workspace.startAutoLoop;
    const close = () => setDecompositionDialog(null);
    return (
      <ForgeDialog open size="sm" onClose={close} closeLabel={t.workbench.close}
        title={running ? t.workspace.decompositionRunningTitle : t.workspace.startRequirement}
        description={requirement.title}
        footer={!running && <>
          <ForgeButton onClick={close}>{t.workspace.cancelRequirementEdit}</ForgeButton>
          <ForgeButton variant="ember" disabled={preview && !effectiveDecompositionExecutorValue} onClick={() => {
            close();
            if (preview) void handleCreateDecompositionResult(requirement.id, effectiveDecompositionExecutorValue);
            else void handleStartRequirementAutoLoop(requirement.id);
          }}>{preview ? t.workbench.plan : executeLabel}</ForgeButton>
        </>}>
        {running ? (
          <div className="decomposition-running-panel">
            <div>
              <StatusBadge tone="info">{getRequirementStatusLabel(t, "decomposing")}</StatusBadge>
              <strong>{decompositionDialog.executorLabel || selectedDecompositionExecutorLabel}</strong>
            </div>
            <p>{t.workspace.decompositionRunningHelp}</p>
            <span>{t.workspace.decompositionEstimatedTime(decompositionDialog.estimatedSeconds)}</span>
          </div>
        ) : (
          <div className="decomposition-start-form">
            <label>
              {t.workspace.startMode}
              <ForgeSelect value={decompositionDialog.mode} onChange={event => setDecompositionDialog({
                ...decompositionDialog, mode: event.target.value === "execute" ? "execute" : "select"
              })}>
                <option value="select">{t.workbench.preview}</option>
                <option value="execute">{executeLabel}</option>
              </ForgeSelect>
            </label>
            <p className="form-helper">{preview ? t.workspace.planOnlyHelp :
              requirement.workflowMode ? t.workspace.executionHelp : t.workspace.autoLoopHelp}</p>
            {preview && <label>
              {t.workspace.executorLabel}
              <ExecutorSelect options={executorOptions}
                emptyLabel={t.settings.modelMissing}
                onChange={event => setSelectedDecompositionExecutorValue(event.target.value)}
                value={effectiveDecompositionExecutorValue}
              />
            </label>}
          </div>
        )}
      </ForgeDialog>
    );
  }

  function renderRequirementActionDialog() {
    if (!pendingRequirementAction || !activeRequirementActionRequirement) {
      return null;
    }

    const isReset = pendingRequirementAction.kind === "reset";
    const busy = requirementStatus.kind === "status" &&
      requirementStatus.key === (isReset ? "resettingRequirement" : "deletingRequirement");

    const close = () => { if (!busy) setPendingRequirementAction(null); };
    const requirement = activeRequirementActionRequirement;
    return (
      <ForgeDialog open size="sm" onClose={close} closeLabel={t.workspace.cancelRequirementAction}
        title={isReset ? t.workspace.resetRequirementConfirmTitle : t.workspace.deleteRequirementConfirmTitle}
        description={isReset ? t.workspace.resetRequirementConfirmBody : t.workspace.deleteRequirementConfirmBody}
        footer={<>
          <ForgeButton disabled={busy} onClick={close}>{t.workspace.cancelRequirementAction}</ForgeButton>
          <ForgeButton variant="danger-confirm" disabled={busy}
            onClick={() => void (isReset ? handleResetRequirement : handleDeleteRequirement)(requirement.id)}>
            {busy ? t.status[isReset ? "resettingRequirement" : "deletingRequirement"]
              : isReset ? t.workspace.confirmRequirementReset : t.workspace.deleteRequirementAction}
          </ForgeButton>
        </>}>
        <div className="requirement-action-summary">
          <strong>{requirement.title}</strong>
          <span>{requirement.body}</span>
        </div>
        {requirementStatus.kind === "error" &&
          requirementStatus.fallback === (isReset ? "requirementResetFailed" : "requirementDeletionFailed") &&
          <StatusMascotMessage status={requirementStatus} t={t} />}
      </ForgeDialog>
    );
  }

  function renderRequirementNameDialog() {
    if (!activeRequirementNameDialogRequirement) {
      return null;
    }

    const formId = "requirement-name-dialog-form";
    const close = () => {
      setEditedRequirementTitles((currentTitles) => ({
        ...currentTitles,
        [activeRequirementNameDialogRequirement.id]:
          activeRequirementNameDialogRequirement.title
      }));
      setEditedRequirementBodies((currentBodies) => ({
        ...currentBodies,
        [activeRequirementNameDialogRequirement.id]:
          activeRequirementNameDialogRequirement.body
      }));
      setEditingRequirementId("");
    };

    return (
      <ForgeDialog
        open
        size="md"
        className="requirement-name-dialog"
        closeLabel={t.workspace.cancelRequirementEdit}
        description={t.workspace.requirementRenameHelp}
        eyebrow={t.workspace.requirementsEyebrow}
        onClose={close}
        title={t.workspace.editRequirement}
        titleId="requirement-name-dialog-title"
        footer={
          <>
            <ForgeButton variant="secondary" onClick={close} type="button">
              {t.workspace.cancelRequirementEdit}
            </ForgeButton>
            <ForgeButton variant="ember" form={formId} type="submit">
              {t.workspace.saveRequirement}
            </ForgeButton>
          </>
        }
      >
        <ForgeForm
          id={formId}
          className="forge-dialog-form requirement-name-form"
          onSubmit={(event) =>
            handleUpdateRequirement(
              event,
              activeRequirementNameDialogRequirement.id
            )
          }
        >
          <div className="forge-form-primary">
            <label className="forge-form-primary-field">
              {t.workspace.requirementNameLabel}
              <ForgeInput
                autoFocus
                aria-label={`${t.workspace.editRequirement} ${activeRequirementNameDialogRequirement.title}`}
                minLength={1}
                onChange={(event) =>
                  setEditedRequirementTitles((currentTitles) => ({
                    ...currentTitles,
                    [activeRequirementNameDialogRequirement.id]:
                      event.target.value
                  }))
                }
                required
                value={
                  editedRequirementTitles[
                    activeRequirementNameDialogRequirement.id
                  ] ?? activeRequirementNameDialogRequirement.title
                }
              />
            </label>
            <label className="forge-form-primary-field">
              {t.workspace.requirementBodyLabel}
              <ForgeTextarea
                aria-label={`${t.workspace.requirementBodyLabel} ${activeRequirementNameDialogRequirement.title}`}
                minLength={1}
                onChange={(event) =>
                  setEditedRequirementBodies((currentBodies) => ({
                    ...currentBodies,
                    [activeRequirementNameDialogRequirement.id]:
                      event.target.value
                  }))
                }
                required
                rows={6}
                value={
                  editedRequirementBodies[
                    activeRequirementNameDialogRequirement.id
                  ] ?? activeRequirementNameDialogRequirement.body
                }
              />
              <span className="forge-form-primary-help">{t.workspace.requirementBodyHelp}</span>
            </label>
          </div>
        </ForgeForm>
      </ForgeDialog>
    );
  }

  function renderClarificationDialog() {
    if (!activeClarificationRequirement || !activeClarificationPrompt) {
      return null;
    }

    const formId = "clarification-answer-form";
    const answer = clarificationAnswers[activeClarificationRequirement.id] ?? "";
    return (
      <ForgeDialog
        open
        size="md"
        className="clarification-dialog"
        closeLabel={t.workspace.cancelRequirementEdit}
        description={t.workspace.clarificationDialogHelp}
        eyebrow={activeClarificationRequirement.title}
        onClose={closeClarificationDialog}
        title={t.workspace.clarificationDialogTitle}
        titleId="clarification-dialog-title"
        footer={
          <>
            <ForgeButton
              variant="secondary"
              onClick={closeClarificationDialog}
              type="button"
            >
              {t.workspace.cancelRequirementEdit}
            </ForgeButton>
            <ForgeButton variant="ember" form={formId} type="submit">
              {t.workspace.saveClarificationAnswer}
            </ForgeButton>
          </>
        }
      >
        <div className="forge-form-secondary forge-form-secondary--context clarification-question-panel">
          {activeClarificationPrompt.summary ? (
            <p>{activeClarificationPrompt.summary}</p>
          ) : null}
          <strong className="mascot-status-message">
            <MascotCue className="mascot-cue-status" variant={answer.trim() ? "ready" : "listen"} />
            {t.workspace.clarificationQuestionsLabel}
          </strong>
          <ul>
            {activeClarificationPrompt.questions.map((question) => (
              <li key={question}>{question}</li>
            ))}
          </ul>
        </div>
        <ForgeForm
          id={formId}
          className="forge-dialog-form clarification-answer-form"
          onSubmit={handleSaveClarificationAnswer}
        >
          <div className="forge-form-primary">
            <label className="forge-form-primary-field">
              {t.workspace.clarificationAnswerLabel}
              <ForgeTextarea
                minLength={1}
                onChange={(event) =>
                  setClarificationAnswers((currentAnswers) => ({
                    ...currentAnswers,
                    [activeClarificationRequirement.id]: event.target.value
                  }))
                }
                required
                rows={5}
                value={answer}
              />
              <span className="forge-form-primary-help">
                {t.workspace.clarificationAnswerHelp}
              </span>
            </label>
          </div>
        </ForgeForm>
      </ForgeDialog>
    );
  }

  return {
    renderDecompositionDialog, renderRequirementActionDialog, renderRequirementNameDialog,
    renderClarificationDialog
  };
}
