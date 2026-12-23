import { ForgeButton, ForgeForm, ForgeInput, ForgeTextarea, StatusBadge } from "@forge/ui";
import { getNodeRunTone, isIdleStatus, StatusMascotMessage, MascotEmptyState } from "../shared/components/Feedback";
import {
  getRequirementStatusLabel,
  canPlanRequirementStatus,
  getRequirementClarificationPrompt
} from "../features/requirements/planning";
import { RequirementDetails } from "../features/requirements/RequirementDetails";
import { getRequirementUnfinishedTaskCount } from "../features/tasks";
import type { Workbench } from "./useWorkbench";
import { requirementControls } from "./requirementControls";

export function RequirementsPage({ workbench }: { workbench: Workbench }) {
  const {
    navigation: { locale, t, setActiveWorkbenchAction },
    projects: { projects },
    planning: {
      editedRequirementTitles, setEditedRequirementTitles, editedRequirementBodies,
      setEditedRequirementBodies, editingRequirementId, setEditingRequirementId, requirementStatus,
      autoLoopBusyRequirementIds, projectRequirements, decompositionResultByRequirementId,
      setRequirementAcceptanceDialogRequirementId
    },
    requirementActions: {
      handleStartRequirementAutoLoop, handleStopRequirementAutoLoop, openDecompositionDialog,
      openClarificationDialog, handleGenerateTasksFromDecompositionResult, handleUpdateRequirement
    },
    board: { projectTasks, setFocusedRequirementId, setWorkflowView },
    sync: { handleNavigatePage }
  } = workbench;
  const { renderRequirementActions, renderDecompositionResultEditor } = requirementControls(workbench);
  const editableRequirementList =
    projectRequirements.length === 0 ? (
      <MascotEmptyState
        body={t.workspace.allRequirementsBody}
        title={t.workspace.noRequirements}
        variant="guide"
      />
    ) : (
      <div className="requirements-management-list">
        {projectRequirements.map((requirement) => {
          const isEditingRequirement = editingRequirementId === requirement.id;
          const linkedTasks = projectTasks.filter(
            (task) => task.requirementId === requirement.id
          );
          const canPlanRequirement =
            canPlanRequirementStatus(requirement.status) &&
            linkedTasks.length === 0;
          const canViewDecompositionProgress =
            requirement.status === "decomposing" && linkedTasks.length === 0;
          const decompositionResult = decompositionResultByRequirementId.get(
            requirement.id
          );
          const clarificationPrompt =
            getRequirementClarificationPrompt(requirement);
          const hasWork = requirement.status !== "completed" && linkedTasks.length > 0;
          const readyForAcceptance = hasWork && !getRequirementUnfinishedTaskCount(linkedTasks);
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
                    <StatusBadge tone={getNodeRunTone(requirement.status)}>
                      {getRequirementStatusLabel(t, requirement.status)}
                    </StatusBadge>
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
                    ) : canPlanRequirement ? (
                      <ForgeButton
                        variant="secondary"
                        onClick={() => openDecompositionDialog(requirement)}
                        type="button"
                      >
                        {t.workspace.planRequirement}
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
                    {requirement.status !== "completed" ? (
                      requirement.autoLoop &&
                      (requirement.loopStatus === "running" ||
                        requirement.loopStatus === "waiting_human") ? (
                        <ForgeButton
                          variant="secondary"
                          disabled={autoLoopBusyRequirementIds.has(requirement.id)}
                          onClick={() =>
                            void handleStopRequirementAutoLoop(requirement.id)
                          }
                          type="button"
                        >
                          {locale === "zh" ? "停止 Auto-Loop" : "Stop Auto-Loop"}
                        </ForgeButton>
                      ) : (
                        <ForgeButton variant="ghost"
                          disabled={autoLoopBusyRequirementIds.has(requirement.id)}
                          onClick={() =>
                            void handleStartRequirementAutoLoop(requirement.id)
                          }
                          type="button"
                        >
                          {locale === "zh"
                            ? "启动全自动 Loop"
                            : "Start Auto-Loop"}
                        </ForgeButton>
                      )
                    ) : null}
                    {canGenerateTasks ? (
                      <ForgeButton
                        variant="secondary"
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
                    <StatusBadge tone={getNodeRunTone(requirement.status)}>
                      {getRequirementStatusLabel(t, requirement.status)}
                    </StatusBadge>
                    <p>{requirement.errorMessage ?? requirement.body}</p>
                  </div>
                  <RequirementDetails
                    t={t}
                    projects={projects}
                    requirement={requirement}
                    linkedTasks={linkedTasks}
                    decompositionResult={decompositionResult}
                  />
                  {canGenerateTasks && decompositionResult
                    ? renderDecompositionResultEditor(decompositionResult)
                    : null}
                  <div className="requirement-row-actions">
                    {hasWork && !clarificationPrompt && (
                      <ForgeButton size="sm" onClick={() => {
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
                    ) : canPlanRequirement ? (
                      <ForgeButton
                        variant="secondary"
                        onClick={() => openDecompositionDialog(requirement)}
                        type="button"
                      >
                        {t.workspace.planRequirement}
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
                    {requirement.status !== "completed" ? (
                      requirement.autoLoop &&
                      (requirement.loopStatus === "running" ||
                        requirement.loopStatus === "waiting_human") ? (
                        <ForgeButton
                          variant="secondary"
                          disabled={autoLoopBusyRequirementIds.has(requirement.id)}
                          onClick={() =>
                            void handleStopRequirementAutoLoop(requirement.id)
                          }
                          type="button"
                        >
                          {locale === "zh" ? "停止 Auto-Loop" : "Stop Auto-Loop"}
                        </ForgeButton>
                      ) : (
                        <ForgeButton variant="ghost"
                          disabled={autoLoopBusyRequirementIds.has(requirement.id)}
                          onClick={() =>
                            void handleStartRequirementAutoLoop(requirement.id)
                          }
                          type="button"
                        >
                          {locale === "zh"
                            ? "启动全自动 Loop"
                            : "Start Auto-Loop"}
                        </ForgeButton>
                      )
                    ) : null}
                    {canGenerateTasks ? (
                      <ForgeButton
                        variant="secondary"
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
                      variant="ghost"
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
        <ForgeButton variant="ember" onClick={() => setActiveWorkbenchAction(projects.length ? "requirement" : "project")}>
          {projects.length ? t.workbench.newRequirement : t.workbench.newProject}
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
