import { ForgeButton } from "@forge/ui";
import { getRequirementClarificationPrompt } from "../features/requirements/planning";
import { AttentionInboxPanel } from "../features/workflows/AttentionInboxPanel";
import { WorkspaceIcon } from "../shared/components/WorkspaceIcon";
import { ForgeCatCompanion } from "../shared/components/ForgeCatCompanion";
import { isIdleStatus, MascotCue, StatusMascotMessage } from "../shared/components/Feedback";
import type { Workbench } from "./useWorkbench";
import { renderProjectForm } from "./renderProjectForm";

export function WorkbenchHeader({ workbench }: { workbench: Workbench }) {
  const {
    navigation: {
      setActiveWorkbenchAction, locale, t, hasProjects, workbenchTitle,
      workbenchBody
    },
    projects: { projectName, projectStatus, selectedProjectId },
    board: { attentionInboxItems, directAttention, workflowRunsByTaskId, setWorkflowRunDetailDialog },
    sync: { refreshAttentionInbox, handleNavigatePage },
    workflowActions: { handleReviewWorkflowNodeRun, handleInboxAcceptTask, handleRetryTaskWorkflowNodeRun }
  } = workbench;
  const projectForm = renderProjectForm(workbench, { onboarding: !hasProjects });
  const trimmedProjectName = projectName.trim();
  const hasProjectName = trimmedProjectName.length > 0;
  const firstRequirement = Boolean(selectedProjectId) && !workbench.navigation.hasGeneratedWork &&
    !attentionInboxItems.length && !directAttention.length;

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
        }${firstRequirement ? " first-requirement" : ""}`}
        aria-labelledby="workbench-heading"
      >
        {hasProjects ? (
          <>
            {firstRequirement && <ForgeCatCompanion locale={locale} mood="idea" />}
            <div className="workbench-copy">
              <h2 id="workbench-heading">{workbenchTitle}</h2>
              <p>{workbenchBody}</p>
            </div>
            <div className="workspace-actions">
              <ForgeButton variant="ember" className="new-requirement" onClick={() => setActiveWorkbenchAction("requirement")} type="button">
                <WorkspaceIcon name="plus" />
                {t.workbench.newRequirement}
              </ForgeButton>
            </div>
          </>
        ) : (
          <>
            <div className="onboarding-ambient" aria-hidden="true">
              <span className="onboarding-glow onboarding-glow-primary" />
              <span className="onboarding-glow onboarding-glow-secondary" />
              <span className="onboarding-mote mote-1" />
              <span className="onboarding-mote mote-2" />
              <span className="onboarding-mote mote-3" />
              <span className="onboarding-mote mote-4" />
            </div>

            <div className="first-project-header">
              <div className="first-project-mascot-wrap" aria-hidden="true">
                <span className={`first-project-mascot-halo${hasProjectName ? " is-ready" : ""}`} />
                <MascotCue className="first-project-mascot" variant={hasProjectName ? "ready" : "guide"} />
              </div>
              <div className="workbench-copy">
                <h2 id="workbench-heading">{workbenchTitle}</h2>
                <p>{workbenchBody}</p>
                <p
                  className={`onboarding-gentle-reminder${hasProjectName ? " is-ready" : ""}`}
                  aria-live="polite"
                >
                  <span className="onboarding-reminder-dot" aria-hidden="true" />
                  <span>
                    {hasProjectName
                      ? t.workbench.onboardingHintReady(trimmedProjectName)
                      : t.workbench.onboardingHintIdle}
                  </span>
                </p>
              </div>
            </div>

            <div className="first-project-layout">
              <section className={`first-project-card${hasProjectName ? " is-ready" : ""}`}>
                {projectForm}
                {!isIdleStatus(projectStatus) ? (
                  <StatusMascotMessage className="live-note" status={projectStatus} t={t} />
                ) : null}
              </section>

              <aside className="first-project-guide">
                <div className="onboarding-guide-header">
                  <h3>{t.workbench.onboardingGuideTitle}</h3>
                  <span className={`onboarding-guide-progress${hasProjectName ? " is-ready" : ""}`}>
                    {hasProjectName
                      ? t.workbench.onboardingStepReady
                      : t.workbench.onboardingStepProgress(1, 3)}
                  </span>
                </div>
                <ol className="onboarding-list" aria-label={t.workbench.pathLabel}>
                  <li className={hasProjectName ? "is-done" : "is-active"}>
                    <span className="onboarding-step-marker" aria-hidden="true">
                      {hasProjectName ? <WorkspaceIcon name="done" /> : "1"}
                    </span>
                    <div className="onboarding-step-copy">
                      <strong>{t.workbench.pathProject}</strong>
                      <span>{t.workbench.pathProjectHelp}</span>
                    </div>
                  </li>
                  <li className={hasProjectName ? "is-active" : undefined}>
                    <span className="onboarding-step-marker" aria-hidden="true">2</span>
                    <div className="onboarding-step-copy">
                      <strong>{t.workbench.pathRequirement}</strong>
                      <span>{t.workbench.pathRequirementHelp}</span>
                    </div>
                  </li>
                  <li>
                    <span className="onboarding-step-marker" aria-hidden="true">3</span>
                    <div className="onboarding-step-copy">
                      <strong>{t.workbench.pathReview}</strong>
                      <span>{t.workbench.pathReviewHelp}</span>
                    </div>
                  </li>
                </ol>
                <p className="onboarding-guide-tip">{t.workbench.onboardingTip}</p>
              </aside>
            </div>
          </>
        )}
      </section>
    </>
  );
}
