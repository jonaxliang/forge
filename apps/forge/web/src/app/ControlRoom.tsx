import { useState } from "react";
import { userError } from "../shared/user-error";
import { WorkspaceIcon } from "../shared/components/WorkspaceIcon";
import { ForgeButton, ForgeProgress, ForgeSelect, SegmentedControl, StatusBadge } from "@forge/ui";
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

export function ControlRoom({ workbench, initialTaskDetailId = "" }: { workbench: Workbench; initialTaskDetailId?: string }) {
  const {
    navigation: { locale, t, latestStatusMessage },
    planning: {
      setEditedRequirementTitles, setEditedRequirementBodies, setEditingRequirementId,
      setRequirementAcceptanceDialogRequirementId, autoLoopBusyRequirementIds, projectRequirements,
      decompositionResultByRequirementId
    },
    board: {
      focusedRequirementId, setFocusedRequirementId, workflowView: view, setWorkflowView: setView,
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
  const { renderDecompositionResultEditor, renderRequirementActions } = requirementControls(workbench);
  const activeRequirements = projectRequirements.filter(requirement => requirement.status !== "completed");
  const [detailId, setDetailId] = useState(initialTaskDetailId);
  const boardView = view === "board" || (!activeRequirements.length && projectTasks.length > 0);
  const tasksByRequirement = new Map<string, typeof projectTasks>();
  for (const task of projectTasks) {
    const tasks = tasksByRequirement.get(task.requirementId) ?? [];
    tasks.push(task);
    tasksByRequirement.set(task.requirementId, tasks);
  }
  const requirement = activeRequirements.find(item => item.id === focusedRequirementId)
    ?? activeRequirements[0];
  const linkedTasks = tasksByRequirement.get(requirement?.id) ?? [];
  const result = decompositionResultByRequirementId.get(requirement?.id);
  const finished = linkedTasks.filter(task => task.status === "completed").length;
  const unfinished = getRequirementUnfinishedTaskCount(linkedTasks);
  const canAccept = linkedTasks.length > 0 && !unfinished;
  const loopActive = (requirement?.workflowMode || requirement?.autoLoop) && ["running", "waiting_human"].includes(requirement.loopStatus ?? "");
  const canStart = requirement && !loopActive && !linkedTasks.length &&
    !getRequirementClarificationPrompt(requirement) && canPlanRequirementStatus(requirement.status);
  const copy = t.workspace;

  function taskHint(tasks: typeof projectTasks) {
    for (const [status, label] of [
      ["failed", copy.inspectFailedTask],
      ["pending_acceptance", copy.inspectPendingTask],
      ["running", copy.inspectRunningTask]
    ] as const) {
      const task = tasks.find(item => item.status === status);
      if (task) return { task, label };
    }
  }

  function primaryAction() {
    if (getRequirementClarificationPrompt(requirement)) {
      return <ForgeButton variant="ember" aria-label={copy.answerClarificationAriaLabel(requirement.title)}
        onClick={() => openClarificationDialog(requirement)}>{copy.answerClarification}</ForgeButton>;
    }
    if (canAccept) {
      return <ForgeButton variant="ember" onClick={() => setRequirementAcceptanceDialogRequirementId(requirement.id)}>
        {copy.acceptRequirement}
      </ForgeButton>;
    }
    if (canStart) {
      return <ForgeButton variant="ember" disabled={autoLoopBusyRequirementIds.has(requirement.id)}
        onClick={() => openDecompositionDialog(requirement)}>{copy.startRequirement}</ForgeButton>;
    }
    if (requirement.workflowMode) {
      const failed = linkedTasks.find(task => task.status === "failed");
      if (failed) return <ForgeButton onClick={() => setDetailId(failed.id)}>{copy.inspectFailedTask}</ForgeButton>;
      return <ForgeButton variant={loopActive ? "secondary" : "ember"}
        disabled={autoLoopBusyRequirementIds.has(requirement.id) || (!loopActive && requirement.status === "decomposing")}
        onClick={() => void (loopActive ? handleStopRequirementAutoLoop : handleStartRequirementAutoLoop)(requirement.id)}>
        {loopActive ? t.workbench.pause : result ? t.workbench.confirmPlan : t.workbench.start}
      </ForgeButton>;
    }
    if (linkedTasks.length) {
      const hint = taskHint(linkedTasks);
      if (hint) return <ForgeButton variant="ember" onClick={() => setDetailId(hint.task.id)}>{hint.label}</ForgeButton>;
      if (!taskWorkflowFiles.length) {
        return <ForgeButton variant="ember" onClick={() => handleNavigatePage("workflow-templates")}>
          {copy.importTaskWorkflowTemplateFirst}
        </ForgeButton>;
      }
      return <ForgeButton variant="ember" disabled={isRunningAllTaskWorkflows}
        onClick={() => void handleRunAllTaskWorkflows(linkedTasks)}>{copy.runRequirementTasks}</ForgeButton>;
    }
    if (requirement.status === "ready_to_generate_tasks" && result) {
      return <ForgeButton variant="ember" disabled={autoLoopBusyRequirementIds.has(requirement.id)} onClick={() => handleGenerateTasksFromDecompositionResult(result.id)}>
        {copy.generateTasks}
      </ForgeButton>;
    }
    if (!loopActive && requirement.status === "decomposing") {
      return <ForgeButton variant="ember" onClick={() => openDecompositionDialog(requirement)}>
        {copy.continueDecomposition}
      </ForgeButton>;
    }
  }

  const taskBoard = (
    <TaskBoard
      t={t}
      compact={!boardView}
      detailId={detailId}
      onDetail={setDetailId}
      visibleTaskBoardTasks={boardView ? visibleTaskBoardTasks : linkedTasks}
      projectTasks={projectTasks}
      projectRequirements={projectRequirements}
      workflowRunsByTaskId={workflowRunsByTaskId}
      taskWorkflowFiles={taskWorkflowFiles}
      getSelectedTaskWorkflowId={getSelectedTaskWorkflowId}
      handleSelectTaskWorkflow={handleSelectTaskWorkflow}
      handleOpenWorkflowRunExecutorDialog={handleOpenWorkflowRunExecutorDialog}
      setWorkflowRunDetailDialog={setWorkflowRunDetailDialog}
    />
  );
  const progressSteps = [
    { label: t.progress.ideas, value: projectRequirements.length, icon: "requirements",
      open: () => handleNavigatePage("requirements") },
    { label: t.progress.workflowTemplates, value: visibleWorkflowTemplateCount, icon: "workflow-templates",
      open: () => handleNavigatePage("workflow-templates") },
    { label: t.progress.tasks, value: projectTasks.length, icon: "board",
      open: () => { setView("board"); openTaskBoard(); } },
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
          <ForgeButton variant="custom"
            className="progress-item progress-item-button"
            key={step.icon}
            onClick={step.open}
            type="button"
          >
            <WorkspaceIcon name={step.icon} />
            <span>{step.label}</span>
            <strong>{step.value}</strong>
            <WorkspaceIcon name="arrow" />
          </ForgeButton>
        ))}
        {latestStatusMessage ? (
          <StatusMascotMessage status={latestStatusMessage} t={t} />
        ) : null}
      </section>

      <div className="studio-workspace">
        <section className="workspace-main" aria-label={t.workspace.generatedWorkLabel}>
          <section className="work-section workflow-overview" id="task-board" tabIndex={-1}>
            <div className="workflow-heading">
              {activeRequirements.length ? (
                <SegmentedControl<"requirements" | "board"> tone="ember" aria-label={copy.generatedWorkLabel}
                  options={[{ value: "requirements", label: copy.requirementView }, { value: "board", label: copy.taskBoardLabel }]}
                  value={view} onChange={next => {
                    if (next === "board") handleSelectTaskBoardRequirement("");
                    setView(next);
                  }} />
              ) : <MascotLaneEmpty quiet variant="guide">
                {projectRequirements.length ? copy.allRequirementsCompleted : copy.noRequirements}
              </MascotLaneEmpty>}
              <ForgeButton size="sm" variant="ghost" onClick={() => handleNavigatePage("requirements")}>
                {copy.viewAllRequirements}
              </ForgeButton>
            </div>
            {!isIdleStatus(taskBoardStatus) && <StatusMascotMessage className="live-note" status={taskBoardStatus} t={t} />}
            {boardView ? <>
              <div className="task-board-toolbar">
                <div
                  className="task-board-filter"
                  aria-label={t.workspace.taskBoardRequirementFilterLabel}
                >
                  <ForgeButton
                    aria-pressed={activeTaskBoardRequirementId === ""}
                    variant="secondary"
                    onClick={() => handleSelectTaskBoardRequirement("")}
                    type="button"
                  >
                    {t.workspace.taskBoardFilterAll}
                  </ForgeButton>
                  <label>
                    {t.workspace.taskBoardRequirementFilterLabel}
                    <ForgeSelect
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
                    </ForgeSelect>
                  </label>
                </div>
                <ForgeButton
                  variant="secondary"
                  disabled={
                    isRunningAllTaskWorkflows ||
                    (!taskWorkflowFiles.length && !workbench.templates.snapshots.length) ||
                    runAllTaskCandidates.length === 0
                  }
                  onClick={() => {
                    void handleRunAllTaskWorkflows();
                  }}
                  type="button"
                >
                  {t.workspace.runAllTaskWorkflows}
                </ForgeButton>
              </div>
              {taskBoard}
            </> : requirement ? (
              <div className="workflow-split">
                <section className="workflow-requirements" aria-label={copy.requirementsLabel}>
                  <h2>{copy.requirementsHeading} · {activeRequirements.length}</h2>
                  <div className="workflow-choices">
                    {activeRequirements.map(item => {
                      const tasks = tasksByRequirement.get(item.id) ?? [];
                      const hint = taskHint(tasks);
                      const pending = hint?.task ?? tasks.find(task => task.status === "init" || task.status === "cancelled");
                      const status = pending && getRequirementUnfinishedTaskCount(tasks)
                        ? t.taskStatus[pending.status]
                        : getRequirementNextActionLabel(t, item, tasks, decompositionResultByRequirementId.get(item.id));
                      return (
                        <ForgeButton variant="custom" key={item.id} className="workflow-choice"
                          aria-pressed={item.id === requirement.id} onClick={() => setFocusedRequirementId(item.id)}>
                          <strong>{item.title}</strong>
                          <span data-status={hint?.task.status}>{status}</span>
                          {tasks.length > 0 && <small>{tasks.filter(task => task.status === "completed").length}/{tasks.length}</small>}
                        </ForgeButton>
                      );
                    })}
                  </div>
                </section>
                <article className="workflow-focus" key={requirement.id}>
                  <div className="workflow-heading">
                    <h2>{requirement.title}</h2>
                    <span className="requirement-current-status">
                      <StatusBadge tone={getNodeRunTone(canAccept ? "pending_acceptance" : requirement.status)}>
                        {canAccept ? t.taskStatus.pending_acceptance : getRequirementStatusLabel(t, requirement.status)}
                      </StatusBadge>
                    </span>
                  </div>
                  {requirement.workflowMode && <p>{t.workbench[requirement.workflowMode]} · {workbench.templates.snapshots
                    .find(file => file.id === requirement.workflowFileId)?.name}</p>}
                  <section className="workflow-goal" aria-label={copy.requirementGoal}>
                    <p>{requirement.body}</p>
                  </section>
                  {requirement.errorMessage && <p>{userError(requirement.errorMessage, locale)}</p>}
                  <div className="workflow-actions" role="group" aria-label={copy.nextActionLabel}>
                    {primaryAction()}
                    {!requirement.workflowMode && !canStart && (loopActive || linkedTasks.length > 0 || result) &&
                      <ForgeButton disabled={autoLoopBusyRequirementIds.has(requirement.id)}
                      onClick={() => void (loopActive ? handleStopRequirementAutoLoop : handleStartRequirementAutoLoop)(requirement.id)}>
                      {loopActive ? (locale === "zh" ? "停止 Auto-Loop" : "Stop Auto-Loop")
                        : copy.startAutoLoop}
                    </ForgeButton>}
                    <ForgeButton variant="secondary" aria-label={`${copy.editRequirement} ${requirement.title}`} onClick={() => {
                      setEditedRequirementTitles(values => ({ ...values, [requirement.id]: requirement.title }));
                      setEditedRequirementBodies(values => ({ ...values, [requirement.id]: requirement.body }));
                      setEditingRequirementId(requirement.id);
                    }}>{copy.editRequirement}</ForgeButton>
                    {renderRequirementActions(requirement, linkedTasks)}
                  </div>
                  {requirement.status === "ready_to_generate_tasks" && result && !linkedTasks.length &&
                    renderDecompositionResultEditor(result)}
                  {linkedTasks.length > 0 && <>
                    <div className="workflow-heading workflow-task-summary">
                      <h3>{copy.linkedTasksLabel}</h3>
                      <span>{copy.finishedTasks} {finished}/{linkedTasks.length}</span>
                      <ForgeButton size="sm" variant="ghost" onClick={() => { setView("board"); openTaskBoard(requirement.id); }}>
                        {copy.taskBoardLabel}<WorkspaceIcon name="arrow" />
                      </ForgeButton>
                    </div>
                    <ForgeProgress aria-label={copy.finishedTasks} value={finished} max={linkedTasks.length}
                      aria-valuetext={unfinished ? copy.requirementAcceptanceBlocked(unfinished) : undefined} />
                    {taskBoard}
                  </>}
                </article>
              </div>
            ) : null}
          </section>
        </section>
      </div>
    </>
  );
}
