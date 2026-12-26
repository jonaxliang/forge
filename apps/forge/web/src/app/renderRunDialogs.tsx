import { ExecutorSelect } from "../shared/components/ExecutorSelect";
import { ForgeAlert, ForgeButton, ForgeDialog, ForgeForm } from "@forge/ui";
import { MotionModalBackdrop, MotionModalPanel } from "../shared/components/Motion";
import { parseWorkflowDefinition } from "../features/workflows/templates";
import { getOrderedWorkflowRuns } from "../features/workflows/runs";
import { getRequirementFinalTask } from "../features/tasks/board";
import { getWorkflowRunAcceptanceArtifact, getArtifactFileBadge } from "../features/artifacts/artifacts";
import { resolveDefaultExecutorOptionValue } from "../features/settings/executors";
import type { Workbench } from "./useWorkbench";

export function renderRunDialogs(
  {
    navigation: { t },
    templates: { workflowFiles, snapshots },
    planning: {
      requirements, requirementAcceptanceDialogRequirementId,
      setRequirementAcceptanceDialogRequirementId, acceptance, setAcceptance
    },
    board: {
      workflowRunExecutorDialog, setWorkflowRunExecutorDialog, setWorkflowRunDetailDialog,
      workflowRunsByTaskId, workflowRunExecutorError, setWorkflowRunExecutorError, projectTasks
    },
    artifacts: { setArtifactPreviewDialog },
    projects: { selectedProject },
    workflowActions: { handleStartTaskWorkflowRun, handleRejectRequirementAcceptance },
    requirementActions: { handleAcceptRequirement },
    settings: { executionSettings, executorOptions }
  }: Pick<Workbench, "navigation" | "templates" | "planning" | "board" | "artifacts" | "projects" | "workflowActions" | "requirementActions" | "settings">
) {
  const activeWorkflowRunFile = workflowRunExecutorDialog
    ? [...workflowFiles, ...snapshots].find(
        (workflowFile) => workflowFile.id === workflowRunExecutorDialog.workflowFileId
      )
    : null;
  const activeWorkflowRunTemplate = activeWorkflowRunFile
    ? parseWorkflowDefinition(activeWorkflowRunFile.definition)
    : null;
  const defaultExecutorOptionValue = resolveDefaultExecutorOptionValue(
    executorOptions,
    selectedProject,
    executionSettings
  );
  const defaultWorkflowRunExecutorLabel =
    executorOptions.find(
      (option) => option.value === defaultExecutorOptionValue
    )?.label ?? t.settings.modelMissing;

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
    ? [...workflowFiles, ...snapshots].find(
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

    const formId = "workflow-run-executor-form";
    const close = () => setWorkflowRunExecutorDialog(null);
    return (
      <ForgeDialog
        open
        size="md"
        className="decomposition-dialog"
        closeLabel={t.workspace.cancelRequirementEdit}
        description={t.workspace.chooseWorkflowRunExecutorsHelp}
        eyebrow={t.workspace.taskBoardEyebrow}
        onClose={close}
        title={t.workspace.chooseWorkflowRunExecutors}
        titleId="workflow-run-executor-dialog-title"
        footer={
          <>
            <ForgeButton variant="secondary" onClick={close} type="button">
              {t.workspace.cancelRequirementEdit}
            </ForgeButton>
            <ForgeButton variant="ember" disabled={executorOptions.length === 0} form={formId} type="submit">
              {t.workspace.startRun}
            </ForgeButton>
          </>
        }
      >
        <ForgeForm
          id={formId}
          className="forge-dialog-form decomposition-start-form"
          onSubmit={handleStartTaskWorkflowRun}
        >
          <div className="forge-form-summary-strip">
            <span>{t.workspace.useDefaultExecutor}</span>
            <strong>{defaultWorkflowRunExecutorLabel}</strong>
          </div>
          {workflowRunExecutorError ? (
            <ForgeAlert tone="danger">{workflowRunExecutorError}</ForgeAlert>
          ) : null}
          <div className="forge-form-row-list">
            {activeWorkflowRunTemplate.nodes.map((node) => (
              <div className="forge-form-row-item" key={node.id}>
                <div className="forge-form-row-label">
                  <strong>{node.id}</strong>
                  <span>{t.workspace.workflowNodeExecutorLabel}</span>
                </div>
                <ExecutorSelect
                  aria-label={`${t.workspace.workflowNodeExecutorLabel}: ${node.id}`}
                  emptyLabel={t.settings.modelMissing}
                  options={executorOptions}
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
                    defaultExecutorOptionValue
                  }
                />
              </div>
            ))}
          </div>
        </ForgeForm>
      </ForgeDialog>
    );
  }

  function renderRequirementAcceptanceDialog() {
    if (
      !activeRequirementAcceptanceRequirement ||
      !activeRequirementAcceptanceFinalTask
    ) {
      return null;
    }

    const close = () => {
      if (!acceptance?.busy) setAcceptance(null);
      setRequirementAcceptanceDialogRequirementId("");
    };
    const currentAcceptance = acceptance?.requirementId === requirementAcceptanceDialogRequirementId ? acceptance : null;
    const deliveries = activeRequirementAcceptanceTasks.map(task => {
      const run = getOrderedWorkflowRuns(workflowRunsByTaskId[task.id] ?? [])[0];
      const ready = run?.workflowRun.status === "succeeded" && run.nodeRuns.length > 0 &&
        run.nodeRuns.every(node => node.status === "succeeded");
      const artifact = ready && task.id !== activeRequirementAcceptanceFinalTask.id
        ? getWorkflowRunAcceptanceArtifact(run, [...workflowFiles, ...snapshots].find(
            file => file.id === run.workflowRun.workflowFileId
          ))
        : null;
      return { task, run, ready, artifact };
    });
    return (
      <MotionModalBackdrop onMouseDown={event => {
        if (event.target === event.currentTarget) close();
      }}>
        <MotionModalPanel
          aria-labelledby="requirement-acceptance-dialog-title"
          onDismiss={close}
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
            <ForgeButton variant="secondary"
              className="modal-close"
              onClick={close}
              type="button"
            >
              {t.workbench.close}
            </ForgeButton>
          </div>

          <div className="task-acceptance-panel requirement-acceptance-panel">
            <strong>{t.workspace.deliveryEvidence}</strong>
            {deliveries.map(({ task, run, ready, artifact }) => (
              <div className="delivery-evidence" key={task.id}>
                <div>
                  <strong>{task.title}</strong>
                  <small>{ready
                    ? `${t.workspace.verificationRecords} ${run.nodeRuns.filter(node => node.verificationOutput).length}/${run.nodeRuns.length} · ${run.workflowRun.id}`
                    : t.workspace.incompleteDelivery}</small>
                </div>
                {artifact?.output && <ForgeButton size="sm" onClick={() => setArtifactPreviewDialog({
                  content: artifact.output,
                  format: artifact.format,
                  label: artifact.label,
                  requirementTitle: activeRequirementAcceptanceRequirement.title,
                  taskTitle: task.title,
                  updatedAt: run?.workflowRun.updatedAt
                })}>{t.workspace.previewTaskOutput}</ForgeButton>}
                {run && <ForgeButton size="sm" onClick={() => setWorkflowRunDetailDialog({
                  taskId: task.id, workflowRunId: run.workflowRun.id
                })}>{t.workspace.viewNodeArtifacts}</ForgeButton>}
              </div>
            ))}
            <div className="task-acceptance-heading">
              <span>{activeRequirementAcceptanceFinalTask.title}</span>
              {activeRequirementAcceptanceArtifact?.output ? (
                <ForgeButton variant="custom"
                  aria-label={`${t.workspace.previewTaskOutput} ${activeRequirementAcceptanceArtifact.label}`}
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
                      taskTitle: activeRequirementAcceptanceFinalTask.title,
                      updatedAt: activeRequirementAcceptanceRun?.workflowRun.updatedAt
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
                </ForgeButton>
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
            {currentAcceptance?.error && <ForgeAlert tone="danger">{currentAcceptance.error}</ForgeAlert>}
            <div className="task-acceptance-actions">
              {activeRequirementAcceptanceRun ? (
                <ForgeButton
                  disabled={currentAcceptance?.busy}
                  variant="secondary"
                  onClick={() =>
                    handleRejectRequirementAcceptance(
                      activeRequirementAcceptanceFinalTask,
                      activeRequirementAcceptanceRun
                    )
                  }
                  type="button"
                >
                  {t.workspace.rejectAndRerun}
                </ForgeButton>
              ) : null}
              <ForgeButton variant="ember"
                disabled={acceptance?.busy || deliveries.some(entry => !entry.ready)}
                onClick={() => {
                  void handleAcceptRequirement(
                    activeRequirementAcceptanceRequirement.id,
                    deliveries.map(({ task, run }) => ({
                      taskId: task.id, updatedAt: task.updatedAt, runId: run!.workflowRun.id
                    }))
                  );
                }}
                type="button"
              >
                {currentAcceptance?.busy ? t.status.acceptingRequirement : t.workspace.acceptRequirementOutput}
              </ForgeButton>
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
