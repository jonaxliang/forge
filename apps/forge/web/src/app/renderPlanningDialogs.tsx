import { ForgeButton, ForgeForm, ForgeInput, ForgeSelect, ForgeTextarea, StatusBadge } from "@forge/ui";
import { MotionModalBackdrop, MotionModalPanel } from "../shared/components/Motion";
import { getRequirementStatusLabel, getRequirementClarificationPrompt } from "../features/requirements/planning";
import type { Workbench } from "./useWorkbench";

export function renderPlanningDialogs(
  {
    navigation: { activePage, t },
    planning: {
      requirements, editedRequirementTitles, setEditedRequirementTitles, editedRequirementBodies,
      setEditedRequirementBodies, editingRequirementId, setEditingRequirementId,
      clarificationAnswers, setClarificationAnswers, pendingRequirementAction,
      setPendingRequirementAction, decompositionDialog, setDecompositionDialog,
      selectedDecompositionExecutorValue, setSelectedDecompositionExecutorValue,
      activeClarificationRequirement
    },
    requirementActions: {
      handleDeleteRequirement, handleResetRequirement, handleCreateDecompositionResult,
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

    return (
      <MotionModalBackdrop>
        <MotionModalPanel
          aria-labelledby="decomposition-dialog-title"
          aria-modal="true"
          className="modal-panel decomposition-dialog"
          role="dialog"
        >
          <div className="modal-heading-row">
            <div>
              <p className="eyebrow">{t.workspace.requirementsEyebrow}</p>
              <h2 id="decomposition-dialog-title">
                {decompositionDialog.mode === "select"
                  ? t.workspace.chooseDecompositionExecutor
                  : t.workspace.decompositionRunningTitle}
              </h2>
              <p>{activeDecompositionRequirement.title}</p>
            </div>
            <ForgeButton variant="custom"
              className="button-secondary modal-close"
              onClick={() => setDecompositionDialog(null)}
              type="button"
            >
              {t.workspace.cancelRequirementEdit}
            </ForgeButton>
          </div>

          {decompositionDialog.mode === "select" ? (
            <ForgeForm
              className="decomposition-start-form"
              onSubmit={(event) => {
                event.preventDefault();
                void handleCreateDecompositionResult(
                  activeDecompositionRequirement.id
                );
              }}
            >
              <label>
                {t.workspace.executorLabel}
                <ForgeSelect
                  onChange={(event) =>
                    setSelectedDecompositionExecutorValue(event.target.value)
                  }
                  value={selectedDecompositionExecutorValue}
                >
                  {executorOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </ForgeSelect>
              </label>
              <p className="form-helper">
                {t.workspace.chooseDecompositionExecutorHelp}
              </p>
              <div className="decomposition-dialog-actions">
                <ForgeButton variant="ember" type="submit">{t.workspace.startDecomposition}</ForgeButton>
              </div>
            </ForgeForm>
          ) : (
            <div className="decomposition-running-panel">
              <div>
                <StatusBadge tone="info">
                  {getRequirementStatusLabel(t, "decomposing")}
                </StatusBadge>
                <strong>
                  {decompositionDialog.executorLabel ||
                    selectedDecompositionExecutorLabel}
                </strong>
              </div>
              <p>{t.workspace.decompositionRunningHelp}</p>
              <span>
                {t.workspace.decompositionEstimatedTime(
                  decompositionDialog.estimatedSeconds
                )}
              </span>
            </div>
          )}
        </MotionModalPanel>
      </MotionModalBackdrop>
    );
  }

  function renderRequirementActionDialog() {
    if (!pendingRequirementAction || !activeRequirementActionRequirement) {
      return null;
    }

    const isReset = pendingRequirementAction.kind === "reset";

    return (
      <MotionModalBackdrop
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) {
            setPendingRequirementAction(null);
          }
        }}
      >
        <MotionModalPanel
          aria-labelledby="requirement-action-dialog-title"
          aria-modal="true"
          className="modal-panel requirement-action-dialog"
          role="dialog"
        >
          <div className="modal-heading-row">
            <div>
              <p className="eyebrow">{t.workspace.requirementsEyebrow}</p>
              <h2 id="requirement-action-dialog-title">
                {isReset
                  ? t.workspace.resetRequirementConfirmTitle
                  : t.workspace.deleteRequirementConfirmTitle}
              </h2>
              <p>
                {isReset
                  ? t.workspace.resetRequirementConfirmBody
                  : t.workspace.deleteRequirementConfirmBody}
              </p>
            </div>
            <ForgeButton variant="custom"
              className="button-secondary modal-close"
              onClick={() => setPendingRequirementAction(null)}
              type="button"
            >
              {t.workspace.cancelRequirementAction}
            </ForgeButton>
          </div>
          <div className="requirement-action-summary">
            <strong>{activeRequirementActionRequirement.title}</strong>
            <span>{activeRequirementActionRequirement.body}</span>
          </div>
          <div className="decomposition-dialog-actions">
            <ForgeButton variant="custom"
              className={isReset ? "button-secondary" : "button-danger"}
              onClick={() => {
                void (isReset
                  ? handleResetRequirement(activeRequirementActionRequirement.id)
                  : handleDeleteRequirement(activeRequirementActionRequirement.id));
              }}
              type="button"
            >
              {isReset
                ? t.workspace.confirmRequirementReset
                : t.workspace.deleteRequirementAction}
            </ForgeButton>
          </div>
        </MotionModalPanel>
      </MotionModalBackdrop>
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
            <ForgeButton variant="custom"
              className="button-secondary modal-close"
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
          aria-modal="true"
          className="modal-panel clarification-dialog"
          role="dialog"
        >
          <div className="modal-heading-row">
            <div>
              <p className="eyebrow">{t.workspace.requirementsEyebrow}</p>
              <h2 id="clarification-dialog-title">
                {t.workspace.clarificationDialogTitle}
              </h2>
              <p>{t.workspace.clarificationDialogHelp}</p>
            </div>
            <ForgeButton variant="custom"
              className="button-secondary modal-close"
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
