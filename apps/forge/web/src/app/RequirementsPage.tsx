import { useState } from "react";
import { saveRequirementTemplate, type Requirement } from "@forge/sdk";
import { parseWorkflowDefinition } from "../features/workflows/templates";
import { WorkflowScope } from "../features/workflows/WorkflowTemplateForms";
import { ForgeDialog, ForgeButton, ForgeForm, ForgeInput, ForgeTextarea, StatusBadge } from "@forge/ui";
import { getNodeRunTone, isIdleStatus, StatusMascotMessage, MascotEmptyState } from "../shared/components/Feedback";
import {
  getRequirementStatusLabel,
  canPlanRequirementStatus,
  getRequirementClarificationPrompt
} from "../features/requirements/planning";
import { RequirementDetails } from "../features/requirements/RequirementDetails";
import { RequirementWorkspacePanel } from "../features/requirements/RequirementWorkspacePanel";
import { getRequirementUnfinishedTaskCount, groupTasksByRequirement } from "../features/tasks";
import type { Workbench } from "./useWorkbench";
import { requirementControls } from "./requirementControls";

function SaveTemplate({ requirement, workbench }: { requirement: Requirement; workbench: Workbench }) {
  const { t } = workbench.navigation;
  const copy = t.workbench;
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const project = workbench.projects.selectedProject;
  const [shared, setShared] = useState(!project?.workspacePath);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [saved, setSaved] = useState(false);
  const snapshot = workbench.templates.snapshots.find(file => file.id === requirement.workflowFileId);
  const formId = `save-template-${requirement.id}`;
  const stepPreview = snapshot
    ? parseWorkflowDefinition(snapshot.definition)?.nodes.map(node => node.id).join(" → ")
    : "";
  if (saved) return <span role="status">{copy.saved}</span>;
  return <>
    <ForgeButton type="button" onClick={() => { setShared(!project?.workspacePath); setOpen(true); }}>{copy.saveAs}</ForgeButton>
    {open && <ForgeDialog open size="md" title={copy.saveAs} description={copy.templateHint} closeLabel={copy.close} onClose={() => { if (!busy) setOpen(false); }}
      footer={<>
        <ForgeButton disabled={busy} onClick={() => setOpen(false)} type="button">{t.taskViews.cancel}</ForgeButton>
        <ForgeButton type="submit" form={formId} variant="ember" disabled={busy || !name.trim()}>{copy.save}</ForgeButton>
      </>}>
      <ForgeForm id={formId} className="forge-dialog-form" onSubmit={async event => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        try {
          const file = await saveRequirementTemplate(requirement.id, {
            workflowFileId: requirement.workflowFileId, name, shared
          });
          workbench.templates.setWorkflowFiles(files => [...files.filter(item => item.id !== file.id), file]);
          setSaved(true);
        } catch (error) {
          setMessage(String(error));
        } finally { setBusy(false); }
      }}>
        {stepPreview ? (
          <div className="forge-form-summary-strip">
            <span>{t.templatePage.builderNodesTitle}</span>
            <strong>{stepPreview}</strong>
          </div>
        ) : null}
        <div className="forge-form-primary">
          <label className="forge-form-primary-field">
            {t.hero.nameLabel}
            <ForgeInput autoFocus required maxLength={100} value={name} onChange={e => setName(e.target.value)} />
          </label>
        </div>
        <WorkflowScope t={t} project={project} shared={shared} onChange={setShared} />
        {message && <p className="form-error" role="alert">{message}</p>}
      </ForgeForm>
    </ForgeDialog>}
  </>;
}

export function RequirementsPage({ workbench }: { workbench: Workbench }) {
  const {
    navigation: { locale, t, setActiveWorkbenchAction },
    projects: { projects, selectedProject },
    planning: {
      editedRequirementTitles, setEditedRequirementTitles, editedRequirementBodies,
      setEditedRequirementBodies, editingRequirementId, setEditingRequirementId, requirementStatus,
      autoLoopBusyRequirementIds, projectRequirements, decompositionResultByRequirementId,
      setRequirementAcceptanceDialogRequirementId, setRequirements
    },
    requirementActions: {
      handleStartRequirementAutoLoop, handleStopRequirementAutoLoop, openDecompositionDialog,
      openClarificationDialog, handleGenerateTasksFromDecompositionResult, handleUpdateRequirement
    },
    board: { projectTasks, setFocusedRequirementId, setWorkflowView },
    sync: { handleNavigatePage }
  } = workbench;
  const { renderRequirementActions, renderDecompositionResultEditor } = requirementControls(workbench);
  const tasksByRequirement = groupTasksByRequirement(projectTasks);
  const newestFirst = [...projectRequirements].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const snapshots = new Map(workbench.templates.snapshots.map(file => [file.id, file]));
  const hasProjects = projects.length > 0;
  const editableRequirementList =
    projectRequirements.length === 0 ? (
      <MascotEmptyState
        body={selectedProject ? t.workspace.allRequirementsBody : t.workspace.noProjectForRequirementsBody}
        title={
          selectedProject
            ? t.workspace.noRequirements
            : hasProjects
              ? t.workspace.selectProjectForRequirementsTitle
              : t.workspace.noProjectsForRequirementsTitle
        }
        variant={selectedProject ? "idea" : "guide"}
      />
    ) : (
      <div className="requirements-management-list">
        {newestFirst.map((requirement) => {
          const isEditingRequirement = editingRequirementId === requirement.id;
          const linkedTasks = tasksByRequirement.get(requirement.id) ?? [];
          const snapshot = snapshots.get(requirement.workflowFileId ?? "");
          const loopActive = (requirement.workflowMode || requirement.autoLoop) &&
            (requirement.loopStatus === "running" || requirement.loopStatus === "waiting_human");
          const canStart = !loopActive && canPlanRequirementStatus(requirement.status) && !linkedTasks.length;
          const canViewDecompositionProgress =
            !requirement.workflowMode && requirement.status === "decomposing" && linkedTasks.length === 0;
          const decompositionResult = decompositionResultByRequirementId.get(
            requirement.id
          );
          const clarificationPrompt =
            getRequirementClarificationPrompt(requirement);
          const hasWork = requirement.status !== "completed" && linkedTasks.length > 0;
          const readyForAcceptance = hasWork && !getRequirementUnfinishedTaskCount(linkedTasks);
          const statusBadge = (
            <StatusBadge tone={readyForAcceptance ? "warning" : getNodeRunTone(requirement.status)}>
              {readyForAcceptance ? t.workspace.pendingRequirementAcceptance : getRequirementStatusLabel(t, requirement.status)}
            </StatusBadge>
          );
          const canGenerateTasks =
            requirement.status === "ready_to_generate_tasks" &&
            decompositionResult !== undefined &&
            linkedTasks.length === 0;

          return (
            <article className="requirement-management-row" key={requirement.id}>
              {isEditingRequirement ? (
                <ForgeForm
                  className="requirement-rename-form"
                  onSubmit={(event) =>
                    handleUpdateRequirement(event, requirement.id)
                  }
                >
                  <label>
                    {t.workspace.requirementNameLabel}
                    <ForgeInput
                      aria-label={`${t.workspace.renameRequirement} ${requirement.title}`}
                      minLength={1}
                      onChange={(event) =>
                        setEditedRequirementTitles((currentTitles) => ({
                          ...currentTitles,
                          [requirement.id]: event.target.value
                        }))
                      }
                      required
                      value={
                        editedRequirementTitles[requirement.id] ??
                        requirement.title
                      }
                    />
                  </label>
                  <label>
                    {t.workspace.requirementBodyLabel}
                    <ForgeTextarea
                      aria-label={`${t.workspace.requirementBodyLabel} ${requirement.title}`}
                      minLength={1}
                      onChange={(event) =>
                        setEditedRequirementBodies((currentBodies) => ({
                          ...currentBodies,
                          [requirement.id]: event.target.value
                        }))
                      }
                      required
                      rows={5}
                      value={
                        editedRequirementBodies[requirement.id] ??
                        requirement.body
                      }
                    />
                  </label>
                  <div className="requirement-row-meta">
                    {statusBadge}
                    <span>{requirement.errorMessage ?? requirement.body}</span>
                  </div>
                  <p className="form-helper">{t.workspace.requirementRenameHelp}</p>
                  <p className="form-helper">{t.workspace.requirementBodyHelp}</p>
                  <RequirementDetails
                    t={t}
                    projects={projects}
                    requirement={requirement}
                    linkedTasks={linkedTasks}
                    decompositionResult={decompositionResult}
                  />
                  <div className="requirement-row-actions">
                    {clarificationPrompt ? (
                      <ForgeButton
                        variant="secondary"
                        onClick={() => openClarificationDialog(requirement)}
                        type="button"
                      >
                        {t.workspace.answerClarification}
                      </ForgeButton>
                    ) : canStart ? (
                      <ForgeButton
                        variant={isEditingRequirement ? "secondary" : "ember"}
                        disabled={autoLoopBusyRequirementIds.has(requirement.id)}
                        onClick={() => openDecompositionDialog(requirement)}
                        type="button"
                      >
                        {t.workspace.startRequirement}
                      </ForgeButton>
                    ) : null}
                    {canViewDecompositionProgress ? (
                      <ForgeButton
                        variant="secondary"
                        onClick={() => openDecompositionDialog(requirement)}
                        type="button"
                      >
                        {t.workspace.continueDecomposition}
                      </ForgeButton>
                    ) : null}
                    {!canStart && requirement.status !== "completed" && (loopActive ||
                      (!readyForAcceptance && !clarificationPrompt && requirement.status !== "decomposing")) ? (
                      loopActive ? (
                        <ForgeButton
                          variant="secondary"
                          disabled={autoLoopBusyRequirementIds.has(requirement.id)}
                          onClick={() =>
                            void handleStopRequirementAutoLoop(requirement.id)
                          }
                          type="button"
                        >
                          {requirement.workflowMode ? t.workbench.pause : locale === "zh" ? "停止 Auto-Loop" : "Stop Auto-Loop"}
                        </ForgeButton>
                      ) : (
                        <ForgeButton variant="secondary"
                          disabled={autoLoopBusyRequirementIds.has(requirement.id)}
                          onClick={() =>
                            void handleStartRequirementAutoLoop(requirement.id)
                          }
                          type="button"
                        >
                          {requirement.workflowMode ? (canGenerateTasks ? t.workbench.confirmPlan : t.workbench.start) : t.workspace.startAutoLoop}
                        </ForgeButton>
                      )
                    ) : null}
                    {!requirement.workflowMode && canGenerateTasks ? (
                      <ForgeButton
                        variant="secondary"
                        disabled={autoLoopBusyRequirementIds.has(requirement.id)}
                        onClick={() =>
                          handleGenerateTasksFromDecompositionResult(
                            decompositionResult.id
                          )
                        }
                        type="button"
                      >
                        {t.workspace.generateTasks}
                      </ForgeButton>
                    ) : null}
                    <ForgeButton variant="ember" type="submit">{t.workspace.saveRequirement}</ForgeButton>
                    <ForgeButton
                      variant="secondary"
                      onClick={() => {
                        setEditedRequirementTitles((currentTitles) => ({
                          ...currentTitles,
                          [requirement.id]: requirement.title
                        }));
                        setEditedRequirementBodies((currentBodies) => ({
                          ...currentBodies,
                          [requirement.id]: requirement.body
                        }));
                        setEditingRequirementId("");
                      }}
                      type="button"
                    >
                      {t.workspace.cancelRequirementEdit}
                    </ForgeButton>
                    {renderRequirementActions(requirement, linkedTasks)}
                  </div>
                </ForgeForm>
              ) : (
                <>
                  <div className="requirement-heading">
                    <h3>{requirement.title}</h3>
                    {requirement.workflowMode && <p>{t.workbench[requirement.workflowMode]} {snapshot &&
                      parseWorkflowDefinition(snapshot.definition)?.nodes.map(node => node.id).join(" → ")}</p>}
                    {statusBadge}
                    {(requirement.errorMessage || requirement.body !== requirement.title) &&
                      <p>{requirement.errorMessage ?? requirement.body}</p>}
                  </div>
                  <RequirementDetails
                    t={t}
                    projects={projects}
                    requirement={requirement}
                    linkedTasks={linkedTasks}
                    decompositionResult={decompositionResult}
                  />
                  <RequirementWorkspacePanel
                    t={t}
                    requirement={requirement}
                    linkedTasks={linkedTasks}
                    onUpdated={(updated) =>
                      setRequirements((prev) =>
                        prev.map((item) => (item.id === updated.id ? updated : item))
                      )
                    }
                  />
                  {canGenerateTasks && decompositionResult
                    ? renderDecompositionResultEditor(decompositionResult)
                    : null}
                  <div className="requirement-row-actions">
                    {requirement.workflowMode === "dynamic" && requirement.status === "completed" &&
                      <SaveTemplate requirement={requirement} workbench={workbench} />}
                    {hasWork && !clarificationPrompt && (
                      <ForgeButton variant={readyForAcceptance ? "ember" : "secondary"} onClick={() => {
                        if (readyForAcceptance) {
                          setRequirementAcceptanceDialogRequirementId(requirement.id);
                        } else {
                          setFocusedRequirementId(requirement.id);
                          setWorkflowView("requirements");
                          handleNavigatePage("control-room");
                        }
                      }}>
                        {readyForAcceptance ? t.workspace.acceptRequirement : t.workspace.nextActionTrackTasks}
                      </ForgeButton>
                    )}
                    {clarificationPrompt ? (
                      <ForgeButton
                        variant="secondary"
                        aria-label={t.workspace.answerClarificationAriaLabel(
                          requirement.title
                        )}
                        onClick={() => openClarificationDialog(requirement)}
                        type="button"
                      >
                        {t.workspace.answerClarification}
                      </ForgeButton>
                    ) : canStart ? (
                      <ForgeButton
                        variant={isEditingRequirement ? "secondary" : "ember"}
                        disabled={autoLoopBusyRequirementIds.has(requirement.id)}
                        onClick={() => openDecompositionDialog(requirement)}
                        type="button"
                      >
                        {t.workspace.startRequirement}
                      </ForgeButton>
                    ) : null}
                    {canViewDecompositionProgress ? (
                      <ForgeButton
                        variant="secondary"
                        onClick={() => openDecompositionDialog(requirement)}
                        type="button"
                      >
                        {t.workspace.continueDecomposition}
                      </ForgeButton>
                    ) : null}
                    {!canStart && requirement.status !== "completed" && (loopActive ||
                      (!readyForAcceptance && !clarificationPrompt && requirement.status !== "decomposing")) ? (
                      loopActive ? (
                        <ForgeButton
                          variant="secondary"
                          disabled={autoLoopBusyRequirementIds.has(requirement.id)}
                          onClick={() =>
                            void handleStopRequirementAutoLoop(requirement.id)
                          }
                          type="button"
                        >
                          {requirement.workflowMode ? t.workbench.pause : locale === "zh" ? "停止 Auto-Loop" : "Stop Auto-Loop"}
                        </ForgeButton>
                      ) : (
                        <ForgeButton variant="secondary"
                          disabled={autoLoopBusyRequirementIds.has(requirement.id)}
                          onClick={() =>
                            void handleStartRequirementAutoLoop(requirement.id)
                          }
                          type="button"
                        >
                          {requirement.workflowMode ? (canGenerateTasks ? t.workbench.confirmPlan : t.workbench.start) : t.workspace.startAutoLoop}
                        </ForgeButton>
                      )
                    ) : null}
                    {!requirement.workflowMode && canGenerateTasks ? (
                      <ForgeButton
                        variant="secondary"
                        disabled={autoLoopBusyRequirementIds.has(requirement.id)}
                        onClick={() =>
                          handleGenerateTasksFromDecompositionResult(
                            decompositionResult.id
                          )
                        }
                        type="button"
                      >
                        {t.workspace.generateTasks}
                      </ForgeButton>
                    ) : null}
                    <ForgeButton
                      variant="secondary"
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
                    </ForgeButton>
                    {renderRequirementActions(requirement, linkedTasks)}
                  </div>
                </>
              )}
            </article>
          );
        })}
      </div>
    );
  return (
    <section
      className="requirements-page"
      aria-labelledby="requirements-page-heading"
    >
      <div className="template-page-heading-row">
        <div className="section-heading">
          <h2 id="requirements-page-heading">
            {t.workspace.allRequirementsHeading}
          </h2>
          {projectRequirements.length > 0 && <p>{t.workspace.allRequirementsBody}</p>}
        </div>
        <ForgeButton
          variant="ember"
          onClick={() =>
            setActiveWorkbenchAction(
              selectedProject ? "requirement" : hasProjects ? "projects" : "project"
            )
          }
        >
          {selectedProject
            ? t.workbench.newRequirement
            : hasProjects
              ? t.workbench.manageAllProjects
              : t.workbench.newProject}
        </ForgeButton>
      </div>
      {!isIdleStatus(requirementStatus) ? (
        <StatusMascotMessage
          className="live-note"
          status={requirementStatus}
          t={t}
        />
      ) : null}
      {editableRequirementList}
    </section>
  );
}
