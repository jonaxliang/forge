import { useEffect, useState, type FormEvent } from "react";
import { updateProject, type Project, type ProjectGitStatus } from "@forge/sdk";
import { ForgeButton } from "@forge/ui";
import { WorkspaceIcon } from "../../shared/components/WorkspaceIcon";
import { userError } from "../../shared/user-error";
import { WorkspaceDirectoryPicker } from "../workspace";
import type { TaskNotice } from "./TaskComposer";

type TaskWorkspaceBarProps = {
  locale: "zh" | "en";
  project: Project;
  gitStatus: ProjectGitStatus | null;
  isEditingWorkspacePath: boolean;
  setIsEditingWorkspacePath: (open: boolean) => void;
  isGitPanelOpen: boolean;
  setIsGitPanelOpen: (open: boolean) => void;
  refreshGitStatus: (projectId: string) => void;
  onProjectUpdated?: (project: Project) => void;
  setNotice: (notice: TaskNotice) => void;
};

export function TaskWorkspaceBar({
  locale, project, gitStatus, isEditingWorkspacePath, setIsEditingWorkspacePath,
  isGitPanelOpen, setIsGitPanelOpen, refreshGitStatus, onProjectUpdated, setNotice
}: TaskWorkspaceBarProps) {
  const isZh = locale === "zh";
  const [workspacePathDraft, setWorkspacePathDraft] = useState(
    project.workspacePath ?? ""
  );
  const [isSavingWorkspacePath, setIsSavingWorkspacePath] = useState(false);

  useEffect(() => {
    setWorkspacePathDraft(project.workspacePath ?? "");
    setIsEditingWorkspacePath(false);
  }, [project.id, project.workspacePath]);

  async function saveWorkspacePathValue(nextPath: string | null) {
    if (isSavingWorkspacePath) {
      return;
    }
    setIsSavingWorkspacePath(true);
    setNotice(null);
    try {
      const updated = await updateProject(project.id, {
        workspacePath: nextPath
      });
      onProjectUpdated?.(updated);
      setWorkspacePathDraft(updated.workspacePath ?? "");
      setIsEditingWorkspacePath(false);
      refreshGitStatus(updated.id);
    } catch (error) {
      setNotice({
        tone: "danger",
        text:
          userError(error, locale, isZh ? "更新工作目录失败" : "Failed to update workspace directory")
      });
    } finally {
      setIsSavingWorkspacePath(false);
    }
  }

  async function handleSaveWorkspacePath(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await saveWorkspacePathValue(workspacePathDraft.trim() || null);
  }

  return (
    <div className="codex-workspace-bar" data-testid="task-workspace-bar">
      {isEditingWorkspacePath ? (
        <div className="codex-workspace-editor-stack">
          <form
            className="codex-workspace-edit-form"
            onSubmit={(event) => void handleSaveWorkspacePath(event)}
          >
            <input
              aria-label={isZh ? "项目本地工作目录" : "Project workspace directory"}
              autoFocus
              className="codex-workspace-input"
              onChange={(event) => setWorkspacePathDraft(event.target.value)}
              placeholder={isZh ? "/Users/you/path/to/repo" : "/path/to/your/repo"}
              type="text"
              value={workspacePathDraft}
            />
            <button disabled={isSavingWorkspacePath} type="submit">
              {isSavingWorkspacePath
                ? isZh
                  ? "保存中…"
                  : "Saving…"
                : isZh
                  ? "保存"
                  : "Save"}
            </button>
            <button
              className="button-secondary"
              disabled={isSavingWorkspacePath}
              onClick={() => {
                setWorkspacePathDraft(project.workspacePath ?? "");
                setIsEditingWorkspacePath(false);
              }}
              type="button"
            >
              {isZh ? "取消" : "Cancel"}
            </button>
          </form>
          <WorkspaceDirectoryPicker
            locale={locale}
            onNavigate={(nextPath) => setWorkspacePathDraft(nextPath)}
            onSelect={(pickedPath) => {
              setWorkspacePathDraft(pickedPath);
              void saveWorkspacePathValue(pickedPath);
            }}
            value={workspacePathDraft}
          />
        </div>
      ) : (
        <>
          <div className="codex-workspace-bar-left">
            <button
              className={`codex-workspace-path-btn${
                project.workspacePath ? "" : " is-unset"
              }`}
              data-testid="workspace-path-trigger"
              onClick={() => setIsEditingWorkspacePath(true)}
              title={
                project.workspacePath
                  ? `${project.workspacePath} — ${isZh ? "点击修改目录" : "Click to edit directory"}`
                  : isZh
                    ? "点击设置本地代码仓库目录"
                    : "Click to set local repository directory"
              }
              type="button"
            >
              <WorkspaceIcon name="folder" />
              <span className="codex-workspace-path-text">
                {project.workspacePath ||
                  (isZh ? "选择工作目录" : "Choose workspace")}
              </span>
            </button>
            {gitStatus?.isGitRepo && gitStatus.branch ? (
              <button
                className="git-branch-pill is-interactive"
                data-testid="workspace-git-branch"
                onClick={() => {
                  setIsGitPanelOpen(true);
                  refreshGitStatus(project.id);
                }}
                title={
                  gitStatus.headSha
                    ? `HEAD ${gitStatus.headSha} — ${isZh ? "点击打开分支与变更管理" : "Open branch & changes"}`
                    : undefined
                }
                type="button"
              >
                {gitStatus.branch}
              </button>
            ) : null}
          </div>

          <div className="codex-workspace-bar-right">
            <ForgeButton
              active={isGitPanelOpen}
              aria-pressed={isGitPanelOpen}
              className="git-changes-toggle-btn"
              data-testid="git-changes-toggle"
              onClick={() => {
                const next = !isGitPanelOpen;
                setIsGitPanelOpen(next);
                if (next) {
                  refreshGitStatus(project.id);
                }
              }}
              size="sm"
              variant="secondary"
            >
              <span>{isZh ? "变更" : "Changes"}</span>
              {gitStatus?.isGitRepo ? (
                gitStatus.changedFiles.length > 0 ? (
                  <>
                    <span className="git-changes-count-badge">
                      {gitStatus.changedFiles.length}
                    </span>
                    <span className="git-stat-totals">
                      <span className="git-add">+{gitStatus.totalAdditions}</span>
                      <span className="git-del">-{gitStatus.totalDeletions}</span>
                    </span>
                  </>
                ) : (
                  <span className="git-clean-tag">
                    {isZh ? "干净" : "Clean"}
                  </span>
                )
              ) : null}
            </ForgeButton>
          </div>
        </>
      )}
    </div>
  );
}
