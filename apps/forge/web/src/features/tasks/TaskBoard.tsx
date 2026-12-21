import type { Requirement, Task, WorkflowFileMetadata, WorkflowRunWithNodes } from "@forge/sdk";
import { StatusBadge } from "@forge/ui";
import type { getMessages } from "../../i18n";
import { MascotLaneEmpty, getNodeRunTone, type StatusTone } from "../../shared/components/Feedback";
import { formatManagementTimestamp } from "../../shared/time";
import { getOrderedWorkflowRuns, getWorkflowTemplateDisplayName } from "../workflows";
import { areTaskDependenciesSatisfied, canStartTaskWorkflow } from "./board";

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
  t, visibleTaskBoardTasks, projectTasks, projectRequirements, workflowRunsByTaskId,
  taskWorkflowFiles, getSelectedTaskWorkflowId, handleSelectTaskWorkflow,
  handleOpenWorkflowRunExecutorDialog, setWorkflowRunDetailDialog
}: {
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
  const taskTitles = new Map(projectTasks.map((task) => [task.id, task.title]));
  const requirements = new Map(projectRequirements.map((item) => [item.id, item]));
  return (
    <div className="task-board" aria-label={t.workspace.taskBoardLabel}>
      {taskStatuses.map((status) => {
        const columnTasks = visibleTaskBoardTasks.filter(
          (task) => task.status === status
        );

        return (
          <section className="task-column" key={status}>
            <div className="task-column-header">
              <h3>{t.taskStatus[status]}</h3>
              <span>{columnTasks.length}</span>
            </div>
            <div className="task-list">
              {columnTasks.length === 0 ? (
                <MascotLaneEmpty quiet variant="guide">
                  {t.workspace.noTasks}
                </MascotLaneEmpty>
              ) : (
                columnTasks.map((task) => {
                  const sourceRequirement = requirements.get(task.requirementId);
                  const runs = getOrderedWorkflowRuns(
                    workflowRunsByTaskId[task.id] ?? []
                  );
                  const dependencyLabels = task.dependsOn.map((id) => taskTitles.get(id) ?? id);
                  const dependenciesSatisfied =
                    areTaskDependenciesSatisfied(
                      task,
                      workflowRunsByTaskId
                    );
                  const canStart = canStartTaskWorkflow(task);
                  const selectedTaskWorkflowId =
                    getSelectedTaskWorkflowId(task.id);

                  return (
                    <article className="task-card" key={task.id}>
                      <div className="task-card-header">
                        <div>
                          <h3>{task.title}</h3>
                          <p>
                            {t.workspace.sourceLabel}{" "}
                            {sourceRequirement?.title ??
                              task.requirementId}
                          </p>
                          <p>
                            {t.workspace.executorLabel}{" "}
                            {task.executorLabel}
                          </p>
                          {dependencyLabels.length > 0 ? (
                            <p>
                              {t.workspace.taskDependenciesLabel}{" "}
                              {dependencyLabels.join(", ")}
                            </p>
                          ) : null}
                        </div>
                        <StatusBadge tone={getTaskStatusTone(task.status)}>
                          {t.taskStatus[task.status]}
                        </StatusBadge>
                      </div>
                      {canStart ? (
                        <div className="task-run-controls">
                          <label>
                            {t.workspace.runWorkflowTemplateLabel}
                            <select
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
                            </select>
                          </label>
                          <button
                            disabled={
                              taskWorkflowFiles.length === 0 ||
                              !dependenciesSatisfied
                            }
                            onClick={() =>
                              handleOpenWorkflowRunExecutorDialog(task.id)
                            }
                            type="button"
                          >
                            {runs.length > 0
                              ? t.workspace.rerunWorkflow
                              : t.workspace.startRun}
                          </button>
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
                                        {run.workflowRun.status}
                                      </strong>
                                    </div>
                                    <span className="run-group-scope">
                                      {isLatestRun
                                        ? t.workspace.latestWorkflowRun
                                        : t.workspace.historyWorkflowRun}
                                    </span>
                                  </div>
                                  <div className="run-group-meta">
                                    <span className="run-group-timestamp">
                                      {t.workspace.workflowRunUpdatedAtLabel}{" "}
                                      {formatManagementTimestamp(
                                        run.workflowRun.updatedAt
                                      )}
                                    </span>
                                    <button
                                      className="button-secondary run-detail-button"
                                      onClick={() =>
                                        setWorkflowRunDetailDialog({
                                          taskId: task.id,
                                          workflowRunId: run.workflowRun.id
                                        })
                                      }
                                      type="button"
                                    >
                                      {t.workspace.viewWorkflowRunDetails}
                                    </button>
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
                                            title={nodeRun.nodeId}
                                          >
                                            {nodeRun.nodeId}
                                          </span>
                                          <strong className="node-run-status">
                                            {nodeRun.status}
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
                    </article>
                  );
                })
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
