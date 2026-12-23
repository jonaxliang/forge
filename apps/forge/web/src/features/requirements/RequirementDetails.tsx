import type { Project, Task, Requirement, DecompositionResult } from "@forge/sdk";
import { ForgeDetails, ForgeSummary } from "@forge/ui";
import type { getMessages } from "../../i18n";
import { formatManagementTimestamp } from "../../shared/time";
import { getRequirementUnfinishedTaskCount } from "../tasks";
import { getRequirementClarificationPrompt } from "./planning";

export function getRequirementNextActionLabel(
  t: ReturnType<typeof getMessages>,
  requirement: Requirement,
  linkedTasks: Task[],
  decompositionResult?: DecompositionResult
) {
  if (requirement.status === "completed") {
    return t.workspace.nextActionDone;
  }
  if (getRequirementClarificationPrompt(requirement)) {
    return t.workspace.nextActionAnswerClarification;
  }
  if (requirement.status === "decomposition_failed") {
    return t.workspace.nextActionResolveError;
  }
  if (requirement.status === "decomposing") {
    return t.workspace.nextActionDecomposing;
  }
  if (
    requirement.status === "ready_to_generate_tasks" &&
    decompositionResult &&
    linkedTasks.length === 0
  ) {
    return requirement.workflowMode ? t.workbench.confirmPlan : t.workspace.nextActionGenerateTasks;
  }
  if (
    linkedTasks.length > 0 &&
    getRequirementUnfinishedTaskCount(linkedTasks) === 0
  ) {
    return t.workspace.acceptRequirement;
  }
  if (linkedTasks.length > 0 || requirement.status === "tasks_generated") {
    return t.workspace.nextActionTrackTasks;
  }

  return t.workspace.startRequirement;
}

export function RequirementDetails({
  t, projects, requirement, linkedTasks, decompositionResult
}: {
  t: ReturnType<typeof getMessages>;
  projects: Project[];
  requirement: Requirement;
  linkedTasks: Task[];
  decompositionResult?: DecompositionResult;
}) {
  function getRequirementProjectName(requirement: Requirement) {
    return (
      projects.find((project) => project.id === requirement.projectId)?.name ??
      t.workspace.unknownProject
    );
  }

  return (
    <div className="requirement-management-details">
      <dl className="requirement-management-metrics">
        {decompositionResult && <div>
          <dt>{t.workspace.decompositionItemsLabel}</dt>
          <dd>{t.workspace.itemsCount(decompositionResult.items.length)}</dd>
        </div>}
        {linkedTasks.length > 0 && <div>
          <dt>{t.workspace.linkedTasksLabel}</dt>
          <dd>{t.workspace.tasksCount(linkedTasks.length)}</dd>
        </div>}
      </dl>
      <ForgeDetails>
        <ForgeSummary>{t.workspace.requirementDetailsLabel}</ForgeSummary>
        <dl className="requirement-management-summary">
          <div>
            <dt>{t.workspace.nextActionLabel}</dt>
            <dd>{getRequirementNextActionLabel(t, requirement, linkedTasks, decompositionResult)}</dd>
          </div>
          <div>
            <dt>{t.workspace.requirementProjectLabel}</dt>
            <dd>{getRequirementProjectName(requirement)}</dd>
          </div>
          <div>
            <dt>{t.workspace.requirementCreatedLabel}</dt>
            <dd>{formatManagementTimestamp(requirement.createdAt)}</dd>
          </div>
          <div>
            <dt>{t.workspace.requirementUpdatedLabel}</dt>
            <dd>{formatManagementTimestamp(requirement.updatedAt)}</dd>
          </div>
        </dl>
      </ForgeDetails>
    </div>
  );
}
