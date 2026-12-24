import { ExecutorSelect } from "../shared/components/ExecutorSelect";
import { ForgeButton, ForgeDialog, ForgeForm, ForgeInput, ForgeSelect, ForgeTextarea, StatusBadge } from "@forge/ui";
import { StatusMascotMessage } from "../shared/components/Feedback";
import { MotionModalBackdrop, MotionModalPanel } from "../shared/components/Motion";
import { getRequirementStatusLabel, getRequirementClarificationPrompt } from "../features/requirements/planning";
import type { Workbench } from "./useWorkbench";

export function renderPlanningDialogs(
  {
    navigation: { activePage, t },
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
    settings: { executorOptions }
  }: Pick<Workbench, "navigation" | "planning" | "requirementActions" | "settings">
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
  const selectedDecompositionExecutorLabel =
    executorOptions.find(
      (option) => option.value === selectedDecompositionExecutorValue
    )?.label ?? t.workspace.modelApiExecutorLabel;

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
          <ForgeButton variant="ember" onClick={() => {
            close();
            if (preview) void handleCreateDecompositionResult(requirement.id, selectedDecompositionExecutorValue);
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
                onChange={event => setSelectedDecompositionExecutorValue(event.target.value)}
                value={selectedDecompositionExecutorValue}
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

    return (
      <MotionModalBackdrop
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) {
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
          }
        }}
      >
        <MotionModalPanel
          aria-labelledby="requirement-name-dialog-title"
          aria-modal="true"
          className="modal-panel requirement-name-dialog"
          role="dialog"
        >
          <div className="modal-heading-row">
            <div>
              <p className="eyebrow">{t.workspace.requirementsEyebrow}</p>
              <h2 id="requirement-name-dialog-title">
                {t.workspace.editRequirement}
              </h2>
              <p>{t.workspace.requirementRenameHelp}</p>
            </div>
            <ForgeButton variant="secondary"
              className="modal-close"
              onClick={() => {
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
              }}
              type="button"
            >
              {t.workspace.cancelRequirementEdit}
            </ForgeButton>
          </div>
          <ForgeForm
            className="requirement-name-form"
            onSubmit={(event) =>
              handleUpdateRequirement(
                event,
                activeRequirementNameDialogRequirement.id
              )
            }
          >
            <label>
              {t.workspace.requirementNameLabel}
              <ForgeInput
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
            <label>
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
            </label>
            <p className="form-helper">{t.workspace.requirementBodyHelp}</p>
            <div className="decomposition-dialog-actions">
              <ForgeButton variant="ember" type="submit">{t.workspace.saveRequirement}</ForgeButton>
            </div>
          </ForgeForm>
        </MotionModalPanel>
      </MotionModalBackdrop>
    );
  }

  function renderClarificationDialog() {
    if (!activeClarificationRequirement || !activeClarificationPrompt) {
      return null;
    }

    return (
      <MotionModalBackdrop
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) {
            closeClarificationDialog();
          }
        }}
      >
        <MotionModalPanel
          aria-labelledby="clarification-dialog-title"
          onDismiss={closeClarificationDialog}
          aria-modal="true"
          className="modal-panel clarification-dialog"
          role="dialog"
        >
          <div className="modal-heading-row">
            <div>
              <p className="eyebrow">{activeClarificationRequirement.title}</p>
              <h2 id="clarification-dialog-title">
                {t.workspace.clarificationDialogTitle}
              </h2>
              <p>{t.workspace.clarificationDialogHelp}</p>
            </div>
            <ForgeButton variant="secondary"
              className="modal-close"
              onClick={closeClarificationDialog}
              type="button"
            >
              {t.workspace.cancelRequirementEdit}
            </ForgeButton>
          </div>
          <div className="clarification-question-panel">
            {activeClarificationPrompt.summary ? (
              <p>{activeClarificationPrompt.summary}</p>
            ) : null}
            <strong>{t.workspace.clarificationQuestionsLabel}</strong>
            <ul>
              {activeClarificationPrompt.questions.map((question) => (
                <li key={question}>{question}</li>
              ))}
            </ul>
          </div>
          <ForgeForm
            className="clarification-answer-form"
            onSubmit={handleSaveClarificationAnswer}
          >
            <label>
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
                rows={6}
                value={
                  clarificationAnswers[activeClarificationRequirement.id] ?? ""
                }
              />
            </label>
            <p className="form-helper">
              {t.workspace.clarificationAnswerHelp}
            </p>
            <div className="decomposition-dialog-actions">
              <ForgeButton variant="ember" type="submit">
                {t.workspace.saveClarificationAnswer}
              </ForgeButton>
            </div>
          </ForgeForm>
        </MotionModalPanel>
      </MotionModalBackdrop>
    );
  }

  return {
    renderDecompositionDialog, renderRequirementActionDialog, renderRequirementNameDialog,
    renderClarificationDialog
  };
}
