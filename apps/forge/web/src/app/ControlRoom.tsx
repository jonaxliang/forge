import { userError } from "../shared/user-error";
import { WorkspaceIcon } from "../shared/components/WorkspaceIcon";
import { StatusBadge } from "@forge/ui";
import { formatManagementTimestamp } from "../shared/time";
import { getNodeRunTone, isIdleStatus, StatusMascotMessage, MascotLaneEmpty } from "../shared/components/Feedback";
import { getRequirementUnfinishedTaskCount } from "../features/tasks/board";
import {
  getRequirementStatusLabel,
  canPlanRequirementStatus,
  getRequirementClarificationPrompt
} from "../features/requirements/planning";
import { getRequirementNextActionLabel } from "../features/requirements/RequirementDetails";
import { TaskBoard } from "../features/tasks/TaskBoard";
import type { Workbench } from "./useWorkbench";
import { requirementControls } from "./requirementControls";

export function ControlRoom({ workbench }: { workbench: Workbench }) {
  const {
    navigation: { locale, t, latestStatusMessage },
    planning: {
      setEditedRequirementTitles, setEditedRequirementBodies, setEditingRequirementId,
      setRequirementAcceptanceDialogRequirementId, autoLoopBusyRequirementIds, projectRequirements,
      decompositionResultByRequirementId
    },
    board: {
      taskBoardStatus, setWorkflowRunDetailDialog, workflowRunsByTaskId, isRunningAllTaskWorkflows,
      visibleTaskBoardTasks, projectTasks, activeTaskBoardRequirementId, runAllTaskCandidates
    },
    sync: { handleNavigatePage },
    requirementActions: {
      handleStartRequirementAutoLoop, handleStopRequirementAutoLoop, openDecompositionDialog,
      openClarificationDialog, handleGenerateTasksFromDecompositionResult
    },
    templates: { taskWorkflowFiles, visibleWorkflowTemplateCount },
    workflowActions: {
      getSelectedTaskWorkflowId, handleSelectTaskWorkflow, handleSelectTaskBoardRequirement,
      handleOpenWorkflowRunExecutorDialog, handleRunAllTaskWorkflows, openTaskBoard
    },
    artifacts: { projectArtifacts }
  } = workbench;
  const { renderDecompositionResultEditor } = requirementControls(workbench);
  const activeRequirements = projectRequirements.filter(requirement => requirement.status !== "completed");
  const progressSteps = [
    { label: t.progress.ideas, value: projectRequirements.length, icon: "requirements",
      open: () => handleNavigatePage("requirements") },
    { label: t.progress.workflowTemplates, value: visibleWorkflowTemplateCount, icon: "workflow-templates",
      open: () => handleNavigatePage("workflow-templates") },
    { label: t.progress.tasks, value: projectTasks.length, icon: "board",
      open: () => openTaskBoard() },
    { label: t.progress.artifacts, value: projectArtifacts.length, icon: "artifacts",
      open: () => handleNavigatePage("artifacts") }
  ] as const;
  return (
    <>
      <section
        className={`progress-ribbon ${
          latestStatusMessage ? "progress-ribbon-with-status" : ""
        }`.trim()}
        aria-label={t.progress.ariaLabel}
      >
        {progressSteps.map((step) => (
          <button
            className="progress-item progress-item-button"
            key={step.icon}
            onClick={step.open}
            type="button"
          >
            <WorkspaceIcon name={step.icon} />
            <span>{step.label}</span>
            <strong>{step.value}</strong>
            <WorkspaceIcon name="arrow" />
          </button>
        ))}
        {latestStatusMessage ? (
          <StatusMascotMessage status={latestStatusMessage} t={t} />
        ) : null}
      </section>

      <div className="studio-workspace">
        <section className="workspace-main" aria-label={t.workspace.generatedWorkLabel}>
          <section className="work-section" aria-labelledby="requirements-heading">
            <div className="section-heading section-heading-with-action">
              <div>
                <h2 id="requirements-heading">
                  <WorkspaceIcon name="requirements" />
                  {t.workspace.requirementsHeading}
                </h2>
              </div>
              <button
                className="button-secondary"
                onClick={() => handleNavigatePage("requirements")}
                type="button"
              >
                {t.workspace.viewAllRequirements}
              </button>
            </div>
            <div
              className="compact-list"
              aria-label={t.workspace.requirementsLabel}
            >
              {activeRequirements.length === 0 ? (
                <MascotLaneEmpty variant="guide">
                  {projectRequirements.length ? t.workspace.allRequirementsCompleted : t.workspace.noRequirements}
                </MascotLaneEmpty>
              ) : (
                activeRequirements.map((requirement) => {
                  const decompositionResult =
                    decompositionResultByRequirementId.get(requirement.id);
                  const linkedTasks = projectTasks.filter(
                    (task) => task.requirementId === requirement.id
                  );
                  const hasTasks = linkedTasks.length > 0;
                  const unfinishedTaskCount =
                    getRequirementUnfinishedTaskCount(linkedTasks);
                  const canAcceptRequirement =
                    hasTasks &&
                    unfinishedTaskCount === 0 &&
                    requirement.status !== "completed";
                  const clarificationPrompt =
                    getRequirementClarificationPrompt(requirement);

                  return (
                    <article className="compact-record" key={requirement.id}>
                      <div className="compact-record-main">
                        <h3>{requirement.title}</h3>
                        <div className="compact-record-detail-row">
                          <div className="compact-record-meta-grid">
                            <div className="compact-record-meta-item compact-record-meta-status">
                              <span className="compact-record-meta-label">
                                {t.workspace.requirementStatusLabel}
                              </span>
                              <span className="compact-record-meta-value">
                                <span className="requirement-current-status">
                                  <StatusBadge tone={getNodeRunTone(requirement.status)}>
                                    {getRequirementStatusLabel(t, requirement.status)}
                                  </StatusBadge>
                                </span>
                              </span>
                            </div>
                            <div className="compact-record-meta-item">
                              <span className="compact-record-meta-label">
                                {t.workspace.linkedTasksLabel}
                              </span>
                              {hasTasks ? (
                                <button className="linked-tasks" type="button"
                                  onClick={() => openTaskBoard(requirement.id)}>
                                  {t.workspace.tasksCount(linkedTasks.length)}
                                  <WorkspaceIcon name="arrow" />
                                </button>
                              ) : (
                                <span className="compact-record-meta-value">{t.workspace.tasksCount(0)}</span>
                              )}
                            </div>
                            <div className="compact-record-meta-item">
                              <span className="compact-record-meta-label">
                                {t.workspace.requirementUpdatedLabel}
                              </span>
                              <span className="compact-record-meta-value">
                                {formatManagementTimestamp(requirement.updatedAt)}
                              </span>
                            </div>
                            <div className="compact-record-meta-item">
                              <span className="compact-record-meta-label">
                                {t.workspace.nextActionLabel}
                              </span>
                              <span className="compact-record-meta-value">
                                {getRequirementNextActionLabel(
                                  t,
                                  requirement,
                                  linkedTasks,
                                  decompositionResult
                                )}
                              </span>
                            </div>
                          </div>
                          <div className="compact-record-actions">
                            {requirement.status !== "completed" ? (
                              requirement.autoLoop &&
                              (requirement.loopStatus === "running" ||
                                requirement.loopStatus === "waiting_human") ? (
                                <button
                                  className="button-secondary"
                                  disabled={autoLoopBusyRequirementIds.has(
                                    requirement.id
                                  )}
                                  onClick={() =>
                                    void handleStopRequirementAutoLoop(
                                      requirement.id
                                    )
                                  }
                                  type="button"
                                >
                                  {locale === "zh"
                                    ? "停止 Auto-Loop"
                                    : "Stop Auto-Loop"}
                                </button>
                              ) : (
                                <button
                                  className="button-secondary"
                                  disabled={autoLoopBusyRequirementIds.has(
                                    requirement.id
                                  )}
                                  onClick={() =>
                                    void handleStartRequirementAutoLoop(
                                      requirement.id
                                    )
                                  }
                                  type="button"
                                >
                                  {locale === "zh"
                                    ? "启动全自动 Loop"
                                    : "Start Auto-Loop"}
                                </button>
                              )
                            ) : null}
                            {clarificationPrompt ? (
                              <button
                                className="button-secondary"
                                aria-label={t.workspace.answerClarificationAriaLabel(
                                  requirement.title
                                )}
                                onClick={() => openClarificationDialog(requirement)}
                                type="button"
                              >
                                {t.workspace.answerClarification}
                              </button>
                            ) : canPlanRequirementStatus(requirement.status) &&
                              !hasTasks ? (
                              <button
                                className="button-secondary"
                                onClick={() => openDecompositionDialog(requirement)}
                                type="button"
                              >
                                {t.workspace.planRequirement}
                              </button>
                            ) : null}
                            {requirement.status === "decomposing" && !hasTasks ? (
                              <button
                                className="button-secondary"
                                onClick={() => openDecompositionDialog(requirement)}
                                type="button"
                              >
                                {t.workspace.continueDecomposition}
                              </button>
                            ) : null}
                            {requirement.status === "ready_to_generate_tasks" &&
                            decompositionResult &&
                            !hasTasks ? (
                              <button
                                className="button-secondary"
                                onClick={() =>
                                  handleGenerateTasksFromDecompositionResult(
                                    decompositionResult.id
                                  )
                                }
                                type="button"
                              >
                                {t.workspace.generateTasks}
                              </button>
                            ) : null}
                            {hasTasks && unfinishedTaskCount > 0 ? (
                              <button
                                className="button-secondary"
                                disabled
                                type="button"
                              >
                                {t.workspace.requirementAcceptanceBlocked(
                                  unfinishedTaskCount
                                )}
                              </button>
                            ) : null}
                            {canAcceptRequirement ? (
                              <button
                                className="button-secondary"
                                onClick={() =>
                                  setRequirementAcceptanceDialogRequirementId(
                                    requirement.id
                                  )
                                }
                                type="button"
                              >
                                {t.workspace.acceptRequirement}
                              </button>
                            ) : null}
                            <button
                              className="button-secondary"
                              aria-label={`${t.workspace.editRequirement} ${requirement.title}`}
                              onClick={() => {
                                setEditedRequirementTitles((currentTitles) => ({
                                  ...currentTitles,
                                  [requirement.id]: requirement.title
                                }));
                                setEditedRequirementBodies((currentBodies) => ({
                                  ...currentBodies,
                                  [requirement.id]: requirement.body
                                }));
                                setEditingRequirementId(requirement.id);
                              }}
                              type="button"
                            >
                              {t.workspace.editRequirement}
                            </button>
                          </div>
                        </div>
                        {requirement.errorMessage ? (
                          <p>{userError(requirement.errorMessage, locale)}</p>
                        ) : null}
                        {requirement.status === "ready_to_generate_tasks" &&
                        decompositionResult &&
                        !hasTasks
                          ? renderDecompositionResultEditor(decompositionResult)
                          : null}
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </section>

          <section className="work-section" id="task-board" tabIndex={-1} aria-label={t.workspace.taskBoardLabel}>
            <div className="section-heading section-heading-with-action">
              <div>
                <h2><WorkspaceIcon name="board" />{t.workspace.taskBoardLabel}</h2>
              </div>
              <div className="task-board-toolbar">
                <div
                  className="task-board-filter"
                  aria-label={t.workspace.taskBoardRequirementFilterLabel}
                >
                  <button
                    aria-pressed={activeTaskBoardRequirementId === ""}
                    className="button-secondary"
                    onClick={() => handleSelectTaskBoardRequirement("")}
                    type="button"
                  >
                    {t.workspace.taskBoardFilterAll}
                  </button>
                  <label>
                    {t.workspace.taskBoardRequirementFilterLabel}
                    <select
                      aria-label={t.workspace.taskBoardRequirementFilterLabel}
                      disabled={projectRequirements.length === 0}
                      onChange={(event) =>
                        handleSelectTaskBoardRequirement(event.target.value)
                      }
                      value={activeTaskBoardRequirementId}
                    >
                      <option value="">{t.workspace.taskBoardFilterAll}</option>
                      {projectRequirements.map((requirement) => (
                        <option key={requirement.id} value={requirement.id}>
                          {requirement.title}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <button
                  className="button-secondary"
                  disabled={
                    isRunningAllTaskWorkflows ||
                    taskWorkflowFiles.length === 0 ||
                    runAllTaskCandidates.length === 0
                  }
                  onClick={() => {
                    void handleRunAllTaskWorkflows();
                  }}
                  type="button"
                >
                  {t.workspace.runAllTaskWorkflows}
                </button>
              </div>
            </div>
            {!isIdleStatus(taskBoardStatus) ? (
              <StatusMascotMessage className="live-note" status={taskBoardStatus} t={t} />
            ) : null}
            <TaskBoard
              t={t}
              visibleTaskBoardTasks={visibleTaskBoardTasks}
              projectTasks={projectTasks}
              projectRequirements={projectRequirements}
              workflowRunsByTaskId={workflowRunsByTaskId}
              taskWorkflowFiles={taskWorkflowFiles}
              getSelectedTaskWorkflowId={getSelectedTaskWorkflowId}
              handleSelectTaskWorkflow={handleSelectTaskWorkflow}
              handleOpenWorkflowRunExecutorDialog={handleOpenWorkflowRunExecutorDialog}
              setWorkflowRunDetailDialog={setWorkflowRunDetailDialog}
            />
          </section>

        </section>
      </div>
    </>
  );
}
