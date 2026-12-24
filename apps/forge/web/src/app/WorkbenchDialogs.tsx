import { useMemo, useState } from "react";
import { SegmentedControl, ForgeCheckbox, ForgeButton, ForgeSelect, ForgeForm, ForgeInput, ForgeTextarea } from "@forge/ui";
import { ProjectManagerModal } from "../features/projects/ProjectManagerModal";
import { AnimatePresence } from "motion/react";
import { WorkflowPreviewGraph } from "../features/workflows/WorkflowPreviewGraph";
import { WorkflowBuilderForm, WorkflowImportForm } from "../features/workflows/WorkflowTemplateForms";
import { defaultWorkflowTemplates } from "../features/workflows/default-workflow-templates";
import { MotionModalBackdrop, MotionModalPanel } from "../shared/components/Motion";
import { isIdleStatus, StatusMascotMessage } from "../shared/components/Feedback";
import { parseWorkflowDefinition, isTaskWorkflowTemplate, getWorkflowTemplateDisplayName, templateScope, templateScopeLabels } from "../features/workflows/templates";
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
    projects: { selectedProject, selectedProjectId, projects, projectStatus },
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
  const scopeKey = selectedProjectId + ":" + selectedProject?.workspacePath;
  const isNewWorkflowDialog = activeWorkflowTemplateDialog === "new";
  const workflowTemplateDialogTitle = isNewWorkflowDialog
    ? t.templatePage.newWorkflow
    : t.templatePage.importWorkflow;

  const [mode, setMode] = useState<"dynamic" | "predefined">("dynamic");
  const [preview, setPreview] = useState(false);
  const [isolated, setIsolated] = useState(false);
  const [templateId, setTemplateId] = useState("");
  const [busy, setBusy] = useState(false);
  const copy = t.workbench;
  const options = useMemo(() => {
    const labels = templateScopeLabels(t);
    return [
      ...workbench.templates.visibleStoredWorkflowTemplates.map(file => ({
        id: file.id, name: file.name, group: labels[templateScope(file)], workflow: parseWorkflowDefinition(file.definition)
      })),
      ...defaultWorkflowTemplates.map(template => ({
        id: "builtin:" + template.key, name: template.workflow.name, group: labels.builtin, workflow: template.workflow
      }))
    ];
  }, [workflowFiles, t]);
  const selected = templateId ? options.find(option => option.id === templateId) : options[0];
  const requirementForm = (
    <ForgeForm className="composer-form" onSubmit={async event => {
      event.preventDefault();
      if (busy || (mode === "predefined" && !selected)) return;
      const draft = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "draft";
      setBusy(true);
      try {
        if (await handleCreateRequirement(
          mode,
          selected?.id ?? "",
          draft ? "draft" : preview ? "preview" : "run",
          Boolean(selectedProject?.workspacePath && isolated)
        )) {
          setMode("dynamic");
          setPreview(false);
          setIsolated(false);
          setTemplateId("");
        }
      } finally { setBusy(false); }
    }}>
      <label>
        {t.hero.nameLabel}
        <ForgeInput
          data-testid="requirement-title-input"
          minLength={1}
          onChange={(event) => setRequirementTitle(event.target.value)}
          placeholder={copy.optionalTitle}
          value={requirementTitle}
        />
      </label>
      <label>
        {t.hero.bodyLabel}
        <ForgeTextarea
          className="composer-textarea"
          autoFocus
          data-testid="requirement-body-textarea"
          onChange={(event) => setRequirementBody(event.target.value)}
          placeholder={t.hero.bodyPlaceholder}
          required
          value={requirementBody}
        />
      </label>
      <SegmentedControl<"dynamic" | "predefined">
        aria-label={copy.workflowType}
        value={mode}
        onChange={setMode}
        options={[
          { value: "dynamic", label: copy.dynamic },
          { value: "predefined", label: copy.predefined }
        ]}
      />
      {mode === "predefined" && <>
        <ForgeSelect required aria-label={copy.predefined} value={selected?.id ?? ""} onChange={e => setTemplateId(e.target.value)}>
          {!selected && <option value="">{t.workspace.unknownWorkflowTemplate}</option>}
          {[...new Set(options.map(option => option.group))].map(group =>
            <optgroup key={group} label={group}>
              {options.filter(option => option.group === group).map(option =>
                <option value={option.id} key={option.id}>{option.name}</option>)}
            </optgroup>)}
        </ForgeSelect>
        <p className="form-helper">{selected?.workflow?.nodes.map(node => node.id).join(" → ")}</p>
      </>}
      <p className="form-helper">{!isModelConfigured ? copy.modelRequiredHelp : mode === "dynamic" ? copy.automatic : copy.fixed}</p>
      {selectedProject?.workspacePath ? (
        <label>
          <ForgeCheckbox checked={isolated} onChange={e => setIsolated(e.target.checked)} /> {copy.isolatedWorkspace}
        </label>
      ) : null}
      <label><ForgeCheckbox checked={preview} onChange={e => setPreview(e.target.checked)} /> {copy.preview}</label>
      <div className="composer-actions">
        <ForgeButton variant="secondary" value="draft" disabled={busy} type="submit">{copy.draft}</ForgeButton>
        <ForgeButton variant="ember" className="cat-action-button" disabled={busy} type="submit">
          <CatActionIcon />
          <span>{preview ? copy.plan : copy.start}</span>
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
              <ForgeButton variant="secondary"
                aria-label={`${t.workbench.close} ${t.workbench.newProject}`}
                className="modal-close"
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
              <ForgeButton variant="secondary"
                aria-label={t.workbench.closeRequirement}
                className="modal-close"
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
              <ForgeButton variant="secondary"
                aria-label={`${t.workbench.close} ${workflowTemplateDialogTitle}`}
                className="modal-close"
                onClick={handleCloseWorkflowTemplateDialog}
                type="button"
              >
                {t.workbench.close}
              </ForgeButton>
            </div>
            {isNewWorkflowDialog ? (
              <WorkflowBuilderForm
                key={scopeKey} project={selectedProject}
                builder={workflowBuilder}
                onSubmit={handleImportWorkflow}
                skills={skills}
                t={t}
              />
            ) : (
              <WorkflowImportForm key={scopeKey} project={selectedProject} initialSource={workbench.templates.copySource}
                onSubmit={handleImportWorkflow} t={t} />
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
              <ForgeButton variant="secondary"
                aria-label={`${t.workbench.close} ${t.templatePage.previewTitle}`}
                className="modal-close"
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
