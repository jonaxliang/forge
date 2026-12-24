import { ForgeButton } from "@forge/ui";
import { getRequirementClarificationPrompt } from "../features/requirements/planning";
import { AttentionInboxPanel } from "../features/workflows/AttentionInboxPanel";
import { WorkspaceIcon } from "../shared/components/WorkspaceIcon";
import { isIdleStatus, StatusMascotMessage } from "../shared/components/Feedback";
import type { Workbench } from "./useWorkbench";
import { renderProjectForm } from "./renderProjectForm";

export function WorkbenchHeader({ workbench }: { workbench: Workbench }) {
  const {
    navigation: {
      setActiveWorkbenchAction, locale, t, hasProjects, workbenchTitle,
      workbenchBody
    },
    projects: { projectStatus, selectedProjectId },
    board: { attentionInboxItems, directAttention, workflowRunsByTaskId, setWorkflowRunDetailDialog },
    sync: { refreshAttentionInbox, handleNavigatePage },
    workflowActions: { handleReviewWorkflowNodeRun, handleInboxAcceptTask, handleRetryTaskWorkflowNodeRun }
  } = workbench;
  const projectForm = renderProjectForm(workbench);

  return (
    <>
      {hasProjects ? (
        <AttentionInboxPanel
          directTasks={directAttention}
          onOpenDirectTask={task => handleNavigatePage("tasks", { project: selectedProjectId, task: task.id })}
          items={attentionInboxItems}
          workflowRunsByTaskId={workflowRunsByTaskId}
          onOpenRun={setWorkflowRunDetailDialog}
          locale={locale}
          onAcceptTask={async item => {
            if (item.taskId) await handleInboxAcceptTask(item);
            else workbench.planning.setRequirementAcceptanceDialogRequirementId(item.requirementId);
          }}
          onApproveNode={async (item) => {
            if (item.taskId && item.workflowRunId && item.nodeRunId) {
              await handleReviewWorkflowNodeRun(
                item.taskId,
                item.workflowRunId,
                item.nodeRunId,
                "approve"
              );
            }
          }}
          onOpenClarification={item => {
            const requirement = workbench.planning.projectRequirements.find(row => row.id === item.requirementId);
            if (requirement && getRequirementClarificationPrompt(requirement)) {
              workbench.requirementActions.openClarificationDialog(requirement);
            } else {
              handleNavigatePage("requirements");
            }
          }}
          onRequestChangesNode={async (item, feedback) => {
            if (item.taskId && item.workflowRunId && item.nodeRunId) {
              await handleReviewWorkflowNodeRun(
                item.taskId,
                item.workflowRunId,
                item.nodeRunId,
                "request_changes",
                feedback
              );
            }
          }}
          onRetryNode={async (item) => {
            if (item.taskId && item.workflowRunId && item.nodeRunId) {
              await handleRetryTaskWorkflowNodeRun(
                item.taskId,
                item.workflowRunId,
                item.nodeRunId
              );
              await refreshAttentionInbox();
            }
          }}
        />
      ) : null}
      <section
        className={`workbench-panel ${
          hasProjects ? "workbench-ready" : "workbench-empty"
        }`}
        aria-labelledby="workbench-heading"
      >
        <div className="workbench-copy">
          <h2 id="workbench-heading">{workbenchTitle}</h2>
          <p>{workbenchBody}</p>
        </div>

        {hasProjects ? (
          <div className="workspace-actions">
            <ForgeButton variant="ember" className="new-requirement" onClick={() => setActiveWorkbenchAction("requirement")} type="button">
              <WorkspaceIcon name="plus" />
              {t.workbench.newRequirement}
            </ForgeButton>
          </div>
        ) : (
          <div className="first-project-layout">
            <section className="first-project-card">
              {projectForm}
              {!isIdleStatus(projectStatus) ? (
                <StatusMascotMessage className="live-note" status={projectStatus} t={t} />
              ) : null}
            </section>
            <ol className="onboarding-list" aria-label={t.workbench.pathLabel}>
              <li>
                <strong>{t.workbench.pathProject}</strong>
                <span>{t.workbench.pathProjectHelp}</span>
              </li>
              <li>
                <strong>{t.workbench.pathRequirement}</strong>
                <span>{t.workbench.pathRequirementHelp}</span>
              </li>
              <li>
                <strong>{t.workbench.pathReview}</strong>
                <span>{t.workbench.pathReviewHelp}</span>
              </li>
            </ol>
          </div>
        )}
      </section>
    </>
  );
}
