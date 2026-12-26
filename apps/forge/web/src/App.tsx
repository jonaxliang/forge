import { ForgeButton, ForgeFeedbackLayer } from "@forge/ui";
import { TaskModeWorkspace } from "./features/tasks/TaskModeWorkspace";
import { AnimatePresence } from "motion/react";
import { ArtifactPreview } from "./features/artifacts/ArtifactPreview";
import { WorkflowRunDetail } from "./features/workflows/WorkflowRunDetail";
import { MotionShell } from "./shared/components/Motion";
import { MascotCue } from "./shared/components/Feedback";
import { ProjectArtifacts } from "./features/artifacts/ProjectArtifacts";
import { AppNavigation } from "./app/AppNavigation";
import { useWorkbench, type AppProps } from "./app/useWorkbench";
import { renderPlanningDialogs } from "./app/renderPlanningDialogs";
import { renderRunDialogs } from "./app/renderRunDialogs";
import { WorkbenchHeader } from "./app/WorkbenchHeader";
import { RequirementsPage } from "./app/RequirementsPage";
import { SettingsPage } from "./app/SettingsPage";
import { WorkflowTemplatesPage } from "./app/WorkflowTemplatesPage";
import { ControlRoom } from "./app/ControlRoom";
import { WorkbenchDialogs } from "./app/WorkbenchDialogs";
import "./styles/index.css";
import "@forge/ui/components.css";

export function App(props: AppProps = {}) {
  const workbench = useWorkbench(props);
  const {
    navigation: {
      activePage, pageRef, setActiveWorkbenchAction, locale, t,
      showControlRoomPanels, showModelConfigurationStatus
    },
    projects: { selectedProjectId, projects, setProjects, setEditedProjectName, selectedProject },
    templates: { workflowFiles },
    artifacts: {
      artifactFormatFilter, setArtifactFormatFilter, artifactPreviewDialog, setArtifactPreviewDialog,
      projectArtifacts
    },
    settings: {
      executionSettings, defaultExecutorType, localClis, localCliQuotas,
      refreshingLocalCliQuotas, defaultLocalCliPreset
    },
    board: {
      workflowRunDetailDialog, setWorkflowRunDetailDialog, tasks, workflowRunsByTaskId,
      dispatchTasks, reconnectVersion, retryingNodeRunIds, detailReviewFeedbackByNodeId,
      setDetailReviewFeedbackByNodeId, directTasks
    },
    sync: { handleNavigatePage, refreshLocalCliQuotas },
    projectActions: { handleSelectProject },
    workflowActions: {
      handleReviewWorkflowNodeRun, handleCancelWorkflowRun, handleRetryTaskWorkflowNodeRun
    }
  } = workbench;
  const activeWorkflowRunDetailTask = workflowRunDetailDialog
    ? tasks.find((task) => task.id === workflowRunDetailDialog.taskId)
    : undefined;
  const activeWorkflowRunDetail = workflowRunDetailDialog
    ? (workflowRunsByTaskId[workflowRunDetailDialog.taskId] ?? []).find(
        (run) => run.workflowRun.id === workflowRunDetailDialog.workflowRunId
      )
    : undefined;
  const activeWorkflowRunDetailFile = activeWorkflowRunDetail
    ? workflowFiles.find(
        (workflowFile) =>
          workflowFile.id === activeWorkflowRunDetail.workflowRun.workflowFileId
      )
    : undefined;
  const { renderWorkflowRunExecutorDialog, renderRequirementAcceptanceDialog } = renderRunDialogs(workbench);
  const { renderDecompositionDialog, renderRequirementActionDialog, renderClarificationDialog, renderRequirementNameDialog } = renderPlanningDialogs(workbench);

  return (
    <MotionShell>
      <ForgeFeedbackLayer messages={t.validation} />
      <AnimatePresence>
        {renderDecompositionDialog()}
        {renderRequirementActionDialog()}
        {renderClarificationDialog()}
        {renderRequirementNameDialog()}
        {renderWorkflowRunExecutorDialog()}
        {renderRequirementAcceptanceDialog()}
        {activeWorkflowRunDetail ? (
          <WorkflowRunDetail
            key="run"
            t={t}
            run={activeWorkflowRunDetail}
            task={activeWorkflowRunDetailTask}
            file={activeWorkflowRunDetailFile}
            retryingNodeRunIds={retryingNodeRunIds}
            feedback={detailReviewFeedbackByNodeId}
            onFeedbackChange={(id, value) =>
              setDetailReviewFeedbackByNodeId((prev) => ({ ...prev, [id]: value }))
            }
            onClose={() => setWorkflowRunDetailDialog(null)}
            onCancel={handleCancelWorkflowRun}
            onRetry={handleRetryTaskWorkflowNodeRun}
            onReview={handleReviewWorkflowNodeRun}
          />
        ) : null}
        {artifactPreviewDialog ? (
          <ArtifactPreview
            key="artifact"
            t={t}
            artifact={artifactPreviewDialog}
            onClose={() => setArtifactPreviewDialog(null)}
          />
        ) : null}
      </AnimatePresence>
      <AppNavigation
        attentionCount={workbench.board.attentionInboxItems.length + workbench.board.directAttention.length}
        t={t}
        projects={projects}
        selectedProjectId={selectedProjectId}
        activePage={activePage}
        executor={{ defaultExecutorType, defaultLocalCliPreset, localClis, localCliQuotas, executionSettings }}
        onNavigate={handleNavigatePage}
        onSelectProject={handleSelectProject}
        onProjectAction={setActiveWorkbenchAction}
        onModelSettings={() => handleNavigatePage("settings", undefined, "model")}
      />

      <header className="studio-hero" ref={pageRef}>
        {showModelConfigurationStatus ? (
          <ForgeButton variant="custom"
            aria-live="polite"
            className="persistent-status-bar persistent-status-bar-danger"
            onClick={() => handleNavigatePage("settings", undefined, "model")}
            type="button"
          >
            <MascotCue className="mascot-cue-alert" variant="blocked" />
            <span>{t.status.modelNotConfigured}</span>
            <strong>{t.nav.settings}</strong>
          </ForgeButton>
        ) : null}

        {activePage === "tasks" && workbench.board.loadingTasks ? (
          <p role="status">{t.taskViews.loadingTasks}</p>
        ) : activePage === "tasks" ? (
          <TaskModeWorkspace
            automationVersion={workbench.board.automationVersion}
            templates={workflowFiles}
            key={selectedProject?.id}
            executionSettings={executionSettings}
            hasProjects={projects.length > 0}
            localClis={localClis}
            localCliQuotas={localCliQuotas}
            refreshingLocalCliQuotas={refreshingLocalCliQuotas}
            onRefreshLocalCliQuotas={() => void refreshLocalCliQuotas(true)}
            locale={locale}
            onCreateProject={() => setActiveWorkbenchAction("project")}
            onManageProjects={() => setActiveWorkbenchAction("projects")}
            onOpenSettings={() => handleNavigatePage("settings", undefined, "model")}
            onProjectUpdated={(updatedProject) => {
              setProjects((currentProjects) =>
                currentProjects.map((project) =>
                  project.id === updatedProject.id ? updatedProject : project
                )
              );
              if (updatedProject.id === selectedProjectId) {
                setEditedProjectName(updatedProject.name);
              }
            }}
            onTaskCreated={(task) => dispatchTasks({ type: "merge", tasks: [task] })}
            onTaskUpdated={(task) => dispatchTasks({ type: "merge", tasks: [task] })}
            onTaskDeleted={(taskId) => dispatchTasks({ type: "task.deleted", taskId })}
            onWorkflowRunsUpdated={(taskId, runs) =>
              dispatchTasks({ type: "merge", runs: { [taskId]: runs } })
            }
            project={selectedProject}
            tasks={directTasks}
            reconnectVersion={reconnectVersion}
            workflowRunsByTaskId={workflowRunsByTaskId}
          />
        ) : activePage === "control-room" ? (
          <WorkbenchHeader workbench={workbench} />
        ) : activePage === "requirements" ? (
          <RequirementsPage workbench={workbench} />
        ) : activePage === "artifacts" ? (
          <section className="artifacts-page" aria-labelledby="project-artifacts-heading">
            <ProjectArtifacts
              t={t}
              hasProject={Boolean(selectedProject)}
              hasProjects={projects.length > 0}
              onProjectAction={setActiveWorkbenchAction}
              projectArtifacts={projectArtifacts}
              artifactFormatFilter={artifactFormatFilter}
              setArtifactFormatFilter={setArtifactFormatFilter}
              setArtifactPreviewDialog={setArtifactPreviewDialog}
            />
          </section>
        ) : activePage === "settings" ? (
          <SettingsPage workbench={workbench} />
        ) : (
          <WorkflowTemplatesPage workbench={workbench} />
        )}
      </header>

      <WorkbenchDialogs workbench={workbench} />

      {activePage === "control-room" && showControlRoomPanels ? (
        <ControlRoom key={selectedProjectId} workbench={workbench} initialTaskDetailId={props.initialTaskDetailId} />
      ) : null}
      <footer className="studio-footer">
        <div>
          <strong>{t.footer.brand}</strong>
          <span>{t.footer.description}</span>
        </div>
      </footer>
    </MotionShell>
  );
}
