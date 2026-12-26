import { useState } from "react";
import {
  requirementWorkspaceAction,
  type Requirement,
  type RequirementWorkspaceResult,
  type Task
} from "@forge/sdk";
import { ForgeAlert, ForgeButton, ForgeDialog, StatusBadge } from "@forge/ui";
import type { getMessages } from "../../i18n";
import { userError } from "../../shared/user-error";
import {
  getMergeButtonLabel,
  MergeProgressBanner,
  type MergeProgressState
} from "../../shared/components/MergeProgressBanner";
import { renderColorizedDiff } from "../workspace";

type RequirementWorkspacePanelProps = {
  t: ReturnType<typeof getMessages>;
  requirement: Requirement;
  linkedTasks: Task[];
  onUpdated: (requirement: Requirement) => void;
};

export function RequirementWorkspacePanel({
  t,
  requirement,
  linkedTasks,
  onUpdated
}: RequirementWorkspacePanelProps) {
  const [busy, setBusy] = useState(false);
  const [mergeProgress, setMergeProgress] = useState<MergeProgressState | null>(null);
  const [patch, setPatch] = useState<RequirementWorkspaceResult | null>(null);
  const [dialogMode, setDialogMode] = useState<"diff" | "discard" | null>(null);
  const [notice, setNotice] = useState<{ tone: "info" | "success" | "danger"; text: string } | null>(null);

  const ws = requirement.workspace;
  if (!requirement.isolated && !ws) {
    return null;
  }

  const isZh = t.locale === "zh";
  const zh = (cn: string, en: string) => (isZh ? cn : en);
  const running =
    requirement.status === "decomposing" ||
    linkedTasks.some((task) => task.status === "running");
  const allTasksFinished =
    linkedTasks.length > 0 &&
    linkedTasks.every((task) => task.status === "pending_acceptance" || task.status === "completed");

  async function runAction(action: "diff" | "apply" | "discard" | "verify" | "rebase", nextDialog?: "diff" | "discard") {
    const startedAt = Date.now();
    setBusy(true);
    if (action === "apply") {
      setMergeProgress({ phase: "applying", startedAt, completeAfter: false });
    } else if (action === "rebase") {
      setMergeProgress({ phase: "rebasing", startedAt, completeAfter: false });
    }
    setNotice(null);
    try {
      const result = await requirementWorkspaceAction(
        requirement.id,
        action,
        action === "discard" ? patch?.revision : undefined
      );
      onUpdated(result.requirement);
      if (action === "diff") {
        setPatch(result);
        setDialogMode(nextDialog ?? "diff");
        return;
      }
      if (action === "rebase") {
        setPatch(result.diff !== undefined ? result : null);
        if (result.conflicts?.length) {
          setNotice({
            tone: "danger",
            text: t.taskViews.rebaseConflicts(result.conflicts.join(", "))
          });
        } else if (result.results?.some((item) => !item.passed)) {
          setNotice({ tone: "danger", text: t.taskViews.failedChecks });
        } else {
          setNotice({ tone: "success", text: t.taskViews.rebasedClean });
        }
        return;
      }
      if (action === "apply") {
        setDialogMode(null);
        setPatch(null);
        setNotice({ tone: "success", text: t.taskViews.applied });
        return;
      }
      if (action === "discard") {
        setDialogMode(null);
        setPatch(null);
      }
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : typeof error === "string" ? error : "";
      const text = userError(error, t.locale);
      if (action === "apply" && (/冲突|conflict/i.test(rawMessage) || /冲突|conflict/i.test(text))) {
        try {
          setMergeProgress({ phase: "rebasing", startedAt, completeAfter: false });
          const rebased = await requirementWorkspaceAction(requirement.id, "rebase");
          onUpdated(rebased.requirement);
          setPatch(rebased.diff !== undefined ? rebased : null);
          if (rebased.conflicts?.length) {
            setNotice({
              tone: "danger",
              text: t.taskViews.rebaseConflicts(rebased.conflicts.join(", "))
            });
            return;
          }
          if (rebased.results?.some((item) => !item.passed)) {
            setNotice({ tone: "danger", text: t.taskViews.failedChecks });
            return;
          }
          setMergeProgress({ phase: "reapplying", startedAt, completeAfter: false });
          const applied = await requirementWorkspaceAction(requirement.id, "apply", rebased.revision);
          onUpdated(applied.requirement);
          setDialogMode(null);
          setPatch(null);
          setNotice({ tone: "success", text: t.taskViews.applied });
        } catch (rebaseError) {
          setNotice({ tone: "danger", text: userError(rebaseError, t.locale) });
        }
        return;
      }
      setNotice({ tone: "danger", text });
    } finally {
      setMergeProgress(null);
      setBusy(false);
    }
  }

  return (
    <div className="requirement-workspace-panel" data-testid="requirement-workspace-panel">
      <div className="forge-receipt__worktree">
        <span className="forge-receipt__worktree-label">
          {zh("需求独立工作树", "Requirement worktree")}
        </span>
        {ws ? (
          <>
            <code>{ws.base.slice(0, 8)}</code>
            <span className="forge-receipt__worktree-path">{ws.path}</span>
            <StatusBadge tone={ws.applied ? "success" : "warning"}>
              {ws.applied ? t.taskViews.applied : t.taskViews.unapplied}
            </StatusBadge>
          </>
        ) : (
          <StatusBadge tone="info">
            {zh("启动后自动创建独立目录", "Created automatically when execution starts")}
          </StatusBadge>
        )}
      </div>

      {ws && !running ? (
        <div className="requirement-row-actions">
          <ForgeButton
            disabled={busy}
            onClick={() => void runAction("diff", "diff")}
            size="sm"
            type="button"
            variant="secondary"
          >
            {zh("查看文件改动", "View file changes")}
          </ForgeButton>
          {!ws.applied ? (
            <ForgeButton
              data-forge-hint={t.taskHints.rebase}
              disabled={busy}
              onClick={() => void runAction("rebase")}
              size="sm"
              type="button"
              variant="secondary"
            >
              {t.taskViews.rebase}
            </ForgeButton>
          ) : null}
          {!ws.applied && allTasksFinished && ws.verifiedTree ? (
            <ForgeButton
              className={mergeProgress ? "forge-merge-btn is-merging" : undefined}
              disabled={busy}
              aria-busy={Boolean(mergeProgress) || undefined}
              leadingIcon={mergeProgress ? <span className="forge-merge-btn-spinner" aria-hidden="true" /> : undefined}
              onClick={() => void runAction("apply")}
              size="sm"
              type="button"
              variant="ember"
            >
              {mergeProgress ? getMergeButtonLabel(mergeProgress.phase, isZh) : t.taskViews.applyToProject}
            </ForgeButton>
          ) : null}
          <ForgeButton
            disabled={busy}
            onClick={() => void runAction("diff", "discard")}
            size="sm"
            type="button"
            variant="danger"
          >
            {zh("删除独立目录", "Delete isolated directory")}
          </ForgeButton>
        </div>
      ) : null}

      {mergeProgress ? (
        <MergeProgressBanner isZh={isZh} state={mergeProgress} />
      ) : null}

      {notice ? (
        <ForgeAlert
          dismissLabel={t.workbench.close}
          onDismiss={() => setNotice(null)}
          tone={notice.tone}
        >
          {notice.text}
        </ForgeAlert>
      ) : null}

      {dialogMode && patch ? (
        <ForgeDialog
          closeLabel={t.workbench.close}
          eyebrow={requirement.title}
          footer={
            <>
              <ForgeButton onClick={() => setDialogMode(null)} type="button">
                {t.workbench.close}
              </ForgeButton>
              {dialogMode === "discard" ? (
                <ForgeButton
                  disabled={busy}
                  onClick={() => void runAction("discard")}
                  type="button"
                  variant="danger-confirm"
                >
                  {zh("删除独立目录", "Delete isolated directory")}
                </ForgeButton>
              ) : null}
            </>
          }
          onClose={() => setDialogMode(null)}
          open
          size="lg"
          title={
            dialogMode === "discard"
              ? zh("删除独立目录", "Delete isolated directory")
              : zh("需求文件改动", "Requirement file changes")
          }
        >
          <div className="acceptance-changes">
            {dialogMode === "discard" ? (
              <p>
                {zh(
                  "将删除此需求的独立工作树及其全部未应用修改，此操作不可撤销。",
                  "Remove this requirement's isolated worktree and any unapplied changes? This cannot be undone."
                )}
              </p>
            ) : null}
            <div>{patch.summary || t.taskViews.noChanges}</div>
            {patch.truncated ? <div>{t.taskViews.incompleteDiff}</div> : null}
            {patch.diff ? renderColorizedDiff(patch.diff) : null}
          </div>
        </ForgeDialog>
      ) : null}
    </div>
  );
}
