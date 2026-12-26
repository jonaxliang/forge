import type { ReactNode } from "react";
import type { getMessages } from "../../i18n";
import { userError } from "../user-error";

type Messages = ReturnType<typeof getMessages>;

export type StatusTone = "neutral" | "success" | "info" | "warning" | "danger";

export function getNodeRunTone(status: string): StatusTone {
  if (["succeeded", "done"].includes(status)) {
    return "success";
  }
  if (["running", "queued"].includes(status)) {
    return "info";
  }
  if (["waiting", "reviewing"].includes(status)) {
    return "warning";
  }
  if (["blocked", "failed"].includes(status)) {
    return "danger";
  }
  return "neutral";
}

export type CatSticker =
  | "ready" | "listen" | "idea" | "forging" | "review" | "celebrate"
  | "sleep" | "search" | "wink" | "purr" | "love";

type MascotVariant = CatSticker | "info" | "success" | "warning" | "blocked" | "thinking" | "guide";

export type StatusMessage =
  | { kind: "status"; key: keyof Messages["status"] }
  | { kind: "named"; key: keyof Messages["namedStatus"]; name: string }
  | { kind: "count"; key: keyof Messages["countStatus"]; count: number }
  | { kind: "error"; message: string; fallback?: keyof Messages["status"] };

const idleStatusKeys = new Set<keyof Messages["status"]>([
  "projectIdle",
  "workflowIdle",
  "requirementIdle",
  "settingsIdle",
  "taskBoardIdle"
]);

export function errorStatus(error: unknown, fallback: keyof Messages["status"]): StatusMessage {
  return {
    kind: "error",
    message: error instanceof Error ? error.message : typeof error === "string" ? error : "",
    fallback
  };
}

function getStatusMessage(t: Messages, status: StatusMessage) {
  if (status.kind === "named") {
    return t.namedStatus[status.key](status.name);
  }
  if (status.kind === "count") {
    return t.countStatus[status.key](status.count);
  }
  if (status.kind === "error") {
    return userError(status.message, t.locale, status.fallback && t.status[status.fallback]);
  }
  return t.status[status.key];
}

export function isIdleStatus(status: StatusMessage) {
  return status.kind === "status" && idleStatusKeys.has(status.key);
}

export const FORGE_BRAND_MARK_SRC = "/brand/forge.svg";

export function mascotSrc(variant: MascotVariant) {
  return `/brand/forge-${variant}.svg`;
}

export function MascotCue({
  className = "",
  variant
}: {
  className?: string;
  variant: MascotVariant;
}) {
  return (
    <img
      alt=""
      aria-hidden="true"
      className={`mascot-cue mascot-cue-${variant} ${className}`.trim()}
      height="96"
      src={mascotSrc(variant)}
      width="96"
    />
  );
}

function getMascotVariantForStatus(status: StatusMessage): MascotVariant {
  if (status.kind === "error" || status.kind === "count") {
    return status.kind === "error" ? "blocked" : "success";
  }

  if (status.kind === "named") {
    if (status.key === "workflowRunStatus") {
      switch (getNodeRunTone(status.name)) {
        case "danger": return "blocked";
        case "success": return "success";
        case "warning": return "review";
        case "info": return "forging";
        default: return "info";
      }
    }

    return "success";
  }

  switch (status.key) {
    case "runningRequirementWorkflow":
    case "generatingTasks":
    case "startingWorkflowRun":
    case "runningAllTaskWorkflows":
    case "retryingWorkflowNode":
      return "forging";
    case "decompositionReady":
    case "acceptingTask":
    case "acceptingRequirement":
      return "review";
    case "taskAccepted":
    case "requirementAccepted":
      return "celebrate";
    case "ready":
      return "ready";
    case "creatingProject":
    case "deletingRequirement":
    case "resettingRequirement":
    case "importingWorkflowFile":
    case "savingDecompositionResult":
    case "savingRequirement":
    case "savingWorkflow":
    case "savingModelSettings":
    case "savingSettings":
    case "savingAgentProxySettings":
    case "savingSkill":
    case "updatingSkill":
    case "deletingSkill":
    case "testingModelApi":
    case "savingExtension":
    case "deletingExtension":
      return "thinking";
    case "createdRequirement":
    case "resetRequirement":
    case "deletedRequirement":
    case "decompositionResultSaved":
    case "clarificationAnswerSaved":
    case "modelApiTestSucceeded":
    case "modelSettingsSaved":
    case "renamedRequirement":
    case "renamedWorkflow":
    case "ranAllTaskWorkflows":
    case "agentProxySettingsSaved":
    case "skillSaved":
    case "skillUpdated":
    case "skillDeleted":
    case "settingsSaved":
    case "extensionSaved":
    case "extensionDeleted":
      return "success";
    case "importTaskWorkflowFirst":
    case "modelNotConfigured":
      return "warning";
    case "projectCreationFailed":
    case "projectListUnavailable":
    case "autoLoopStartFailed":
    case "autoLoopStopFailed":
    case "decompositionFailed":
    case "taskGenerationFailed":
    case "nodeReviewFailed":
    case "cancelRunFailed":
    case "runAllTaskWorkflowsFailed":
    case "taskAcceptanceFailed":
    case "requirementAcceptanceFailed":
    case "requirementResetFailed":
    case "skillListUnavailable":
    case "skillUpdateFailed":
    case "skillDeletionFailed":
    case "requirementCreationFailed":
    case "requirementDeletionFailed":
    case "requirementUpdateFailed":
    case "requirementResourcesUnavailable":
    case "resourcesUnavailable":
    case "modelApiTestFailed":
    case "settingsSaveFailed":
    case "workflowImportFailed":
    case "workflowUpdateFailed":
    case "workflowRunFailed":
    case "extensionUpdateFailed":
    case "extensionListUnavailable":
      return "blocked";
    default:
      return "info";
  }
}

export function StatusMascotMessage({
  className = "",
  status,
  t
}: {
  className?: string;
  status: StatusMessage;
  t: Messages;
}) {
  return (
    <p className={`mascot-status-message ${className}`.trim()} aria-live="polite">
      <MascotCue
        className="mascot-cue-status"
        variant={getMascotVariantForStatus(status)}
      />
      <span>{getStatusMessage(t, status)}</span>
    </p>
  );
}

export function MascotEmptyState({
  body,
  children,
  title,
  variant
}: {
  body: string;
  children?: ReactNode;
  title: string;
  variant: MascotVariant;
}) {
  return (
    <div className="empty-state empty-state-with-mascot">
      <MascotCue className="mascot-cue-empty" variant={variant} />
      <div className="empty-state-copy">
        <h3>{title}</h3>
        <p>{body}</p>
      </div>
      {children}
    </div>
  );
}

export function MascotLaneEmpty({
  children,
  quiet = false,
  variant = "guide"
}: {
  children: ReactNode;
  quiet?: boolean;
  variant?: MascotVariant;
}) {
  return (
    <div
      className={`lane-empty ${
        quiet ? "lane-empty-quiet" : "lane-empty-with-mascot"
      }`}
    >
      {quiet ? null : <MascotCue className="mascot-cue-lane" variant={variant} />}
      <span>{children}</span>
    </div>
  );
}
