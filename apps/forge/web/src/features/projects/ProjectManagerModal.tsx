import { userError } from "../../shared/user-error";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import type { Project, Requirement, Task } from "@forge/sdk";
import type { Locale } from "../../i18n";
import { WorkspaceDirectoryPicker } from "../workspace";

export type ProjectStats = {
  totalTasks: number;
  runningTasks: number;
  pendingAcceptanceTasks: number;
  failedTasks: number;
  completedTasks: number;
  totalRequirements: number;
};

export type ProjectManagerModalProps = {
  locale: Locale;
  projects: Project[];
  selectedProjectId: string;
  tasks: Task[];
  requirements: Requirement[];
  onClose: () => void;
  onSelectProject: (projectId: string) => void;
  onCreateProject: (name: string, workspacePath?: string | null) => Promise<Project>;
  onRenameProject: (
    projectId: string,
    name: string,
    workspacePath?: string | null
  ) => Promise<Project>;
  onDeleteProject: (projectId: string) => Promise<void>;
  initialCreateOpen?: boolean;
};

function formatProjectDate(isoString: string, locale: Locale): string {
  const date = new Date(isoString);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return locale === "zh"
    ? `创建于 ${year}-${month}-${day}`
    : `Created ${year}-${month}-${day}`;
}

export function computeProjectStatsMap(
  projects: Project[],
  tasks: Task[],
  requirements: Requirement[]
): Map<string, ProjectStats> {
  const statsMap = new Map<string, ProjectStats>();

  for (const project of projects) {
    statsMap.set(project.id, {
      totalTasks: 0,
      runningTasks: 0,
      pendingAcceptanceTasks: 0,
      failedTasks: 0,
      completedTasks: 0,
      totalRequirements: 0
    });
  }

  for (const task of tasks) {
    if (!task.projectId) {
      continue;
    }

    const entry = statsMap.get(task.projectId);

    if (!entry) {
      continue;
    }

    entry.totalTasks += 1;

    if (task.status === "running") {
      entry.runningTasks += 1;
    } else if (task.status === "pending_acceptance") {
      entry.pendingAcceptanceTasks += 1;
    } else if (task.status === "failed") {
      entry.failedTasks += 1;
    } else if (task.status === "completed") {
      entry.completedTasks += 1;
    }
  }

  for (const requirement of requirements) {
    if (!requirement.projectId) {
      continue;
    }

    const entry = statsMap.get(requirement.projectId);

    if (entry) {
      entry.totalRequirements += 1;
    }
  }

  return statsMap;
}

export function ProjectManagerModal({
  locale,
  projects,
  selectedProjectId,
  tasks,
  requirements,
  onClose,
  onSelectProject,
  onCreateProject,
  onRenameProject,
  onDeleteProject,
  initialCreateOpen = false
}: ProjectManagerModalProps) {
  const isZh = locale === "zh";
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(initialCreateOpen);
  const [newProjectName, setNewProjectName] = useState("");
  const [newWorkspacePath, setNewWorkspacePath] = useState("");
  const [showCreateWorkspacePicker, setShowCreateWorkspacePicker] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [workspaceDraft, setWorkspaceDraft] = useState("");
  const [showRenameWorkspacePicker, setShowRenameWorkspacePicker] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [isRenaming, setIsRenaming] = useState(false);

  const [deletingProjectId, setDeletingProjectId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const statsMap = useMemo(
    () => computeProjectStatsMap(projects, tasks, requirements),
    [projects, tasks, requirements]
  );

  const totals = useMemo(() => {
    let totalTasks = 0;
    let totalRequirements = 0;

    for (const entry of statsMap.values()) {
      totalTasks += entry.totalTasks;
      totalRequirements += entry.totalRequirements;
    }

    return { totalTasks, totalRequirements };
  }, [statsMap]);

  function openCreateModal() {
    setCreateError(null);
    setShowCreateWorkspacePicker(false);
    setIsCreateModalOpen(true);
  }

  function closeCreateModal() {
    if (isCreating) {
      return;
    }
    setIsCreateModalOpen(false);
    setShowCreateWorkspacePicker(false);
    setCreateError(null);
  }

  useEffect(() => {
    if (typeof window === "undefined") {
      return undefined;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") {
        return;
      }

      if (isCreateModalOpen) {
        if (!isCreating) {
          setIsCreateModalOpen(false);
          setShowCreateWorkspacePicker(false);
          setCreateError(null);
        }
        return;
      }

      if (editingProjectId) {
        setEditingProjectId(null);
        setRenameError(null);
        return;
      }

      if (deletingProjectId) {
        setDeletingProjectId(null);
        setDeleteError(null);
        return;
      }

      onClose();
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [deletingProjectId, editingProjectId, isCreateModalOpen, isCreating, onClose]);

  async function handleCreateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = newProjectName.trim();

    if (!trimmed || isCreating) {
      return;
    }

    setIsCreating(true);
    setCreateError(null);

    try {
      await onCreateProject(trimmed, newWorkspacePath.trim() || null);
      setNewProjectName("");
      setNewWorkspacePath("");
      setShowCreateWorkspacePicker(false);
      setIsCreateModalOpen(false);
    } catch (error) {
      setCreateError(
        userError(error, locale, isZh ? "创建项目失败。" : "Could not create Project.")
      );
    } finally {
      setIsCreating(false);
    }
  }

  function startRename(project: Project) {
    setDeletingProjectId(null);
    setDeleteError(null);
    setEditingProjectId(project.id);
    setRenameDraft(project.name);
    setWorkspaceDraft(project.workspacePath ?? "");
    setShowRenameWorkspacePicker(false);
    setRenameError(null);
  }

  async function handleRenameSubmit(event: FormEvent<HTMLFormElement>, project: Project) {
    event.preventDefault();
    const trimmed = renameDraft.trim();
    const normalizedWorkspace = workspaceDraft.trim() || null;

    if (!trimmed) {
      setRenameError(isZh ? "项目名称不能为空。" : "Project name is required.");
      return;
    }

    if (trimmed === project.name && normalizedWorkspace === (project.workspacePath ?? null)) {
      setEditingProjectId(null);
      setRenameError(null);
      return;
    }

    if (isRenaming) {
      return;
    }

    setIsRenaming(true);
    setRenameError(null);

    try {
      await onRenameProject(project.id, trimmed, normalizedWorkspace);
      setEditingProjectId(null);
    } catch (error) {
      setRenameError(
        userError(error, locale, isZh ? "更新项目失败。" : "Could not update Project.")
      );
    } finally {
      setIsRenaming(false);
    }
  }

  function startDelete(project: Project) {
    setEditingProjectId(null);
    setRenameError(null);
    setDeletingProjectId(project.id);
    setDeleteError(null);
  }

  async function confirmDelete(projectId: string) {
    if (isDeleting) {
      return;
    }

    setIsDeleting(true);
    setDeleteError(null);

    try {
      await onDeleteProject(projectId);
      setDeletingProjectId(null);
    } catch (error) {
      setDeleteError(
        userError(error, locale, isZh ? "删除项目失败。" : "Could not delete Project.")
      );
    } finally {
      setIsDeleting(false);
    }
  }

  const createDialogNode = isCreateModalOpen ? (
    <div
      className="modal-backdrop project-create-submodal-backdrop"
      data-testid="project-create-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          closeCreateModal();
        }
      }}
    >
      <div
        aria-labelledby="project-create-dialog-heading"
        aria-modal="true"
        className="requirement-modal project-create-dialog"
        data-testid="project-create-dialog"
        role="dialog"
      >
        <div className="modal-heading">
          <div className="section-heading">
            <p className="studio-label">
              {isZh ? "项目管理" : "Project Management"}
            </p>
            <h3 id="project-create-dialog-heading">
              {isZh ? "新建项目" : "New Project"}
            </h3>
            <p>
              {isZh
                ? "填写项目名称，可输入地址自动匹配或浏览选择本地代码目录。"
                : "Enter a Project name and optionally type or browse a local workspace directory."}
            </p>
          </div>
          <button
            aria-label={isZh ? "关闭新建项目弹窗" : "Close New Project dialog"}
            className="button-secondary modal-close"
            disabled={isCreating}
            onClick={closeCreateModal}
            type="button"
          >
            {isZh ? "关闭" : "Close"}
          </button>
        </div>

        <form
          className="stack-form project-create-dialog-form"
          onSubmit={handleCreateSubmit}
        >
          <label htmlFor="project-manager-new-name">
            {isZh ? "项目名称" : "Project name"}
            <input
              autoFocus
              id="project-manager-new-name"
              onChange={(event) => {
                setNewProjectName(event.target.value);
                if (createError) {
                  setCreateError(null);
                }
              }}
              placeholder={isZh ? "输入项目名称，例如：支付重构" : "Enter a Project name"}
              required
              type="text"
              value={newProjectName}
            />
          </label>

          <div className="project-create-workspace-field">
            <label htmlFor="project-manager-new-workspace">
              {isZh ? "本地工作目录（可选）" : "Workspace directory (optional)"}
            </label>
            <div className="project-manager-workspace-edit-row">
              <input
                aria-label={isZh ? "本地工作目录（可选）" : "Workspace directory (optional)"}
                className="project-manager-workspace-input"
                id="project-manager-new-workspace"
                onChange={(event) => {
                  const next = event.target.value;
                  setNewWorkspacePath(next);
                  if (next.trim()) {
                    setShowCreateWorkspacePicker(true);
                  }
                }}
                placeholder={
                  isZh ? "输入路径（如 ~/Codes/repo）或右侧选择" : "Type a path or click Browse"
                }
                type="text"
                value={newWorkspacePath}
              />
              <button
                aria-expanded={showCreateWorkspacePicker}
                className="button-secondary"
                onClick={() => setShowCreateWorkspacePicker((prev) => !prev)}
                type="button"
              >
                {showCreateWorkspacePicker
                  ? isZh
                    ? "收起目录"
                    : "Hide"
                  : isZh
                    ? "选择仓库"
                    : "Browse"}
              </button>
            </div>
          </div>

          {showCreateWorkspacePicker ? (
            <WorkspaceDirectoryPicker
              locale={locale}
              onClose={() => setShowCreateWorkspacePicker(false)}
              onNavigate={(nextPath) => setNewWorkspacePath(nextPath)}
              onSelect={(pickedPath, repoName) => {
                setNewWorkspacePath(pickedPath);
                if (!newProjectName.trim() && repoName) {
                  setNewProjectName(repoName);
                }
                setShowCreateWorkspacePicker(false);
              }}
              value={newWorkspacePath}
            />
          ) : null}

          {createError ? (
            <p className="project-manager-inline-error" role="alert">
              {createError}
            </p>
          ) : null}

          <div className="project-create-dialog-actions">
            <button
              className="button-secondary"
              disabled={isCreating}
              onClick={closeCreateModal}
              type="button"
            >
              {isZh ? "取消" : "Cancel"}
            </button>
            <button
              disabled={isCreating || !newProjectName.trim()}
              type="submit"
            >
              {isCreating
                ? isZh
                  ? "创建中..."
                  : "Creating..."
                : isZh
                  ? "新建项目"
                  : "Create Project"}
            </button>
          </div>
        </form>
      </div>
    </div>
  ) : null;

  return (
    <div className="project-manager-body" data-testid="project-manager-modal">
      <div className="modal-heading project-manager-heading">
        <div className="section-heading">
          <p className="studio-label">
            {isZh ? "项目管理" : "Project Management"}
          </p>
          <div className="project-manager-title-row">
            <h2 id="project-manager-heading">
              {isZh ? "所有项目" : "All Projects"}
            </h2>
            <span className="project-manager-summary-pill">
              {isZh
                ? `${projects.length} 个项目 · ${totals.totalTasks} 任务 · ${totals.totalRequirements} 需求`
                : `${projects.length} ${projects.length === 1 ? "Project" : "Projects"} · ${totals.totalTasks} Tasks · ${totals.totalRequirements} Reqs`}
            </span>
          </div>
          <p>
            {isZh
              ? "查看每个项目的任务与需求统计，支持快速切换、重命名、新建与删除。"
              : "View Task and Requirement counts per Project, switch workspaces, rename, create, or delete Projects."}
          </p>
        </div>
        <div className="project-manager-header-actions">
          <button
            data-testid="project-manager-open-create"
            onClick={openCreateModal}
            type="button"
          >
            {isZh ? "新建项目" : "New Project"}
          </button>
          <button
            aria-label={isZh ? "关闭项目管理" : "Close Project Management"}
            className="button-secondary modal-close"
            onClick={onClose}
            type="button"
          >
            {isZh ? "关闭" : "Close"}
          </button>
        </div>
      </div>

      {createDialogNode
        ? typeof document !== "undefined"
          ? createPortal(createDialogNode, document.body)
          : createDialogNode
        : null}

      {projects.length === 0 ? (
        <div className="project-manager-empty">
          <p>
            {isZh
              ? "当前还没有项目，点击右上角「新建项目」创建第一个项目。"
              : "No Projects yet. Click “New Project” to create your first Project."}
          </p>
          <button onClick={openCreateModal} type="button">
            {isZh ? "新建项目" : "New Project"}
          </button>
        </div>
      ) : (
        <ul
          aria-label={isZh ? "项目列表" : "Project list"}
          className="project-manager-list"
        >
          {projects.map((project) => {
            const isActive = project.id === selectedProjectId;
            const isEditing = editingProjectId === project.id;
            const isConfirmingDelete = deletingProjectId === project.id;
            const stats = statsMap.get(project.id) ?? {
              totalTasks: 0,
              runningTasks: 0,
              pendingAcceptanceTasks: 0,
              failedTasks: 0,
              completedTasks: 0,
              totalRequirements: 0
            };
            const createdLabel = formatProjectDate(project.createdAt, locale);

            return (
              <li
                className={`project-manager-row${isActive ? " is-active" : ""}`}
                data-project-id={project.id}
                key={project.id}
              >
                <div className="project-manager-row-main">
                  <div className="project-manager-identity">
                    {isEditing ? (
                      <form
                        className="project-manager-rename-form"
                        onSubmit={(event) => handleRenameSubmit(event, project)}
                      >
                        <input
                          aria-label={isZh ? "新项目名称" : "New Project name"}
                          autoFocus
                          className="project-manager-rename-input"
                          onChange={(event) => {
                            setRenameDraft(event.target.value);
                            if (renameError) {
                              setRenameError(null);
                            }
                          }}
                          type="text"
                          value={renameDraft}
                        />
                        <div className="project-manager-workspace-edit-row">
                          <input
                            aria-label={isZh ? "项目本地工作目录" : "Project workspace directory"}
                            className="project-manager-rename-input project-manager-workspace-input"
                            onChange={(event) => {
                              const next = event.target.value;
                              setWorkspaceDraft(next);
                              if (next.trim()) {
                                setShowRenameWorkspacePicker(true);
                              }
                            }}
                            placeholder={
                              isZh ? "本地代码仓库目录（可选）" : "Local repository path (optional)"
                            }
                            type="text"
                            value={workspaceDraft}
                          />
                          <button
                            aria-expanded={showRenameWorkspacePicker}
                            className="button-secondary git-mini-btn"
                            onClick={() =>
                              setShowRenameWorkspacePicker((prev) => !prev)
                            }
                            type="button"
                          >
                            {isZh ? "浏览仓库" : "Browse"}
                          </button>
                        </div>
                        {showRenameWorkspacePicker ? (
                          <WorkspaceDirectoryPicker
                            locale={locale}
                            onClose={() => setShowRenameWorkspacePicker(false)}
                            onNavigate={(nextPath) => setWorkspaceDraft(nextPath)}
                            onSelect={(pickedPath) => {
                              setWorkspaceDraft(pickedPath);
                              setShowRenameWorkspacePicker(false);
                            }}
                            value={workspaceDraft}
                          />
                        ) : null}
                        <div className="project-manager-rename-actions">
                          <button
                            disabled={isRenaming || !renameDraft.trim()}
                            type="submit"
                          >
                            {isRenaming
                              ? isZh
                                ? "保存中..."
                                : "Saving..."
                              : isZh
                                ? "保存"
                                : "Save"}
                          </button>
                          <button
                            className="button-secondary"
                            disabled={isRenaming}
                            onClick={() => {
                              setEditingProjectId(null);
                              setRenameError(null);
                            }}
                            type="button"
                          >
                            {isZh ? "取消" : "Cancel"}
                          </button>
                        </div>
                        {renameError ? (
                          <p className="project-manager-inline-error" role="alert">
                            {renameError}
                          </p>
                        ) : null}
                      </form>
                    ) : (
                      <>
                        <div className="project-manager-name-line">
                          <strong className="project-manager-name">
                            {project.name}
                          </strong>
                          {isActive ? (
                            <span className="project-manager-active-badge">
                              {isZh ? "当前" : "Active"}
                            </span>
                          ) : null}
                        </div>
                        <div className="project-manager-meta">
                          {createdLabel ? <span>{createdLabel}</span> : null}
                          {project.workspacePath ? (
                            <span
                              className="project-manager-workspace-path"
                              title={project.workspacePath}
                            >
                              {project.workspacePath}
                            </span>
                          ) : null}
                        </div>
                      </>
                    )}
                  </div>

                  <div className="project-manager-stats" aria-label={isZh ? "项目统计" : "Project stats"}>
                    <div className="project-manager-stat">
                      <span className="project-manager-stat-label">
                        {isZh ? "任务" : "Tasks"}
                      </span>
                      <strong
                        className="project-manager-stat-value"
                        data-testid={`project-task-count-${project.id}`}
                      >
                        {stats.totalTasks}
                      </strong>
                    </div>
                    <div className="project-manager-stat">
                      <span className="project-manager-stat-label">
                        {isZh ? "需求" : "Reqs"}
                      </span>
                      <strong
                        className="project-manager-stat-value"
                        data-testid={`project-requirement-count-${project.id}`}
                      >
                        {stats.totalRequirements}
                      </strong>
                    </div>
                  </div>

                  {!isEditing ? (
                    <div className="project-manager-actions">
                      {!isActive ? (
                        <button
                          className="button-secondary project-manager-action-btn"
                          onClick={() => {
                            onSelectProject(project.id);
                            onClose();
                          }}
                          type="button"
                        >
                          {isZh ? "切换" : "Switch"}
                        </button>
                      ) : null}
                      <button
                        aria-label={
                          isZh
                            ? `重命名项目 ${project.name}`
                            : `Rename Project ${project.name}`
                        }
                        className="button-secondary project-manager-action-btn"
                        onClick={() => startRename(project)}
                        type="button"
                      >
                        {isZh ? "重命名" : "Rename"}
                      </button>
                      <button
                        aria-label={
                          isZh
                            ? `删除项目 ${project.name}`
                            : `Delete Project ${project.name}`
                        }
                        className="button-secondary project-manager-delete-btn"
                        onClick={() => startDelete(project)}
                        type="button"
                      >
                        {isZh ? "删除" : "Delete"}
                      </button>
                    </div>
                  ) : null}
                </div>

                {stats.totalTasks > 0 ? (
                  <div className="project-manager-breakdown">
                    {stats.runningTasks > 0 ? (
                      <span className="project-manager-chip tone-info">
                        {isZh
                          ? `${stats.runningTasks} 进行中`
                          : `${stats.runningTasks} running`}
                      </span>
                    ) : null}
                    {stats.pendingAcceptanceTasks > 0 ? (
                      <span className="project-manager-chip tone-warning">
                        {isZh
                          ? `${stats.pendingAcceptanceTasks} 待验收`
                          : `${stats.pendingAcceptanceTasks} review`}
                      </span>
                    ) : null}
                    {stats.failedTasks > 0 ? (
                      <span className="project-manager-chip tone-danger">
                        {isZh
                          ? `${stats.failedTasks} 失败`
                          : `${stats.failedTasks} failed`}
                      </span>
                    ) : null}
                    {stats.completedTasks > 0 ? (
                      <span className="project-manager-chip tone-success">
                        {isZh
                          ? `${stats.completedTasks} 已完成`
                          : `${stats.completedTasks} completed`}
                      </span>
                    ) : null}
                  </div>
                ) : null}

                {isConfirmingDelete ? (
                  <div
                    className="project-manager-delete-confirm"
                    role="region"
                    aria-label={isZh ? "确认删除项目" : "Confirm Project deletion"}
                  >
                    <p className="project-manager-delete-warning">
                      {stats.totalTasks > 0 || stats.totalRequirements > 0
                        ? isZh
                          ? `确认删除「${project.name}」？该项目下的 ${stats.totalTasks} 个任务和 ${stats.totalRequirements} 个需求将一并删除，此操作不可撤销。`
                          : `Delete "${project.name}"? Its ${stats.totalTasks} Tasks and ${stats.totalRequirements} Requirements will also be removed. This cannot be undone.`
                        : isZh
                          ? `确认删除项目「${project.name}」？删除后不可撤销。`
                          : `Delete "${project.name}"? This cannot be undone.`}
                    </p>
                    <div className="project-manager-delete-confirm-actions">
                      <button
                        className="project-manager-confirm-danger-btn"
                        disabled={isDeleting}
                        onClick={() => void confirmDelete(project.id)}
                        type="button"
                      >
                        {isDeleting
                          ? isZh
                            ? "删除中..."
                            : "Deleting..."
                          : isZh
                            ? "确认删除"
                            : "Confirm delete"}
                      </button>
                      <button
                        className="button-secondary"
                        disabled={isDeleting}
                        onClick={() => {
                          setDeletingProjectId(null);
                          setDeleteError(null);
                        }}
                        type="button"
                      >
                        {isZh ? "取消" : "Cancel"}
                      </button>
                    </div>
                    {deleteError ? (
                      <p className="project-manager-inline-error" role="alert">
                        {deleteError}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
