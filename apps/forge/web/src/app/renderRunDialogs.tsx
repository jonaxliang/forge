import { MotionModalBackdrop, MotionModalPanel } from "../shared/components/Motion";
import { parseWorkflowDefinition } from "../features/workflows/templates";
import { getOrderedWorkflowRuns } from "../features/workflows/runs";
import { getRequirementFinalTask } from "../features/tasks/board";
import { getWorkflowRunAcceptanceArtifact, getArtifactFileBadge } from "../features/artifacts/artifacts";
import { getProjectDefaultExecutorValue } from "../features/settings/executors";
import type { Workbench } from "./useWorkbench";

export function renderRunDialogs(
  {
    navigation: { t },
    templates: { workflowFiles },
    planning: {
      requirements, requirementAcceptanceDialogRequirementId,
      setRequirementAcceptanceDialogRequirementId
    },
    board: {
      workflowRunExecutorDialog, setWorkflowRunExecutorDialog, setWorkflowRunDetailDialog,
      workflowRunsByTaskId, workflowRunExecutorError, setWorkflowRunExecutorError, projectTasks
    },
    artifacts: { setArtifactPreviewDialog },
    projects: { selectedProject },
    workflowActions: { handleStartTaskWorkflowRun, handleRejectRequirementAcceptance },
    requirementActions: { handleAcceptRequirement },
    settings: { executorOptions }
  }: Pick<Workbench, "navigation" | "templates" | "planning" | "board" | "artifacts" | "projects" | "workflowActions" | "requirementActions" | "settings">
) {
  const activeWorkflowRunFile = workflowRunExecutorDialog
    ? workflowFiles.find(
        (workflowFile) => workflowFile.id === workflowRunExecutorDialog.workflowFileId
      )
    : null;
  const activeWorkflowRunTemplate = activeWorkflowRunFile
    ? parseWorkflowDefinition(activeWorkflowRunFile.definition)
    : null;
  const defaultWorkflowRunExecutorLabel =
    executorOptions.find(
      (option) => option.value === getProjectDefaultExecutorValue(selectedProject)
    )?.label ?? t.workspace.modelApiExecutorLabel;

  const activeRequirementAcceptanceRequirement =
    requirementAcceptanceDialogRequirementId
      ? requirements.find(
          (requirement) =>
            requirement.id === requirementAcceptanceDialogRequirementId
        )
      : undefined;
  const activeRequirementAcceptanceTasks = activeRequirementAcceptanceRequirement
    ? projectTasks.filter(
        (task) => task.requirementId === activeRequirementAcceptanceRequirement.id
      )
    : [];
  const activeRequirementAcceptanceFinalTask = getRequirementFinalTask(
    activeRequirementAcceptanceTasks
  );
  const activeRequirementAcceptanceRun = activeRequirementAcceptanceFinalTask
    ? getOrderedWorkflowRuns(
        workflowRunsByTaskId[activeRequirementAcceptanceFinalTask.id] ?? []
      ).find((run) => run.workflowRun.status === "succeeded")
    : undefined;
  const activeRequirementAcceptanceWorkflowFile = activeRequirementAcceptanceRun
    ? workflowFiles.find(
        (workflowFile) =>
          workflowFile.id ===
          activeRequirementAcceptanceRun.workflowRun.workflowFileId
      )
    : undefined;
  const activeRequirementAcceptanceArtifact = activeRequirementAcceptanceRun
    ? getWorkflowRunAcceptanceArtifact(
        activeRequirementAcceptanceRun,
        activeRequirementAcceptanceWorkflowFile
      )
    : null;

  function renderWorkflowRunExecutorDialog() {
    if (!workflowRunExecutorDialog || !activeWorkflowRunTemplate) {
      return null;
    }

    return (
      <MotionModalBackdrop>
        <MotionModalPanel
          aria-labelledby="workflow-run-executor-dialog-title"
          aria-modal="true"
          className="modal-panel decomposition-dialog"
          role="dialog"
        >
          <div className="modal-heading-row">
            <div>
              <p className="eyebrow">{t.workspace.taskBoardEyebrow}</p>
              <h2 id="workflow-run-executor-dialog-title">
                {t.workspace.chooseWorkflowRunExecutors}
              </h2>
              <p>{t.workspace.chooseWorkflowRunExecutorsHelp}</p>
            </div>
            <button
              className="button-secondary modal-close"
              onClick={() => setWorkflowRunExecutorDialog(null)}
              type="button"
            >
              {t.workspace.cancelRequirementEdit}
            </button>
          </div>
          <form
            className="decomposition-start-form"
            onSubmit={handleStartTaskWorkflowRun}
          >
              <p className="form-helper">
                {t.workspace.useDefaultExecutor}: {defaultWorkflowRunExecutorLabel}
              </p>
              {workflowRunExecutorError ? (
                <p className="form-error" role="alert">
                  {workflowRunExecutorError}
                </p>
              ) : null}
              {activeWorkflowRunTemplate.nodes.map((node) => (
                <label key={node.id}>
                  {t.workspace.workflowNodeExecutorLabel}: {node.id}
                <select
                  onChange={(event) =>
                    setWorkflowRunExecutorDialog((currentDialog) =>
                      currentDialog
                        ? {
                            ...currentDialog,
                            assignments: {
                              ...currentDialog.assignments,
                              [node.id]: event.target.value
                            }
                          }
                        : currentDialog
                    )
                  }
                  onInput={() => setWorkflowRunExecutorError("")}
                  value={
                    workflowRunExecutorDialog.assignments[node.id] ??
                    getProjectDefaultExecutorValue(selectedProject)
                  }
                >
                  {executorOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <div className="decomposition-dialog-actions">
              <button type="submit">{t.workspace.startRun}</button>
            </div>
          </form>
        </MotionModalPanel>
      </MotionModalBackdrop>
    );
  }

  function renderRequirementAcceptanceDialog() {
    if (
      !activeRequirementAcceptanceRequirement ||
      !activeRequirementAcceptanceFinalTask
    ) {
      return null;
    }

    return (
      <MotionModalBackdrop>
        <MotionModalPanel
          aria-labelledby="requirement-acceptance-dialog-title"
          aria-modal="true"
          className="modal-panel workflow-run-detail-modal"
          role="dialog"
        >
          <div className="modal-heading-row workflow-run-detail-header">
            <div>
              <p className="eyebrow">{t.workspace.acceptRequirement}</p>
              <h2 id="requirement-acceptance-dialog-title">
                {t.workspace.reviewFinalArtifact}
              </h2>
              <p>{activeRequirementAcceptanceRequirement.title}</p>
            </div>
            <button
              className="button-secondary modal-close"
              onClick={() => setRequirementAcceptanceDialogRequirementId("")}
              type="button"
            >
              {t.workbench.close}
            </button>
          </div>

          <div className="task-acceptance-panel requirement-acceptance-panel">
            <div className="task-acceptance-heading">
              <span>{activeRequirementAcceptanceFinalTask.title}</span>
              {activeRequirementAcceptanceArtifact?.output ? (
                <button
                  aria-label={`Preview ${activeRequirementAcceptanceArtifact.label}`}
                  className="artifact-file-button artifact-file-button-md"
                  onClick={() =>
                    setArtifactPreviewDialog({
                      content: activeRequirementAcceptanceArtifact.output,
                      format: activeRequirementAcceptanceArtifact.format,
                      label:
                        activeRequirementAcceptanceArtifact.label ||
                        t.workspace.finalArtifactLabel,
                      requirementTitle:
                        activeRequirementAcceptanceRequirement.title,
                      taskTitle: activeRequirementAcceptanceFinalTask.title
                    })
                  }
                  type="button"
                >
                  <span className="artifact-file-extension">
                    {getArtifactFileBadge(
                      activeRequirementAcceptanceArtifact.format,
                      activeRequirementAcceptanceArtifact.label
                    )}
                  </span>
                  <span className="artifact-file-name">
                    {activeRequirementAcceptanceArtifact.label ||
                      t.workspace.finalArtifactLabel}
                  </span>
                </button>
              ) : (
                <strong>
                  {activeRequirementAcceptanceArtifact?.label ||
                    t.workspace.finalArtifactLabel}
                </strong>
              )}
            </div>
            {activeRequirementAcceptanceArtifact?.description ? (
              <p>{activeRequirementAcceptanceArtifact.description}</p>
            ) : null}
            <p className="task-acceptance-output">
              {activeRequirementAcceptanceArtifact?.output ||
                t.workspace.finalArtifactUnavailable}
            </p>
            <div className="task-acceptance-actions">
              {activeRequirementAcceptanceRun ? (
                <button
                  className="button-secondary"
                  onClick={() =>
                    setWorkflowRunDetailDialog({
                      taskId: activeRequirementAcceptanceFinalTask.id,
                      workflowRunId:
                        activeRequirementAcceptanceRun.workflowRun.id
                    })
                  }
                  type="button"
                >
                  {t.workspace.viewNodeArtifacts}
                </button>
              ) : null}
              {activeRequirementAcceptanceRun ? (
                <button
                  className="button-secondary"
                  onClick={() =>
                    handleRejectRequirementAcceptance(
                      activeRequirementAcceptanceFinalTask,
                      activeRequirementAcceptanceRun
                    )
                  }
                  type="button"
                >
                  {t.workspace.rejectAndRerun}
                </button>
              ) : null}
              <button
                onClick={() => {
                  void handleAcceptRequirement(
                    activeRequirementAcceptanceRequirement.id
                  );
                }}
                type="button"
              >
                {t.workspace.acceptRequirementOutput}
              </button>
            </div>
          </div>
        </MotionModalPanel>
      </MotionModalBackdrop>
    );
  }

  return {
    renderWorkflowRunExecutorDialog, renderRequirementAcceptanceDialog
  };
}
