import { useEffect } from "react";
import { updateProject, type Project, type ProjectGitStatus } from "@forge/sdk";
import { ForgeButton, IconButton } from "@forge/ui";
import { PathLabel } from "../../shared/components/PathLabel";
import { WorkspaceIcon } from "../../shared/components/WorkspaceIcon";
import { rememberDirectory, WorkspaceDirectoryDialog } from "../workspace";
import type { TaskNotice } from "./TaskComposer";

type TaskRightPanel = "git" | "files" | null;

type TaskWorkspaceBarProps = {
  locale: "zh" | "en";
  project: Project;
  gitStatus: ProjectGitStatus | null;
  isSidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
  isEditingWorkspacePath: boolean;
  setIsEditingWorkspacePath: (open: boolean) => void;
  activeRightPanel: TaskRightPanel;
  setActiveRightPanel: (panel: TaskRightPanel) => void;
  refreshGitStatus: (projectId: string) => void;
  onProjectUpdated?: (project: Project) => void;
  setNotice: (notice: TaskNotice) => void;
};

export function TaskWorkspaceBar({
  locale, project, gitStatus, isSidebarCollapsed = false, onToggleSidebar,
  isEditingWorkspacePath, setIsEditingWorkspacePath,
  activeRightPanel, setActiveRightPanel, refreshGitStatus, onProjectUpdated, setNotice
}: TaskWorkspaceBarProps) {
  const isZh = locale === "zh";
  const workspacePath = project.workspacePath;
  const isGitPanelOpen = activeRightPanel === "git";
  const isFilesPanelOpen = activeRightPanel === "files";
  useEffect(() => {
    setIsEditingWorkspacePath(false);
  }, [project.id, project.workspacePath]);

  return (
    <div className="codex-workspace-bar" data-testid="task-workspace-bar">
      {isEditingWorkspacePath && (
        <WorkspaceDirectoryDialog locale={locale} value={project.workspacePath ?? ""} save
          onClose={() => setIsEditingWorkspacePath(false)}
          onSelect={async (path, _name, createWorkspace) => {
            const updated = await updateProject(project.id, createWorkspace
              ? { createWorkspace: true }
              : { workspacePath: path || null });
            rememberDirectory(updated.workspacePath);
            onProjectUpdated?.(updated);
            setIsEditingWorkspacePath(false);
            setNotice(null);
            refreshGitStatus(updated.id);
          }} />
      )}
      <div className="codex-workspace-bar-left">
        {onToggleSidebar ? (
          <IconButton
            size="sm"
            className="sidebar-toggle-btn"
            data-testid="sidebar-toggle"
            aria-expanded={!isSidebarCollapsed}
            aria-label={
              isSidebarCollapsed
                ? isZh ? "展开任务侧栏" : "Expand task sidebar"
                : isZh ? "收起任务侧栏" : "Collapse task sidebar"
            }
            data-forge-hint={
              isSidebarCollapsed
                ? isZh ? "展开任务侧栏 (⌘B)" : "Expand sidebar (⌘B)"
                : isZh ? "收起任务侧栏 (⌘B)" : "Collapse sidebar (⌘B)"
            }
            onClick={onToggleSidebar}
            type="button"
          >
            <WorkspaceIcon name="sidebar" />
          </IconButton>
        ) : null}
        <ForgeButton variant="secondary" size="sm"
          className={`codex-workspace-path-btn${
            project.workspacePath ? "" : " is-unset"
          }`}
          data-testid="workspace-path-trigger" aria-haspopup="dialog"
          aria-label={workspacePath || undefined}
          onClick={() => setIsEditingWorkspacePath(true)}
          data-forge-hint={
            project.workspacePath
              ? `${project.workspacePath} — ${isZh ? "点击修改目录" : "Click to edit directory"}`
              : isZh
                ? "点击设置本地代码仓库目录"
                : "Click to set local repository directory"
          }
          type="button"
        >
          <WorkspaceIcon name="folder" />
          {workspacePath ? <PathLabel className="codex-workspace-path-text" path={workspacePath} />
            : <span className="path-label-name">{isZh ? "选择工作目录" : "Choose workspace"}</span>}
          <span className="codex-workspace-path-chevron"><WorkspaceIcon name="arrow" /></span>
        </ForgeButton>
        {gitStatus?.isGitRepo && gitStatus.branch ? (
          <ForgeButton variant="secondary" size="sm"
            className="codex-workspace-branch"
            data-testid="workspace-git-branch"
            onClick={() => {
              setActiveRightPanel("git");
              refreshGitStatus(project.id);
            }}
            data-forge-hint={
              gitStatus.headSha
                ? `${gitStatus.branch} · HEAD ${gitStatus.headSha} — ${isZh ? "点击打开分支与变更管理" : "Open branch & changes"}`
                : gitStatus.branch
            }
            type="button"
          >
            <WorkspaceIcon name="fork" />
            <span>{gitStatus.branch}</span>
          </ForgeButton>
        ) : null}
      </div>

      <div className="codex-workspace-bar-right">
        <ForgeButton
          active={isFilesPanelOpen}
          aria-pressed={isFilesPanelOpen}
          className="git-changes-toggle-btn workspace-files-toggle-btn"
          data-forge-hint={
            isZh
              ? "浏览当前项目文件夹目录、预览或编辑文件"
              : "Browse project directories, preview or edit files"
          }
          data-testid="workspace-files-toggle"
          onClick={() => setActiveRightPanel(isFilesPanelOpen ? null : "files")}
          size="sm"
          type="button"
          variant="secondary"
        >
          <WorkspaceIcon name="file" />
          <span>{isZh ? "文件" : "Files"}</span>
        </ForgeButton>
        <ForgeButton
          active={isGitPanelOpen}
          aria-pressed={isGitPanelOpen}
          className="git-changes-toggle-btn"
          data-testid="git-changes-toggle"
          onClick={() => {
            const next = isGitPanelOpen ? null : "git";
            setActiveRightPanel(next);
            if (next === "git") {
              refreshGitStatus(project.id);
            }
          }}
          size="sm"
          type="button"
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
    </div>
  );
}
