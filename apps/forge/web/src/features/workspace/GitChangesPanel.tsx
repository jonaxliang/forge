import { AnchoredPanel } from "../../shared/components/AnchoredPanel";
import { ForgeButton, ForgeCheckbox, ForgeForm, ForgeInput, ForgeSelect } from "@forge/ui";
import { userError } from "../../shared/user-error";
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import {
  checkoutProjectGitBranch,
  commitProjectGitChanges,
  getProjectGitDiff,
  revertProjectGitChanges,
  type GitChangedFile,
  type ProjectGitStatus
} from "@forge/sdk";

type GitChangesPanelProps = {
  locale: "zh" | "en";
  projectId: string;
  gitStatus: ProjectGitStatus | null;
  isLoading: boolean;
  activeTaskTitle?: string | null;
  onRefresh: () => void;
  onStatusUpdated: (nextStatus: ProjectGitStatus) => void;
  onClose: () => void;
  onEditWorkspacePath: () => void;
};

function statusLetter(status: GitChangedFile["status"]): string {
  switch (status) {
    case "added":
      return "A";
    case "deleted":
      return "D";
    case "renamed":
      return "R";
    case "untracked":
      return "U";
    default:
      return "M";
  }
}

function deriveConventionalScope(paths: string[]): string {
  if (paths.length === 0) {
    return "";
  }
  const first = paths[0]!.split("/").filter(Boolean);
  if (
    (first[0] === "apps" || first[0] === "packages") &&
    typeof first[1] === "string"
  ) {
    const candidate = first[1];
    const allSame = paths.every((p) => p.startsWith(`${first[0]}/${candidate}/`));
    if (allSame) {
      return candidate;
    }
  }
  if (first.length > 1 && paths.every((p) => p.startsWith(`${first[0]}/`))) {
    return first[0]!;
  }
  return "";
}

export function buildSuggestedCommitMessage(
  files: GitChangedFile[],
  activeTaskTitle?: string | null
): string {
  const paths = files.map((file) => file.path);
  const scope = deriveConventionalScope(paths);
  const prefix = (type: string) => (scope ? `${type}(${scope})` : type);

  const cleanedTitle = activeTaskTitle
    ?.trim()
    .replace(/^【[^】]+】\s*/, "")
    .replace(/\s+/g, " ");
  if (cleanedTitle) {
    if (/^(feat|fix|chore|refactor|docs|test|perf|style)(\([^)]+\))?:/i.test(cleanedTitle)) {
      return cleanedTitle;
    }
    const type = /fix|bug|修复|报错|异常/i.test(cleanedTitle)
      ? "fix"
      : /test|测试/i.test(cleanedTitle)
        ? "test"
        : /doc|文档|readme/i.test(cleanedTitle)
          ? "docs"
          : /refactor|重构/i.test(cleanedTitle)
            ? "refactor"
            : "feat";
    return `${prefix(type)}: ${cleanedTitle.slice(0, 72)}`;
  }

  if (files.length === 1) {
    const only = files[0]!;
    const action =
      only.status === "added" || only.status === "untracked"
        ? "add"
        : only.status === "deleted"
          ? "remove"
          : "update";
    const base = only.path.split("/").at(-1) ?? only.path;
    return `${prefix("chore")}: ${action} ${base}`;
  }

  return `${prefix("chore")}: update ${files.length} files`;
}

export function buildSuggestedBranchName(activeTaskTitle?: string | null): string {
  const raw = activeTaskTitle?.trim() ?? "";
  const asciiSlug = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  if (asciiSlug.length >= 3) {
    const prefix = /fix|bug|修复/i.test(raw) ? "fix" : "feat";
    return `${prefix}/${asciiSlug}`;
  }
  const stamp = new Date().toISOString().slice(5, 10).replace("-", "");
  return `feat/task-${stamp}`;
}

export function renderColorizedDiff(diffText: string) {
  const lines = diffText.split(/\r?\n/);
  return (
    <div className="git-diff-code" role="region" aria-label="Unified diff">
      {lines.map((line, idx) => {
        let cls = "git-diff-line";
        if (line.startsWith("+++") || line.startsWith("---")) {
          cls += " is-meta";
        } else if (
          line.startsWith("diff --git") ||
          line.startsWith("new file") ||
          line.startsWith("index ")
        ) {
          cls += " is-file-header";
        } else if (line.startsWith("@@")) {
          cls += " is-hunk";
        } else if (line.startsWith("+")) {
          cls += " is-add";
        } else if (line.startsWith("-")) {
          cls += " is-del";
        }
        return (
          <div className={cls} key={idx}>
            <span>{line || " "}</span>
          </div>
        );
      })}
    </div>
  );
}

export function GitChangesPanel({
  locale,
  projectId,
  gitStatus,
  isLoading,
  activeTaskTitle,
  onRefresh,
  onStatusUpdated,
  onClose,
  onEditWorkspacePath
}: GitChangesPanelProps) {
  const isZh = locale === "zh";
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [uncheckedPaths, setUncheckedPaths] = useState<Set<string>>(
    () => new Set()
  );
  const [diffText, setDiffText] = useState<string>("");
  const [diffTruncated, setDiffTruncated] = useState(false);
  const [isLoadingDiff, setIsLoadingDiff] = useState(false);
  const [confirmRevertTarget, setConfirmRevertTarget] = useState<
    string | "ALL" | null
  >(null);
  const [isReverting, setIsReverting] = useState(false);

  const branchTrigger = useRef<HTMLButtonElement>(null);
  const [isBranchBarOpen, setIsBranchBarOpen] = useState(false);
  const [newBranchName, setNewBranchName] = useState("");
  const [isSwitchingBranch, setIsSwitchingBranch] = useState(false);

  const [commitMessage, setCommitMessage] = useState("");
  const [isCommitting, setIsCommitting] = useState(false);
  const [lastCommitBanner, setLastCommitBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const files = gitStatus?.changedFiles ?? [];
  const branches = gitStatus?.branches ?? [];

  const selectedCommitFiles = useMemo(
    () => files.filter((file) => !uncheckedPaths.has(file.path)),
    [files, uncheckedPaths]
  );

  useEffect(() => {
    setUncheckedPaths((prev) => {
      if (prev.size === 0) return prev;
      const validPaths = new Set(files.map((f) => f.path));
      const next = new Set([...prev].filter((p) => validPaths.has(p)));
      return next.size === prev.size ? prev : next;
    });
  }, [files]);

  useEffect(() => {
    if (files.length === 0) {
      setSelectedFilePath(null);
      setDiffText("");
      return;
    }
    if (!selectedFilePath || !files.some((f) => f.path === selectedFilePath)) {
      setSelectedFilePath(files[0]!.path);
    }
  }, [files, selectedFilePath]);

  useEffect(() => {
    if (!projectId || !selectedFilePath || !gitStatus?.isGitRepo) {
      return;
    }
    let cancelled = false;
    setIsLoadingDiff(true);
    setError(null);
    void getProjectGitDiff(projectId, selectedFilePath)
      .then((res) => {
        if (!cancelled) {
          setDiffText(res.diff);
          setDiffTruncated(res.truncated);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(userError(err, locale, isZh ? "加载差异失败" : "Failed to load diff"));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingDiff(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    gitStatus?.isGitRepo,
    gitStatus?.totalAdditions,
    gitStatus?.totalDeletions,
    projectId,
    selectedFilePath
  ]);

  async function handleConfirmRevert() {
    if (!confirmRevertTarget || isReverting) {
      return;
    }
    setIsReverting(true);
    setError(null);
    try {
      const nextStatus = await revertProjectGitChanges(
        projectId,
        confirmRevertTarget === "ALL" ? undefined : confirmRevertTarget
      );
      onStatusUpdated(nextStatus);
      setConfirmRevertTarget(null);
    } catch (err) {
      setError(userError(err, locale, isZh ? "撤销改动失败" : "Failed to revert changes"));
    } finally {
      setIsReverting(false);
    }
  }

  async function handleSwitchExistingBranch(targetBranch: string) {
    if (!targetBranch || targetBranch === gitStatus?.branch || isSwitchingBranch) {
      return;
    }
    setIsSwitchingBranch(true);
    setError(null);
    try {
      const nextStatus = await checkoutProjectGitBranch(projectId, {
        branch: targetBranch,
        create: false
      });
      onStatusUpdated(nextStatus);
      setIsBranchBarOpen(false);
      branchTrigger.current?.focus();
    } catch (err) {
      setError(userError(err, locale, isZh ? "切换分支失败" : "Failed to switch branch"));
    } finally {
      setIsSwitchingBranch(false);
    }
  }

  async function handleCreateBranch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = newBranchName.trim();
    if (!trimmed || isSwitchingBranch) {
      return;
    }
    setIsSwitchingBranch(true);
    setError(null);
    try {
      const nextStatus = await checkoutProjectGitBranch(projectId, {
        branch: trimmed,
        create: true
      });
      onStatusUpdated(nextStatus);
      setNewBranchName("");
      setIsBranchBarOpen(false);
      branchTrigger.current?.focus();
    } catch (err) {
      setError(userError(err, locale, isZh ? "创建分支失败" : "Failed to create branch"));
    } finally {
      setIsSwitchingBranch(false);
    }
  }

  function handleDraftCommitMessage() {
    const target = selectedCommitFiles.length > 0 ? selectedCommitFiles : files;
    if (target.length === 0) {
      return;
    }
    setCommitMessage(buildSuggestedCommitMessage(target, activeTaskTitle));
  }

  async function submitCommit() {
    const trimmed = commitMessage.trim();
    if (!trimmed || selectedCommitFiles.length === 0 || isCommitting) {
      return;
    }
    setIsCommitting(true);
    setError(null);
    setLastCommitBanner(null);
    try {
      const paths =
        selectedCommitFiles.length === files.length
          ? undefined
          : selectedCommitFiles.map((f) => f.path);
      const res = await commitProjectGitChanges(projectId, {
        message: trimmed,
        paths
      });
      onStatusUpdated(res.status);
      setCommitMessage("");
      setUncheckedPaths(new Set());
      setLastCommitBanner(
        isZh
          ? `✓ 已提交 ${res.commitSha || "HEAD"}：${res.message}`
          : `✓ Committed ${res.commitSha || "HEAD"}: ${res.message}`
      );
    } catch (err) {
      setError(userError(err, locale, isZh ? "Git 提交失败" : "Git commit failed"));
    } finally {
      setIsCommitting(false);
    }
  }

  function handleCommitFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitCommit();
  }

  function handleCommitKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      void submitCommit();
    }
  }

  function toggleFileCheck(filePath: string) {
    setUncheckedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(filePath)) {
        next.delete(filePath);
      } else {
        next.add(filePath);
      }
      return next;
    });
  }

  function toggleAllFiles() {
    if (selectedCommitFiles.length === files.length) {
      setUncheckedPaths(new Set(files.map((f) => f.path)));
    } else {
      setUncheckedPaths(new Set());
    }
  }

  return (
    <aside
      aria-label={isZh ? "Git 变更与 Diff 审阅" : "Git Changes & Diff Review"}
      className="git-changes-panel"
      data-testid="git-changes-panel"
    >
      <header className="git-changes-header">
        <div className="git-changes-title-group">
          <strong>{isZh ? "代码变更" : "Changes"}</strong>
          {gitStatus?.isGitRepo ? (
            <ForgeButton variant="custom"
              ref={branchTrigger} aria-haspopup="dialog" aria-expanded={isBranchBarOpen}
              className={`git-branch-pill is-interactive${
                isBranchBarOpen ? " is-active" : ""
              }`}
              data-testid="git-branch-trigger"
              onClick={() => {
                const next = !isBranchBarOpen;
                setIsBranchBarOpen(next);
                if (next && !newBranchName.trim()) {
                  setNewBranchName(buildSuggestedBranchName(activeTaskTitle));
                }
              }}
              data-forge-hint={
                isZh
                  ? "点击切换或新建 Git 分支"
                  : "Click to switch or create a Git branch"
              }
              type="button"
            >
              <span>{gitStatus.branch || "HEAD"}</span>
              <span aria-hidden="true">▾</span>
            </ForgeButton>
          ) : null}
          {gitStatus?.isGitRepo && files.length > 0 ? (
            <span className="git-stat-totals">
              <span className="git-add">+{gitStatus.totalAdditions}</span>
              <span className="git-del">-{gitStatus.totalDeletions}</span>
            </span>
          ) : null}
        </div>
        <div className="git-changes-header-actions">
          {gitStatus?.isGitRepo && files.length > 0 ? (
            <ForgeButton variant="custom"
              className="button-secondary git-mini-btn is-danger"
              disabled={isReverting || isCommitting}
              onClick={() => setConfirmRevertTarget("ALL")}
              type="button"
            >
              {isZh ? "全部回滚" : "Revert all"}
            </ForgeButton>
          ) : null}
          <ForgeButton variant="custom"
            className="button-secondary git-mini-btn"
            disabled={isLoading}
            onClick={onRefresh}
            type="button"
          >
            {isLoading
              ? isZh
                ? "刷新中…"
                : "Refreshing…"
              : isZh
                ? "刷新"
                : "Refresh"}
          </ForgeButton>
          <ForgeButton variant="custom"
            aria-label={isZh ? "收起变更面板" : "Close changes panel"}
            className="button-secondary git-mini-btn"
            onClick={onClose}
            type="button"
          >
            {isZh ? "收起" : "Close"}
          </ForgeButton>
        </div>
      </header>

      {isBranchBarOpen && gitStatus?.isGitRepo ? (
        <AnchoredPanel anchor={branchTrigger} label={isZh ? "管理分支" : "Manage branches"}
          onClose={() => setIsBranchBarOpen(false)}>
          <div className="git-branch-manager" data-testid="git-branch-manager">
            {branches.length > 1 ? (
              <label className="git-branch-select-row">
                <span>{isZh ? "切换分支" : "Switch"}</span>
                <ForgeSelect
                  aria-label={isZh ? "切换本地分支" : "Switch local branch"}
                  disabled={isSwitchingBranch}
                  onChange={(event) =>
                    void handleSwitchExistingBranch(event.target.value)
                  }
                  value={gitStatus.branch ?? ""}
                >
                  {branches.map((branchName) => (
                    <option key={branchName} value={branchName}>
                      {branchName}
                    </option>
                  ))}
                </ForgeSelect>
              </label>
            ) : null}
            <ForgeForm className="git-branch-create-row" onSubmit={handleCreateBranch}>
              <ForgeInput
                aria-label={isZh ? "新分支名称" : "New branch name"}
                disabled={isSwitchingBranch}
                onChange={(event) => setNewBranchName(event.target.value)}
                placeholder={isZh ? "feat/new-branch" : "feat/new-branch"}
                type="text"
                value={newBranchName}
              />
              <ForgeButton variant="custom"
                className="git-mini-btn"
                disabled={isSwitchingBranch || !newBranchName.trim()}
                type="submit"
              >
                {isSwitchingBranch
                  ? isZh
                    ? "切换中…"
                    : "Switching…"
                  : isZh
                    ? "新建并切换"
                    : "Create & switch"}
              </ForgeButton>
            </ForgeForm>
          </div>
        </AnchoredPanel>
      ) : null}

      {confirmRevertTarget ? (
        <div className="git-revert-confirm" role="region">
          <p>
            {confirmRevertTarget === "ALL"
              ? isZh
                ? `确认回滚工作区全部 ${files.length} 个文件的未提交改动？此操作不可撤销。`
                : `Revert all ${files.length} uncommitted file changes? This cannot be undone.`
              : isZh
                ? `确认撤销文件「${confirmRevertTarget}」的改动？此操作不可撤销。`
                : `Revert changes in "${confirmRevertTarget}"? This cannot be undone.`}
          </p>
          <div className="git-revert-confirm-actions">
            <ForgeButton variant="custom"
              className="project-manager-confirm-danger-btn"
              disabled={isReverting}
              onClick={() => void handleConfirmRevert()}
              type="button"
            >
              {isReverting
                ? isZh
                  ? "回滚中…"
                  : "Reverting…"
                : isZh
                  ? "确认回滚"
                  : "Confirm revert"}
            </ForgeButton>
            <ForgeButton
              variant="secondary"
              disabled={isReverting}
              onClick={() => setConfirmRevertTarget(null)}
              type="button"
            >
              {isZh ? "取消" : "Cancel"}
            </ForgeButton>
          </div>
        </div>
      ) : null}

      {error ? (
        <div className="loop-inline-alert tone-danger">{error}</div>
      ) : null}

      {lastCommitBanner ? (
        <div
          className="loop-inline-alert tone-success"
          data-testid="git-commit-success"
        >
          {lastCommitBanner}
        </div>
      ) : null}

      {!gitStatus?.workspacePath ? (
        <div className="git-empty-state">
          <p>
            {isZh
              ? "当前项目尚未配置本地工作目录，配置后可自动查看 Git 分支与改动 Diff。"
              : "Set a local workspace directory for this Project to inspect Git branch and file diffs."}
          </p>
          <ForgeButton
            variant="secondary"
            onClick={onEditWorkspacePath}
            type="button"
          >
            {isZh ? "配置工作目录" : "Set workspace directory"}
          </ForgeButton>
        </div>
      ) : !gitStatus.exists ? (
        <div className="git-empty-state">
          <p>
            {isZh
              ? `目录不存在：${gitStatus.workspacePath}`
              : `Directory does not exist: ${gitStatus.workspacePath}`}
          </p>
          <ForgeButton
            variant="secondary"
            onClick={onEditWorkspacePath}
            type="button"
          >
            {isZh ? "修改目录" : "Change directory"}
          </ForgeButton>
        </div>
      ) : !gitStatus.isGitRepo ? (
        <div className="git-empty-state">
          <p>
            {isZh
              ? "当前工作目录不是 Git 仓库，暂无 Diff 可预览。"
              : "The workspace directory is not a Git repository."}
          </p>
        </div>
      ) : files.length === 0 ? (
        <div className="git-empty-state">
          <p>
            {isZh
              ? "工作区干净，暂无未提交的代码变更。"
              : "Working tree clean — no uncommitted changes."}
          </p>
        </div>
      ) : (
        <div className="git-changes-split">
          <ForgeForm
            className="git-commit-composer"
            data-testid="git-commit-composer"
            onSubmit={handleCommitFormSubmit}
          >
            <div className="git-commit-input-row">
              <ForgeInput
                aria-label={isZh ? "Git 提交说明" : "Git commit message"}
                className="git-commit-input"
                disabled={isCommitting}
                onChange={(event) => setCommitMessage(event.target.value)}
                onKeyDown={handleCommitKeyDown}
                placeholder={
                  isZh
                    ? "输入 Commit Message（⌘+Enter 提交）…"
                    : "Commit message (⌘+Enter to commit)…"
                }
                type="text"
                value={commitMessage}
              />
              <ForgeButton variant="custom"
                className="button-secondary git-mini-btn"
                disabled={isCommitting}
                onClick={handleDraftCommitMessage}
                data-forge-hint={
                  isZh
                    ? "根据当前任务与改动范围自动生成提交说明"
                    : "Draft conventional commit message"
                }
                type="button"
              >
                {isZh ? "自动拟定" : "Draft"}
              </ForgeButton>
            </div>
            <div className="git-commit-actions-row">
              <ForgeButton variant="custom"
                className="codex-link-btn git-select-all-btn"
                onClick={toggleAllFiles}
                type="button"
              >
                {selectedCommitFiles.length === files.length
                  ? isZh
                    ? `取消全选 (${files.length}/${files.length})`
                    : `Deselect all (${files.length}/${files.length})`
                  : isZh
                    ? `全选文件 (${selectedCommitFiles.length}/${files.length})`
                    : `Select all (${selectedCommitFiles.length}/${files.length})`}
              </ForgeButton>
              <ForgeButton variant="custom"
                className="git-commit-submit-btn git-mini-btn"
                data-testid="git-commit-submit"
                disabled={
                  isCommitting ||
                  !commitMessage.trim() ||
                  selectedCommitFiles.length === 0
                }
                type="submit"
              >
                {isCommitting
                  ? isZh
                    ? "提交中…"
                    : "Committing…"
                  : isZh
                    ? `提交变更 (${selectedCommitFiles.length})`
                    : `Commit (${selectedCommitFiles.length})`}
              </ForgeButton>
            </div>
          </ForgeForm>

          <ul
            className="git-file-list"
            aria-label={isZh ? "改动文件列表" : "Changed files"}
          >
            {files.map((file) => {
              const active = file.path === selectedFilePath;
              const checked = !uncheckedPaths.has(file.path);
              return (
                <li
                  className={`git-file-row${active ? " is-active" : ""}`}
                  key={file.path}
                >
                  <ForgeCheckbox
                    aria-label={
                      isZh ? `勾选提交 ${file.path}` : `Stage ${file.path}`
                    }
                    checked={checked}
                    className="git-file-checkbox"
                    onChange={() => toggleFileCheck(file.path)}
                  />
                  <ForgeButton variant="custom"
                    className="git-file-select-btn"
                    onClick={() => setSelectedFilePath(file.path)}
                    data-forge-hint={file.path}
                    type="button"
                  >
                    <span className={`git-status-badge status-${file.status}`}>
                      {statusLetter(file.status)}
                    </span>
                    <span className="git-file-path">{file.path}</span>
                    <span className="git-file-nums">
                      {file.additions > 0 ? (
                        <span className="git-add">+{file.additions}</span>
                      ) : null}
                      {file.deletions > 0 ? (
                        <span className="git-del">-{file.deletions}</span>
                      ) : null}
                    </span>
                  </ForgeButton>
                  <ForgeButton variant="custom"
                    aria-label={
                      isZh ? `回滚 ${file.path}` : `Revert ${file.path}`
                    }
                    className="git-file-revert-btn"
                    onClick={() => setConfirmRevertTarget(file.path)}
                    data-forge-hint={isZh ? "撤销此文件改动" : "Revert file"}
                    type="button"
                  >
                    ↺
                  </ForgeButton>
                </li>
              );
            })}
          </ul>

          <div className="git-diff-viewer">
            {selectedFilePath ? (
              <div className="git-diff-viewer-bar">
                <span className="git-diff-active-file">{selectedFilePath}</span>
                {diffTruncated ? (
                  <span className="git-diff-truncated-tag">
                    {isZh ? "已截断预览" : "Truncated"}
                  </span>
                ) : null}
              </div>
            ) : null}
            {isLoadingDiff ? (
              <p className="git-diff-placeholder">
                {isZh ? "正在读取 Diff…" : "Loading diff…"}
              </p>
            ) : diffText ? (
              renderColorizedDiff(diffText)
            ) : (
              <p className="git-diff-placeholder">
                {isZh
                  ? "暂无文本差异（可能为二进制文件或仅权限变更）"
                  : "No textual diff available."}
              </p>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
