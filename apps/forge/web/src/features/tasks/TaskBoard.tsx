import { createPortal } from "react-dom";
import type { Requirement, Task, WorkflowFileMetadata, WorkflowRunWithNodes } from "@forge/sdk";
import { ForgeButton, ForgeDialog, ForgeSelect, StatusBadge } from "@forge/ui";
import type { getMessages } from "../../i18n";
import { MascotLaneEmpty, getNodeRunTone, type StatusTone } from "../../shared/components/Feedback";
import { formatManagementTimestamp } from "../../shared/time";
import { getOrderedWorkflowRuns, getWorkflowTemplateDisplayName } from "../workflows";
import { areTaskDependenciesSatisfied, canStartTaskWorkflow, hasSucceededWorkflowRun } from "./board";
import { getStatusText } from "./task-presentation";

const taskStatuses = [
  "init",
  "running",
  "failed",
  "pending_acceptance",
  "completed",
  "cancelled"
] as const;

function getTaskStatusTone(status: Task["status"]): StatusTone {
  if (status === "completed") {
    return "success";
  }
  if (status === "running" || status === "pending_acceptance") {
    return "info";
  }
  if (status === "failed" || status === "cancelled") {
    return "danger";
  }
  return "neutral";
}

export function TaskBoard({
  compact, detailId, onDetail, t, visibleTaskBoardTasks, projectTasks, projectRequirements, workflowRunsByTaskId,
  taskWorkflowFiles, getSelectedTaskWorkflowId, handleSelectTaskWorkflow,
  handleOpenWorkflowRunExecutorDialog, setWorkflowRunDetailDialog
}: {
  compact: boolean;
  detailId: string;
  onDetail: (id: string) => void;
  t: ReturnType<typeof getMessages>;
  visibleTaskBoardTasks: Task[];
  projectTasks: Task[];
  projectRequirements: Requirement[];
  workflowRunsByTaskId: Record<string, WorkflowRunWithNodes[]>;
  taskWorkflowFiles: WorkflowFileMetadata[];
  getSelectedTaskWorkflowId: (id: string) => string;
  handleSelectTaskWorkflow: (taskId: string, workflowFileId: string) => void;
  handleOpenWorkflowRunExecutorDialog: (taskId: string) => void;
  setWorkflowRunDetailDialog: (selection: { taskId: string; workflowRunId: string }) => void;
}) {
  const requirements = new Map(projectRequirements.map(item => [item.id, item.title]));
  function row(task: Task) {
    const blocked = task.status === "init" && !areTaskDependenciesSatisfied(task, workflowRunsByTaskId);
    const source = requirements.get(task.requirementId) ?? task.requirementId;
    return (
      <ForgeButton key={task.id} variant="custom" className="workflow-task-row"
        type="button" aria-haspopup="dialog" onClick={() => onDetail(task.id)}>
        {compact && <StatusBadge tone={getTaskStatusTone(task.status)}>{t.taskStatus[task.status]}</StatusBadge>}
        <span className="workflow-task-copy">
          <strong>{task.title}</strong>
          {!compact && (
            <small className="workflow-task-source" data-forge-hint={source}>
              {t.workspace.taskBoardRequirementFilterLabel} · {source}
            </small>
          )}
          {blocked && <small>{t.workspace.waitingDependencies}</small>}
        </span>
      </ForgeButton>
    );
  }

  const content = compact ? (
    <div className="workflow-task-list">{visibleTaskBoardTasks.map(row)}</div>
  ) : (
    <div className="task-board" aria-label={t.workspace.taskBoardLabel}>
      {taskStatuses.map(status => {
        const tasks = visibleTaskBoardTasks.filter(task => task.status === status);
        if (!tasks.length) return null;
        return (
          <section className="task-column" key={status}>
            <div className="task-column-header"><h3>{t.taskStatus[status]}</h3><span>{tasks.length}</span></div>
            <div className="task-list">{tasks.map(row)}</div>
          </section>
        );
      })}
      {!visibleTaskBoardTasks.length && <MascotLaneEmpty quiet variant="guide">{t.workspace.noTasks}</MascotLaneEmpty>}
    </div>
  );
  const task = visibleTaskBoardTasks.find(item => item.id === detailId);
  if (!task) return content;

  const close = () => onDetail("");
  const taskTitles = new Map(projectTasks.map(item => [item.id, item.title]));
  const bound = projectRequirements.find(item => item.id === task.requirementId)?.workflowMode;
  const sourceRequirement = requirements.get(task.requirementId);
  const runs = getOrderedWorkflowRuns(
    workflowRunsByTaskId[task.id] ?? []
  );
  const visibleIds = new Set(visibleTaskBoardTasks.map(item => item.id));
  const dependenciesSatisfied =
    areTaskDependenciesSatisfied(
      task,
      workflowRunsByTaskId
    );
  const canStart = canStartTaskWorkflow(task);
  const selectedTaskWorkflowId =
    getSelectedTaskWorkflowId(task.id);

  const dialog = (
    <ForgeDialog key={task.id} open className="workflow-task-drawer" title={task.title}
      eyebrow={t.workspace.taskDetails} closeLabel={t.workbench.close} onClose={close}>
      <div className="task-card-header">
        <div>
          {task.body && task.body.trim() !== task.title.trim() && <p>{task.body}</p>}
          <dl className="workflow-task-meta">
            <dt>{t.workspace.sourceLabel}</dt>
            <dd>{sourceRequirement ?? task.requirementId}</dd>
            <dt>{t.workspace.executorLabel}</dt>
            <dd>{task.executorLabel}</dd>
            {task.dependsOn.length > 0 && <>
              <dt>{t.workspace.taskDependenciesLabel}</dt>
              <dd className="task-dependencies">
                {task.dependsOn.map(id => {
                  const title = taskTitles.get(id) ?? id;
                  const satisfied = hasSucceededWorkflowRun(id, workflowRunsByTaskId);
                  return (
                    <div key={id}>
                      {visibleIds.has(id) ? (
                        <ForgeButton variant="secondary" size="xs" onClick={() => onDetail(id)}>
                          {title}
                        </ForgeButton>
                      ) : <span>{title}</span>}
                      <StatusBadge tone={satisfied ? "success" : "warning"} showBeacon={false}>
                        {satisfied ? t.workspace.dependencyMet : t.workspace.dependencyUnmet}
                      </StatusBadge>
                    </div>
                  );
                })}
              </dd>
            </>}
          </dl>
        </div>
        <StatusBadge tone={getTaskStatusTone(task.status)}>
          {t.taskStatus[task.status]}
        </StatusBadge>
      </div>
      {canStart ? (
        <div className="task-run-controls">
          {bound ? <span>{t.workbench[bound]}</span> : <label>
            {t.workspace.runWorkflowTemplateLabel}
            <ForgeSelect
              data-testid="task-workflow-select"
              disabled={taskWorkflowFiles.length === 0}
              onChange={(event) =>
                handleSelectTaskWorkflow(
                  task.id,
                  event.target.value
                )
              }
              value={selectedTaskWorkflowId}
            >
              {taskWorkflowFiles.length === 0 ? (
                <option value="">
                  {t.workspace.importTaskWorkflowTemplateFirst}
                </option>
              ) : null}
              {taskWorkflowFiles.map((workflowFile) => (
                <option
                  key={workflowFile.id}
                  value={workflowFile.id}
                >
                  {getWorkflowTemplateDisplayName(
                    t,
                    workflowFile
                  )}
                </option>
              ))}
            </ForgeSelect>
          </label>}
          <ForgeButton variant="ember"
            disabled={
              (!bound && taskWorkflowFiles.length === 0) ||
              !dependenciesSatisfied
            }
            onClick={() => { close(); handleOpenWorkflowRunExecutorDialog(task.id); }}
            type="button"
          >
            {runs.length > 0
              ? t.workspace.rerunWorkflow
              : t.workspace.startRun}
          </ForgeButton>
          {!dependenciesSatisfied ? (
            <p className="task-dependency-note">
              {t.workspace.taskDependenciesBlocked}
            </p>
          ) : null}
        </div>
      ) : null}
      <div className="run-history">
        {runs.length === 0 ? (
          <MascotLaneEmpty variant="thinking">
            {t.workspace.noRunsForTask}
          </MascotLaneEmpty>
        ) : (
          runs.map((run, runIndex) => {
            const isLatestRun = runIndex === 0;
            const scope = isLatestRun ? t.workspace.latestWorkflowRun : t.workspace.historyWorkflowRun;

            return (
              <div
                className={`run-group ${
                  isLatestRun
                    ? "run-group-latest"
                    : "run-group-history"
                }`}
                key={run.workflowRun.id}
              >
                <div className="run-group-header">
                  <div className="run-group-summary">
                    <span
                      aria-hidden="true"
                      className={`status-dot status-${getNodeRunTone(
                        run.workflowRun.status
                      )}`}
                    />
                    <div className="run-group-title">
                      <span>{t.workspace.workflowRun}</span>
                      <strong>
                        {getStatusText(run.workflowRun.status, t.locale === "zh")}
                      </strong>
                    </div>
                    <span className="run-group-scope">
                      {scope}
                    </span>
                  </div>
                  <div className="run-group-meta">
                    <span className="run-group-timestamp">
                      {t.workspace.workflowRunUpdatedAtLabel}{" "}
                      {formatManagementTimestamp(
                        run.workflowRun.updatedAt
                      )}
                    </span>
                    <ForgeButton variant="secondary" size="sm"
                      className="run-detail-button"
                      aria-label={`${t.workspace.viewWorkflowRunDetails} · ${scope} · ${run.workflowRun.id}`}
                      onClick={() => {
                        close();
                        setWorkflowRunDetailDialog({ taskId: task.id, workflowRunId: run.workflowRun.id });
                      }}
                      type="button"
                    >
                      {t.workspace.viewWorkflowRunDetails}
                    </ForgeButton>
                  </div>
                </div>
                {isLatestRun ? (
                  <div className="node-run-list">
                    {run.nodeRuns.map((nodeRun) => {
                      const tone = getNodeRunTone(
                        nodeRun.status
                      );

                      return (
                        <div
                          className="node-run-row"
                          key={nodeRun.id}
                        >
                          <span
                            className={`status-dot status-${tone}`}
                          />
                          <span
                            className="node-run-id"
                            data-forge-hint={nodeRun.nodeId}
                          >
                            {nodeRun.nodeId}
                          </span>
                          <strong className="node-run-status">
                            {getStatusText(nodeRun.status, t.locale === "zh")}
                          </strong>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="run-group-folded-note">
                    {t.workspace.foldedWorkflowRunDetails}
                  </p>
                )}
              </div>
            );
          })
        )}
      </div>
    </ForgeDialog>
  );
  return <>{content}{typeof document === "undefined" ? dialog : createPortal(dialog, document.body)}</>;
}
