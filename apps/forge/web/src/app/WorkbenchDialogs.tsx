import { ForgeButton, ForgeForm, ForgeInput, ForgeTextarea } from "@forge/ui";
import { ProjectManagerModal } from "../features/projects/ProjectManagerModal";
import { AnimatePresence } from "motion/react";
import { WorkflowPreviewGraph } from "../features/workflows/WorkflowPreviewGraph";
import { WorkflowBuilderForm, WorkflowImportForm } from "../features/workflows/WorkflowTemplateForms";
import { defaultWorkflowTemplates } from "../features/workflows/default-workflow-templates";
import { MotionModalBackdrop, MotionModalPanel } from "../shared/components/Motion";
import { isIdleStatus, StatusMascotMessage } from "../shared/components/Feedback";
import { parseWorkflowDefinition, isTaskWorkflowTemplate, getWorkflowTemplateDisplayName } from "../features/workflows/templates";
import type { Workbench } from "./useWorkbench";
import { renderProjectForm } from "./renderProjectForm";

function CatActionIcon({ className = "" }: { className?: string }) {
  return (
    <img
      alt=""
      aria-hidden="true"
      className={`cat-action-icon ${className}`.trim()}
      height="24"
      src="/brand/mascot/forge-cat-mascot-guide.png"
      width="24"
    />
  );
}

export function WorkbenchDialogs({ workbench }: { workbench: Workbench }) {
  const {
    navigation: { activeWorkbenchAction, setActiveWorkbenchAction, locale, t },
    templates: {
      activeWorkflowTemplateDialog, workflowBuilder, selectedPreviewWorkflowId,
      setSelectedPreviewWorkflowId, workflowPreview, workflowFiles, workflowImportStatus
    },
    projects: { selectedProjectId, projects, projectStatus },
    settings: { skills, isModelConfigured },
    planning: {
      requirements, requirementTitle, setRequirementTitle, requirementBody, setRequirementBody,
      requirementStatus
    },
    board: { tasks },
    sync: { handleCloseWorkflowTemplateDialog },
    projectActions: {
      handleSelectProject, handleRenameProjectById, handleCreateProjectByName,
      handleDeleteProjectById
    },
    workflowActions: { handleImportWorkflow },
    requirementActions: { handleCreateRequirement }
  } = workbench;
  const projectForm = renderProjectForm(workbench);
  const selectedBuiltinTemplate = selectedPreviewWorkflowId.startsWith("builtin:")
    ? defaultWorkflowTemplates.find(
        (template) => `builtin:${template.key}` === selectedPreviewWorkflowId
      ) ?? null
    : null;
  const selectedWorkflowFile =
    workflowFiles.find(
      (workflowFile) =>
        workflowFile.id === selectedPreviewWorkflowId &&
        isTaskWorkflowTemplate(workflowFile)
    ) ?? null;
  const parsedSelectedWorkflow = selectedWorkflowFile
    ? parseWorkflowDefinition(selectedWorkflowFile.definition)
    : null;
  const selectedWorkflowPreview =
    selectedBuiltinTemplate?.workflow ??
    parsedSelectedWorkflow ??
    (selectedWorkflowFile?.id === selectedPreviewWorkflowId
      ? workflowPreview
      : null);
  const isNewWorkflowDialog = activeWorkflowTemplateDialog === "new";
  const workflowTemplateDialogTitle = isNewWorkflowDialog
    ? t.templatePage.newWorkflow
    : t.templatePage.importWorkflow;

  const requirementForm = (
    <ForgeForm className="composer-form" onSubmit={handleCreateRequirement}>
      <label>
        {t.hero.nameLabel}
        <ForgeInput
          data-testid="requirement-title-input"
          minLength={1}
          onChange={(event) => setRequirementTitle(event.target.value)}
          placeholder={t.hero.namePlaceholder}
          required
          value={requirementTitle}
        />
      </label>
      <label>
        {t.hero.bodyLabel}
        <ForgeTextarea
          className="composer-textarea"
          data-testid="requirement-body-textarea"
          onChange={(event) => setRequirementBody(event.target.value)}
          placeholder={t.hero.bodyPlaceholder}
          required
          value={requirementBody}
        />
      </label>
      <div className="composer-actions">
        <p className="form-helper">
          {isModelConfigured
            ? t.workbench.defaultWorkflowHelp
            : t.workbench.modelRequiredHelp}
        </p>
        <ForgeButton variant="custom" className="cat-action-button" type="submit">
          <CatActionIcon />
          <span>{t.hero.createRequirement}</span>
        </ForgeButton>
      </div>
    </ForgeForm>
  );
  return (
    <AnimatePresence>
      {activeWorkbenchAction === "project" ? (
        <MotionModalBackdrop
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setActiveWorkbenchAction(null);
            }
          }}
        >
          <MotionModalPanel
            aria-labelledby="project-modal-heading"
            aria-modal="true"
            className="requirement-modal project-modal"
            role="dialog"
          >
            <div className="modal-heading">
              <div className="section-heading">
                <p className="studio-label">{t.setup.workspaceEyebrow}</p>
                <h2 id="project-modal-heading">{t.workbench.newProject}</h2>
                <p>{t.setup.workspaceHeading}</p>
              </div>
              <ForgeButton variant="custom"
                aria-label={`${t.workbench.close} ${t.workbench.newProject}`}
                className="button-secondary modal-close"
                onClick={() => setActiveWorkbenchAction(null)}
                type="button"
              >
                {t.workbench.close}
              </ForgeButton>
            </div>
            {projectForm}
            {!isIdleStatus(projectStatus) ? (
              <StatusMascotMessage
                className="live-note"
                status={projectStatus}
                t={t}
              />
            ) : null}
          </MotionModalPanel>
        </MotionModalBackdrop>
      ) : null}

      {activeWorkbenchAction === "projects" ? (
        <MotionModalBackdrop
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setActiveWorkbenchAction(null);
            }
          }}
        >
          <MotionModalPanel
            aria-labelledby="project-manager-heading"
            aria-modal="true"
            className="requirement-modal project-manager-modal"
            role="dialog"
          >
            <ProjectManagerModal
              locale={locale}
              onClose={() => setActiveWorkbenchAction(null)}
              onCreateProject={handleCreateProjectByName}
              onDeleteProject={handleDeleteProjectById}
              onRenameProject={handleRenameProjectById}
              onSelectProject={handleSelectProject}
              projects={projects}
              requirements={requirements}
              selectedProjectId={selectedProjectId}
              tasks={tasks}
            />
          </MotionModalPanel>
        </MotionModalBackdrop>
      ) : null}

      {activeWorkbenchAction === "requirement" ? (
        <MotionModalBackdrop
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setActiveWorkbenchAction(null);
            }
          }}
        >
          <MotionModalPanel
            aria-labelledby="requirement-modal-heading"
            aria-modal="true"
            className="requirement-modal"
            role="dialog"
          >
            <div className="modal-heading">
              <div className="section-heading">
                <p className="studio-label">{t.hero.eyebrow}</p>
                <h2 id="requirement-modal-heading">
                  {t.workbench.newRequirement}
                </h2>
                <p>{t.hero.heading}</p>
              </div>
              <ForgeButton variant="custom"
                aria-label={t.workbench.closeRequirement}
                className="button-secondary modal-close"
                onClick={() => setActiveWorkbenchAction(null)}
                type="button"
              >
                {t.workbench.close}
              </ForgeButton>
            </div>
            {requirementForm}
            {!isIdleStatus(requirementStatus) ? (
              <StatusMascotMessage
                className="live-note"
                status={requirementStatus}
                t={t}
              />
            ) : null}
          </MotionModalPanel>
        </MotionModalBackdrop>
      ) : null}

      {activeWorkflowTemplateDialog ? (
        <MotionModalBackdrop
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              handleCloseWorkflowTemplateDialog();
            }
          }}
        >
          <MotionModalPanel
            aria-labelledby="workflow-template-modal-heading"
            aria-modal="true"
            className="requirement-modal workflow-template-modal"
            role="dialog"
          >
            <div className="modal-heading">
              <div className="section-heading">
                <p className="studio-label">{t.templatePage.eyebrow}</p>
                <h2 id="workflow-template-modal-heading">
                  {workflowTemplateDialogTitle}
                </h2>
                <p>
                  {isNewWorkflowDialog
                    ? t.templatePage.createDescription
                    : t.templatePage.importDescription}
                </p>
              </div>
              <ForgeButton variant="custom"
                aria-label={`${t.workbench.close} ${workflowTemplateDialogTitle}`}
                className="button-secondary modal-close"
                onClick={handleCloseWorkflowTemplateDialog}
                type="button"
              >
                {t.workbench.close}
              </ForgeButton>
            </div>
            {isNewWorkflowDialog ? (
              <WorkflowBuilderForm
                builder={workflowBuilder}
                onSubmit={handleImportWorkflow}
                skills={skills}
                t={t}
              />
            ) : (
              <WorkflowImportForm onSubmit={handleImportWorkflow} t={t} />
            )}
            {!isIdleStatus(workflowImportStatus) ? (
              <StatusMascotMessage
                className="live-note"
                status={workflowImportStatus}
                t={t}
              />
            ) : null}
          </MotionModalPanel>
        </MotionModalBackdrop>
      ) : null}

      {selectedWorkflowPreview ? (
        <MotionModalBackdrop
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setSelectedPreviewWorkflowId("");
            }
          }}
        >
          <MotionModalPanel
            aria-labelledby="workflow-preview-modal-heading"
            aria-modal="true"
            className="requirement-modal workflow-preview-modal"
            role="dialog"
          >
            <div className="modal-heading">
              <div className="section-heading">
                <p className="studio-label">{t.templatePage.previewEyebrow}</p>
                <h2 id="workflow-preview-modal-heading">
                  {selectedBuiltinTemplate?.workflow.name ??
                    (selectedWorkflowFile
                      ? getWorkflowTemplateDisplayName(t, selectedWorkflowFile)
                      : selectedWorkflowPreview.name)}
                </h2>
                <p>{t.templatePage.previewDescription}</p>
              </div>
              <ForgeButton variant="custom"
                aria-label={`${t.workbench.close} ${t.templatePage.previewTitle}`}
                className="button-secondary modal-close"
                onClick={() => setSelectedPreviewWorkflowId("")}
                type="button"
              >
                {t.workbench.close}
              </ForgeButton>
            </div>
            <WorkflowPreviewGraph
              preview={selectedWorkflowPreview}
              title={selectedWorkflowFile
                ? getWorkflowTemplateDisplayName(t, selectedWorkflowFile)
                : selectedWorkflowPreview.name}
              t={t}
            />
          </MotionModalPanel>
        </MotionModalBackdrop>
      ) : null}
    </AnimatePresence>
  );
}
