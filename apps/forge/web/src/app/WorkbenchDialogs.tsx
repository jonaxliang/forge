import { useMemo, useState } from "react";
import { SegmentedControl, ForgeCheckbox, ForgeButton, ForgeDialog, ForgeSelect, ForgeForm, ForgeInput, ForgeTextarea } from "@forge/ui";
import { ProjectManagerModal } from "../features/projects/ProjectManagerModal";
import { AnimatePresence } from "motion/react";
import { WorkflowPreviewGraph } from "../features/workflows/WorkflowPreviewGraph";
import { WorkflowBuilderForm, WorkflowImportForm } from "../features/workflows/WorkflowTemplateForms";
import { defaultWorkflowTemplates } from "../features/workflows/default-workflow-templates";
import { workflowStepSummary } from "../features/workflows/workflow-dag-layout";
import { MotionModalBackdrop, MotionModalPanel } from "../shared/components/Motion";
import { FORGE_BRAND_MARK_SRC, isIdleStatus, StatusMascotMessage } from "../shared/components/Feedback";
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
      src={FORGE_BRAND_MARK_SRC}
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
  const projectFormId = "workbench-project-create-form";
  const requirementFormId = "workbench-requirement-create-form";
  const workflowTemplateFormId = "workflow-template-dialog-form";
  const projectForm = renderProjectForm(workbench, { formId: projectFormId });
  const isZh = locale === "zh";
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
  const previewCopy = selectedBuiltinTemplate && t.templatePage.defaultTemplates[selectedBuiltinTemplate.key];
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
        id: file.id, name: file.name, group: labels[templateScope(file)], workflow: parseWorkflowDefinition(file.definition),
        steps: undefined
      })),
      ...defaultWorkflowTemplates.map(template => ({
        id: "builtin:" + template.key, name: t.templatePage.defaultTemplates[template.key].name,
        group: labels.builtin, workflow: template.workflow, steps: t.templatePage.defaultTemplates[template.key].steps
      }))
    ];
  }, [workflowFiles, t]);
  const selected = templateId ? options.find(option => option.id === templateId) : options[0];
  const requirementForm = (
    <ForgeForm id={requirementFormId} className="forge-dialog-form composer-form" onSubmit={async event => {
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
      <div className="forge-form-primary">
        <label className="forge-form-primary-field">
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
      </div>

      <div className="forge-form-secondary">
        <div className="forge-form-section-head">
          <span className="forge-form-section-title">{copy.workflowType}</span>
        </div>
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
          {selected?.workflow && (
            <p className="form-helper">{workflowStepSummary(selected.workflow, selected.steps)}</p>
          )}
        </>}
        <p className="form-helper">{!isModelConfigured ? copy.modelRequiredHelp : mode === "dynamic" ? copy.automatic : copy.fixed}</p>
      </div>

      <div className="forge-form-secondary">
        <div className="forge-form-section-head">
          <span className="forge-form-section-title">
            {isZh ? "名称与运行选项" : "Title & run options"}
          </span>
          <span className="forge-form-section-tag">
            {isZh ? "可选" : "Optional"}
          </span>
        </div>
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
        <div className="forge-form-check-list">
          {selectedProject?.workspacePath ? (
            <label>
              <ForgeCheckbox checked={isolated} onChange={e => setIsolated(e.target.checked)} />
              <span>{copy.isolatedWorkspace}</span>
            </label>
          ) : null}
          <label>
            <ForgeCheckbox checked={preview} onChange={e => setPreview(e.target.checked)} />
            <span>{copy.preview}</span>
          </label>
        </div>
      </div>
    </ForgeForm>
  );
  return (
    <AnimatePresence>
      {activeWorkbenchAction === "project" ? (
        <ForgeDialog
          open
          size="md"
          className="project-modal"
          closeLabel={`${t.workbench.close} ${t.workbench.newProject}`}
          description={t.setup.workspaceHeading}
          eyebrow={t.setup.workspaceEyebrow}
          onClose={() => {
            if (!workbench.projects.showProjectFormWorkspacePicker) {
              setActiveWorkbenchAction(null);
            }
          }}
          title={t.workbench.newProject}
          titleId="project-modal-heading"
          footer={
            <>
              <ForgeButton
                variant="secondary"
                onClick={() => setActiveWorkbenchAction(null)}
                type="button"
              >
                {t.taskViews.cancel}
              </ForgeButton>
              <ForgeButton variant="ember" form={projectFormId} type="submit">
                {t.setup.createProject}
              </ForgeButton>
            </>
          }
        >
          {projectForm}
          {!isIdleStatus(projectStatus) ? (
            <StatusMascotMessage
              className="live-note"
              status={projectStatus}
              t={t}
            />
          ) : null}
        </ForgeDialog>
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
        <ForgeDialog
          open
          size="md"
          closeLabel={t.workbench.closeRequirement}
          description={t.hero.heading}
          eyebrow={t.hero.eyebrow}
          onClose={() => {
            if (!busy) {
              setActiveWorkbenchAction(null);
            }
          }}
          title={t.workbench.newRequirement}
          titleId="requirement-modal-heading"
          footer={
            <>
              <ForgeButton
                variant="secondary"
                disabled={busy}
                form={requirementFormId}
                type="submit"
                value="draft"
              >
                {copy.draft}
              </ForgeButton>
              <ForgeButton
                variant="ember"
                className="cat-action-button"
                disabled={busy}
                form={requirementFormId}
                type="submit"
              >
                <CatActionIcon />
                <span>{preview ? copy.plan : copy.start}</span>
              </ForgeButton>
            </>
          }
        >
          {requirementForm}
          {!isIdleStatus(requirementStatus) ? (
            <StatusMascotMessage
              className="live-note"
              status={requirementStatus}
              t={t}
            />
          ) : null}
        </ForgeDialog>
      ) : null}

      {activeWorkflowTemplateDialog ? (
        <ForgeDialog
          open
          size="lg"
          className="workflow-template-modal"
          closeLabel={`${t.workbench.close} ${workflowTemplateDialogTitle}`}
          description={
            isNewWorkflowDialog
              ? t.templatePage.createDescription
              : t.templatePage.importDescription
          }
          eyebrow={t.templatePage.eyebrow}
          onClose={handleCloseWorkflowTemplateDialog}
          title={workflowTemplateDialogTitle}
          titleId="workflow-template-modal-heading"
          footer={
            <>
              <ForgeButton
                variant="secondary"
                onClick={handleCloseWorkflowTemplateDialog}
                type="button"
              >
                {t.taskViews.cancel}
              </ForgeButton>
              <ForgeButton
                variant="ember"
                form={workflowTemplateFormId}
                type="submit"
              >
                {isNewWorkflowDialog
                  ? t.templatePage.createWorkflow
                  : t.setup.importWorkflowTemplate}
              </ForgeButton>
            </>
          }
        >
          {isNewWorkflowDialog ? (
            <WorkflowBuilderForm
              key={scopeKey}
              formId={workflowTemplateFormId}
              project={selectedProject}
              builder={workflowBuilder}
              onSubmit={handleImportWorkflow}
              skills={skills}
              t={t}
            />
          ) : (
            <WorkflowImportForm
              key={scopeKey}
              formId={workflowTemplateFormId}
              project={selectedProject}
              initialSource={workbench.templates.copySource}
              onSubmit={handleImportWorkflow}
              t={t}
            />
          )}
          {!isIdleStatus(workflowImportStatus) ? (
            <StatusMascotMessage
              className="live-note"
              status={workflowImportStatus}
              t={t}
            />
          ) : null}
        </ForgeDialog>
      ) : null}

      {selectedWorkflowPreview && (
        <ForgeDialog
          key={selectedPreviewWorkflowId}
          open
          size="lg"
          className="workflow-preview-modal"
          eyebrow={t.templatePage.previewTitle}
          title={previewCopy?.name ?? (selectedWorkflowFile
            ? getWorkflowTemplateDisplayName(t, selectedWorkflowFile)
            : selectedWorkflowPreview.name)}
          description={previewCopy?.example}
          closeLabel={`${t.workbench.close} ${t.templatePage.previewTitle}`}
          onClose={() => setSelectedPreviewWorkflowId("")}
        >
          <WorkflowPreviewGraph preview={selectedWorkflowPreview} labels={previewCopy?.steps} t={t} />
        </ForgeDialog>
      )}
    </AnimatePresence>
  );
}
