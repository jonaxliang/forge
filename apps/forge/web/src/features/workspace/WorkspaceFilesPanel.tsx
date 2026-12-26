import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import {
  listProjectWorkspaceFiles,
  readProjectWorkspaceFile,
  saveProjectWorkspaceFile,
  WorkspaceFileConflictError,
  type ProjectWorkspaceFileContent,
  type ProjectWorkspaceFilesListing,
  type WorkspaceFileEntry
} from "@forge/sdk";
import {
  ForgeAlert,
  ForgeButton,
  ForgeDialog,
  ForgeSearch,
  ForgeTextarea,
  SegmentedControl
} from "@forge/ui";
import { MarkdownMessage } from "../../shared/components/MarkdownMessage";
import { PathLabel } from "../../shared/components/PathLabel";
import { WorkspaceIcon } from "../../shared/components/WorkspaceIcon";
import { userError } from "../../shared/user-error";

type WorkspaceFilesPanelProps = {
  locale: "zh" | "en";
  projectId: string;
  workspacePath: string | null | undefined;
  hasRunningTasks?: boolean;
  onClose: () => void;
  onEditWorkspacePath: () => void;
  onFileSaved?: () => void;
};

type PendingAction =
  | { type: "select"; path: string }
  | { type: "close" }
  | { type: "exit-edit" }
  | null;

type FlattenedTreeRow = {
  entry: WorkspaceFileEntry;
  depth: number;
};

function formatFileSize(bytes: number | null): string {
  if (bytes === null || Number.isNaN(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes >= 10 * 1024 ? 0 : 1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isMarkdownFile(file: ProjectWorkspaceFileContent | null): boolean {
  if (!file || file.kind !== "text") return false;
  if (file.mimeType === "text/markdown") return true;
  return /\.(md|markdown|mdx)$/i.test(file.name);
}

function renderNumberedText(content: string) {
  const lines = content.split(/\r?\n/);
  return (
    <div className="workspace-file-code" role="region" aria-label="File preview">
      {lines.map((line, index) => (
        <div className="workspace-file-code-line" key={index}>
          <span className="workspace-file-line-num" aria-hidden="true">
            {index + 1}
          </span>
          <span className="workspace-file-line-text">{line || " "}</span>
        </div>
      ))}
    </div>
  );
}

export function WorkspaceFilesPanel({
  locale,
  projectId,
  workspacePath,
  hasRunningTasks = false,
  onClose,
  onEditWorkspacePath,
  onFileSaved
}: WorkspaceFilesPanelProps) {
  const isZh = locale === "zh";
  const [includeHidden, setIncludeHidden] = useState(false);
  const [filterText, setFilterText] = useState("");
  const [rootListing, setRootListing] = useState<ProjectWorkspaceFilesListing | null>(null);
  const [entriesByDir, setEntriesByDir] = useState<Record<string, WorkspaceFileEntry[]>>({});
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(() => new Set());
  const [loadingDirs, setLoadingDirs] = useState<Set<string>>(() => new Set());
  const [treeError, setTreeError] = useState<string | null>(null);

  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [fileContent, setFileContent] = useState<ProjectWorkspaceFileContent | null>(null);
  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [hasConflict, setHasConflict] = useState(false);

  const [isEditing, setIsEditing] = useState(false);
  const [draftContent, setDraftContent] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [saveBanner, setSaveBanner] = useState<string | null>(null);
  const [copiedPath, setCopiedPath] = useState(false);
  const [markdownView, setMarkdownView] = useState<"rendered" | "raw">("rendered");
  const [isExpandedModalOpen, setIsExpandedModalOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);

  const treeRequestRef = useRef(0);
  const fileRequestRef = useRef(0);
  const expandedDirsRef = useRef(expandedDirs);
  expandedDirsRef.current = expandedDirs;

  const isDirty = isEditing && fileContent !== null && draftContent !== (fileContent.content ?? "");

  const loadDirectory = useCallback(
    async (dirPath: string, hidden: boolean, isRoot = false) => {
      const requestId = isRoot ? ++treeRequestRef.current : treeRequestRef.current;
      setLoadingDirs((prev) => {
        const next = new Set(prev);
        next.add(dirPath);
        return next;
      });
      if (isRoot) {
        setTreeError(null);
      }
      try {
        const listing = await listProjectWorkspaceFiles(projectId, dirPath || undefined, {
          includeHidden: hidden
        });
        if (isRoot && requestId !== treeRequestRef.current) return;
        if (isRoot) {
          setRootListing(listing);
        }
        setEntriesByDir((prev) => ({
          ...prev,
          [dirPath]: listing.entries
        }));
      } catch (error) {
        if (isRoot && requestId !== treeRequestRef.current) return;
        setTreeError(
          userError(error, locale, isZh ? "加载目录失败" : "Failed to load directory")
        );
      } finally {
        setLoadingDirs((prev) => {
          const next = new Set(prev);
          next.delete(dirPath);
          return next;
        });
      }
    },
    [isZh, locale, projectId]
  );

  const loadFile = useCallback(
    async (path: string, resetEdit = true) => {
      const requestId = ++fileRequestRef.current;
      setSelectedFilePath(path);
      setIsLoadingFile(true);
      setFileError(null);
      setHasConflict(false);
      setSaveBanner(null);
      if (resetEdit) {
        setIsEditing(false);
      }
      try {
        const content = await readProjectWorkspaceFile(projectId, path);
        if (requestId !== fileRequestRef.current) return;
        setFileContent(content);
        setDraftContent(content.content ?? "");
        if (resetEdit) {
          setMarkdownView("rendered");
        }
      } catch (error) {
        if (requestId !== fileRequestRef.current) return;
        setFileContent(null);
        setFileError(
          userError(error, locale, isZh ? "读取文件失败" : "Failed to read file")
        );
      } finally {
        if (requestId === fileRequestRef.current) {
          setIsLoadingFile(false);
        }
      }
    },
    [isZh, locale, projectId]
  );

  // Reset state when project or workspace directory changes
  useEffect(() => {
    setExpandedDirs(new Set());
    setEntriesByDir({});
    setSelectedFilePath(null);
    setFileContent(null);
    setDraftContent("");
    setIsEditing(false);
    setFileError(null);
    setHasConflict(false);
    setSaveBanner(null);
    setPendingAction(null);
    setIsExpandedModalOpen(false);
    if (!workspacePath) {
      setRootListing({
        workspacePath: null,
        exists: false,
        path: "",
        parentPath: null,
        entries: [],
        truncated: false
      });
      return;
    }
    void loadDirectory("", includeHidden, true);
  }, [projectId, workspacePath]);

  const handleRefresh = useCallback(async () => {
    if (!workspacePath) return;
    const dirsToRefresh = ["", ...expandedDirsRef.current];
    await Promise.all(
      dirsToRefresh.map((dir) => loadDirectory(dir, includeHidden, dir === ""))
    );
    if (selectedFilePath && !isDirty) {
      await loadFile(selectedFilePath, false);
    }
  }, [includeHidden, isDirty, loadDirectory, loadFile, selectedFilePath, workspacePath]);

  async function handleToggleHidden() {
    const nextHidden = !includeHidden;
    setIncludeHidden(nextHidden);
    if (!workspacePath) return;
    const dirsToRefresh = ["", ...expandedDirsRef.current];
    await Promise.all(
      dirsToRefresh.map((dir) => loadDirectory(dir, nextHidden, dir === ""))
    );
  }

  function handleToggleDir(dirPath: string) {
    setExpandedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(dirPath)) {
        next.delete(dirPath);
      } else {
        next.add(dirPath);
        if (!entriesByDir[dirPath]) {
          void loadDirectory(dirPath, includeHidden, false);
        }
      }
      return next;
    });
  }

  function performAction(action: Exclude<PendingAction, null>) {
    setPendingAction(null);
    if (action.type === "select") {
      void loadFile(action.path, true);
      return;
    }
    if (action.type === "exit-edit") {
      setIsEditing(false);
      setDraftContent(fileContent?.content ?? "");
      setFileError(null);
      setHasConflict(false);
      return;
    }
    if (action.type === "close") {
      setIsExpandedModalOpen(false);
      onClose();
    }
  }

  function requestAction(action: Exclude<PendingAction, null>) {
    if (isDirty) {
      setPendingAction(action);
      return;
    }
    performAction(action);
  }

  const handleSave = useCallback(async () => {
    if (!fileContent || !isEditing || isSaving || !isDirty) return;
    setIsSaving(true);
    setFileError(null);
    setHasConflict(false);
    setSaveBanner(null);
    try {
      const saved = await saveProjectWorkspaceFile(projectId, {
        path: fileContent.path,
        content: draftContent,
        expectedMtimeMs: fileContent.mtimeMs
      });
      setFileContent(saved);
      setDraftContent(saved.content ?? "");
      setSaveBanner(isZh ? "✓ 已保存到本地工作区" : "✓ Saved to workspace");
      onFileSaved?.();
    } catch (error) {
      if (error instanceof WorkspaceFileConflictError) {
        setHasConflict(true);
        setFileError(
          isZh
            ? "文件自加载后已被外部或 Agent 修改。请重新加载最新内容后再编辑保存。"
            : "This file changed on disk since it was loaded. Reload before saving."
        );
      } else {
        setFileError(
          userError(error, locale, isZh ? "保存文件失败" : "Failed to save file")
        );
      }
    } finally {
      setIsSaving(false);
    }
  }, [draftContent, fileContent, isDirty, isEditing, isSaving, isZh, locale, onFileSaved, projectId]);

  function handleEditorKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      void handleSave();
    }
  }

  async function handleCopyPath() {
    if (!fileContent) return;
    try {
      await navigator.clipboard.writeText(fileContent.path);
      setCopiedPath(true);
      setTimeout(() => setCopiedPath(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  }

  const flattenedRows = useMemo(() => {
    const rows: FlattenedTreeRow[] = [];
    const visit = (dirPath: string, depth: number) => {
      const entries = entriesByDir[dirPath] ?? [];
      for (const entry of entries) {
        rows.push({ entry, depth });
        if (entry.kind === "directory" && expandedDirs.has(entry.path)) {
          visit(entry.path, depth + 1);
        }
      }
    };
    visit("", 0);
    const query = filterText.trim().toLowerCase();
    if (!query) return rows;
    return rows.filter(
      ({ entry }) =>
        entry.name.toLowerCase().includes(query) ||
        entry.path.toLowerCase().includes(query)
    );
  }, [entriesByDir, expandedDirs, filterText]);

  const readOnlyReasonLabel = useMemo(() => {
    if (!fileContent || fileContent.editable) return null;
    switch (fileContent.readOnlyReason) {
      case "too_large":
        return isZh ? "文件过大 · 只读" : "Too large · Read-only";
      case "git_internal":
        return isZh ? ".git 内部文件 · 只读" : ".git internal · Read-only";
      case "binary":
        return isZh ? "二进制 · 只读" : "Binary · Read-only";
      case "image":
        return isZh ? "图片预览" : "Image";
      default:
        return isZh ? "只读" : "Read-only";
    }
  }, [fileContent, isZh]);

  const isMarkdown = isMarkdownFile(fileContent);

  function renderFileViewerBody(inDialog: boolean) {
    if (!selectedFilePath) {
      return (
        <div className="workspace-file-empty">
          <p>
            {isZh
              ? "从上方目录选择一个文件进行预览或编辑。"
              : "Select a file above to preview or edit."}
          </p>
        </div>
      );
    }

    if (isLoadingFile) {
      return (
        <p className="git-diff-placeholder">
          {isZh ? "正在读取文件…" : "Loading file…"}
        </p>
      );
    }

    if (!fileContent) {
      return (
        <div className="workspace-file-empty">
          <p>{fileError ?? (isZh ? "无法读取该文件。" : "Unable to load this file.")}</p>
        </div>
      );
    }

    if (fileContent.kind === "image") {
      if (!fileContent.content || !fileContent.encoding) {
        return (
          <div className="workspace-file-empty">
            <p>
              {isZh
                ? `图片超过预览上限（${formatFileSize(fileContent.size)}）。`
                : `Image exceeds preview size limit (${formatFileSize(fileContent.size)}).`}
            </p>
          </div>
        );
      }
      return (
        <div className="workspace-file-image-wrap">
          <img
            alt={fileContent.name}
            className="workspace-file-image"
            src={`data:${fileContent.mimeType};base64,${fileContent.content}`}
          />
        </div>
      );
    }

    if (fileContent.kind === "binary") {
      return (
        <div className="workspace-file-empty">
          <p>
            {isZh
              ? `二进制文件（${formatFileSize(fileContent.size)}），暂不支持文本预览或编辑。`
              : `Binary file (${formatFileSize(fileContent.size)}) cannot be previewed or edited as text.`}
          </p>
        </div>
      );
    }

    if (isEditing) {
      return (
        <div className={`workspace-file-editor-wrap${inDialog ? " is-dialog" : ""}`}>
          {hasRunningTasks ? (
            <ForgeAlert tone="warning">
              {isZh
                ? "当前项目有任务正在运行，手动保存可能与 Agent 改动冲突。"
                : "A task is currently running in this project. Saving may conflict with agent edits."}
            </ForgeAlert>
          ) : null}
          <ForgeTextarea
            aria-label={isZh ? `编辑 ${fileContent.path}` : `Edit ${fileContent.path}`}
            className="workspace-file-textarea"
            data-testid={inDialog ? "workspace-file-dialog-editor" : "workspace-file-editor"}
            disabled={isSaving}
            onChange={(event) => {
              setDraftContent(event.target.value);
              setSaveBanner(null);
            }}
            onKeyDown={handleEditorKeyDown}
            spellCheck={false}
            value={draftContent}
          />
        </div>
      );
    }

    const text = fileContent.content ?? "";
    return (
      <div className={`workspace-file-preview-wrap${inDialog ? " is-dialog" : ""}`}>
        {fileContent.truncated ? (
          <div className="workspace-file-truncated-note">
            {isZh
              ? `文件较大（${formatFileSize(fileContent.size)}），当前仅展示前 256 KB 只读预览。`
              : `Large file (${formatFileSize(fileContent.size)}). Showing the first 256 KB read-only.`}
          </div>
        ) : null}
        {isMarkdown && markdownView === "rendered" ? (
          <div className="workspace-file-markdown">
            <MarkdownMessage content={text} locale={locale} />
          </div>
        ) : (
          renderNumberedText(text)
        )}
      </div>
    );
  }

  function renderFileViewerToolbar(inDialog: boolean) {
    if (!fileContent) return null;
    return (
      <div className="workspace-file-viewer-bar">
        <div className="workspace-file-viewer-meta">
          <PathLabel
            className="git-diff-active-file"
            hint={fileContent.path}
            path={fileContent.path}
          />
          {isDirty ? (
            <span className="workspace-file-dirty-badge">
              {isZh ? "未保存" : "Unsaved"}
            </span>
          ) : readOnlyReasonLabel ? (
            <span className="workspace-file-readonly-tag">{readOnlyReasonLabel}</span>
          ) : (
            <span className="workspace-file-size-tag">
              {formatFileSize(fileContent.size)}
            </span>
          )}
        </div>
        <div className="workspace-file-viewer-actions">
          {isMarkdown && !isEditing ? (
            <SegmentedControl
              aria-label={isZh ? "Markdown 视图" : "Markdown view"}
              onChange={setMarkdownView}
              options={[
                { value: "rendered", label: isZh ? "预览" : "Preview" },
                { value: "raw", label: isZh ? "源码" : "Raw" }
              ]}
              size="sm"
              value={markdownView}
            />
          ) : null}
          <ForgeButton
            onClick={() => void handleCopyPath()}
            size="xs"
            type="button"
            variant="secondary"
          >
            {copiedPath ? (isZh ? "✓ 已复制" : "✓ Copied") : isZh ? "复制路径" : "Copy path"}
          </ForgeButton>
          {!inDialog ? (
            <ForgeButton
              aria-label={isZh ? "放大查看文件" : "Expand file viewer"}
              data-forge-hint={isZh ? "在弹窗中放大预览与编辑" : "Open larger preview & editor"}
              onClick={() => setIsExpandedModalOpen(true)}
              size="xs"
              type="button"
              variant="secondary"
            >
              <WorkspaceIcon name="expand" />
            </ForgeButton>
          ) : null}
          {fileContent.editable ? (
            isEditing ? (
              <>
                <ForgeButton
                  disabled={isSaving}
                  onClick={() => requestAction({ type: "exit-edit" })}
                  size="xs"
                  type="button"
                  variant="secondary"
                >
                  {isDirty ? (isZh ? "取消" : "Cancel") : isZh ? "预览" : "Preview"}
                </ForgeButton>
                <ForgeButton
                  data-testid={inDialog ? "workspace-file-dialog-save" : "workspace-file-save"}
                  disabled={isSaving || !isDirty}
                  onClick={() => void handleSave()}
                  size="xs"
                  type="button"
                  variant="ember"
                >
                  {isSaving ? (isZh ? "保存中…" : "Saving…") : isZh ? "保存" : "Save"}
                </ForgeButton>
              </>
            ) : (
              <ForgeButton
                data-testid={inDialog ? "workspace-file-dialog-edit" : "workspace-file-edit"}
                onClick={() => {
                  setDraftContent(fileContent.content ?? "");
                  setIsEditing(true);
                  setSaveBanner(null);
                  setFileError(null);
                  setHasConflict(false);
                }}
                size="xs"
                type="button"
                variant="secondary"
              >
                {isZh ? "编辑" : "Edit"}
              </ForgeButton>
            )
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <aside
      aria-label={isZh ? "项目文件浏览与编辑" : "Project Files Browser & Editor"}
      className="git-changes-panel workspace-files-panel"
      data-testid="workspace-files-panel"
    >
      <header className="git-changes-header">
        <div className="git-changes-title-group">
          <strong>{isZh ? "项目文件" : "Project files"}</strong>
          {rootListing?.truncated ? (
            <span className="git-diff-truncated-tag">
              {isZh ? "仅显示前 1000 项" : "First 1000 items"}
            </span>
          ) : null}
        </div>
        <div className="git-changes-header-actions">
          <ForgeButton
            active={includeHidden}
            aria-pressed={includeHidden}
            data-testid="workspace-files-toggle-hidden"
            onClick={() => void handleToggleHidden()}
            size="xs"
            type="button"
            variant="secondary"
          >
            {isZh ? "隐藏文件" : "Hidden"}
          </ForgeButton>
          <ForgeButton
            disabled={loadingDirs.has("")}
            onClick={() => void handleRefresh()}
            size="xs"
            type="button"
            variant="secondary"
          >
            {loadingDirs.has("")
              ? isZh
                ? "刷新中…"
                : "Refreshing…"
              : isZh
                ? "刷新"
                : "Refresh"}
          </ForgeButton>
          <ForgeButton
            aria-label={isZh ? "收起文件面板" : "Close files panel"}
            onClick={() => requestAction({ type: "close" })}
            size="xs"
            type="button"
            variant="secondary"
          >
            {isZh ? "收起" : "Close"}
          </ForgeButton>
        </div>
      </header>

      {pendingAction ? (
        <div className="git-revert-confirm" data-testid="workspace-files-unsaved-confirm" role="region">
          <p>
            {isZh
              ? `文件「${fileContent?.name ?? ""}」有未保存的改动，确认放弃修改？`
              : `Discard unsaved changes in "${fileContent?.name ?? ""}"?`}
          </p>
          <div className="git-revert-confirm-actions">
            <ForgeButton
              onClick={() => performAction(pendingAction)}
              type="button"
              variant="danger-confirm"
            >
              {isZh ? "放弃修改" : "Discard changes"}
            </ForgeButton>
            <ForgeButton
              onClick={() => setPendingAction(null)}
              type="button"
              variant="secondary"
            >
              {isZh ? "继续编辑" : "Keep editing"}
            </ForgeButton>
          </div>
        </div>
      ) : null}

      {treeError ? <div className="loop-inline-alert tone-danger">{treeError}</div> : null}

      {!workspacePath ? (
        <div className="git-empty-state">
          <p>
            {isZh
              ? "当前项目尚未配置本地工作目录，配置后可浏览目录结构、预览与编辑文件。"
              : "Set a local workspace directory for this Project to browse, preview, and edit files."}
          </p>
          <ForgeButton onClick={onEditWorkspacePath} type="button" variant="secondary">
            {isZh ? "配置工作目录" : "Set workspace directory"}
          </ForgeButton>
        </div>
      ) : rootListing && !rootListing.exists ? (
        <div className="git-empty-state">
          <p>
            {isZh
              ? `目录不存在：${rootListing.workspacePath}`
              : `Directory does not exist: ${rootListing.workspacePath}`}
          </p>
          <ForgeButton onClick={onEditWorkspacePath} type="button" variant="secondary">
            {isZh ? "修改目录" : "Change directory"}
          </ForgeButton>
        </div>
      ) : (
        <div className="workspace-files-split">
          <div className="workspace-files-filter-bar">
            <ForgeSearch
              aria-label={isZh ? "按名称过滤已展开文件" : "Filter loaded files by name"}
              className="workspace-files-search"
              clearLabel={isZh ? "清空过滤" : "Clear filter"}
              onChange={(event) => setFilterText(event.target.value)}
              onClear={() => setFilterText("")}
              placeholder={isZh ? "过滤文件或目录…" : "Filter files or folders…"}
              value={filterText}
            />
          </div>

          <ul
            aria-label={isZh ? "项目目录树" : "Project directory tree"}
            className="workspace-file-tree"
            data-testid="workspace-file-tree"
          >
            {loadingDirs.has("") && flattenedRows.length === 0 ? (
              <li className="workspace-file-tree-empty">
                {isZh ? "正在加载目录…" : "Loading directory…"}
              </li>
            ) : flattenedRows.length === 0 ? (
              <li className="workspace-file-tree-empty">
                {filterText.trim()
                  ? isZh
                    ? "没有匹配的文件或目录。"
                    : "No matching files or folders."
                  : isZh
                    ? "目录为空。"
                    : "Directory is empty."}
              </li>
            ) : (
              flattenedRows.map(({ entry, depth }) => {
                const isDir = entry.kind === "directory";
                const isExpanded = isDir && expandedDirs.has(entry.path);
                const isActive = !isDir && entry.path === selectedFilePath;
                const isLoadingChild = isDir && loadingDirs.has(entry.path);
                return (
                  <li
                    className={`workspace-file-tree-item${isActive ? " is-active" : ""}${
                      entry.ignored ? " is-ignored" : ""
                    }`}
                    key={entry.path}
                  >
                    <ForgeButton
                      aria-expanded={isDir ? isExpanded : undefined}
                      className="workspace-file-tree-btn"
                      data-forge-hint={entry.path}
                      data-testid={`workspace-tree-item-${entry.path}`}
                      onClick={() => {
                        if (isDir) {
                          handleToggleDir(entry.path);
                        } else {
                          requestAction({ type: "select", path: entry.path });
                        }
                      }}
                      style={{ paddingLeft: `${8 + depth * 14}px` }}
                      type="button"
                      variant="custom"
                    >
                      <span
                        aria-hidden="true"
                        className={`workspace-file-chevron${isDir ? "" : " is-leaf"}${
                          isExpanded ? " is-open" : ""
                        }`}
                      >
                        {isDir ? <WorkspaceIcon name="arrow" /> : null}
                      </span>
                      <span className="workspace-file-entry-icon" aria-hidden="true">
                        <WorkspaceIcon name={isDir ? "folder" : "file"} />
                      </span>
                      <span className="workspace-file-entry-name">{entry.name}</span>
                      {isLoadingChild ? (
                        <span className="workspace-file-entry-meta">…</span>
                      ) : !isDir && entry.size !== null ? (
                        <span className="workspace-file-entry-meta">
                          {formatFileSize(entry.size)}
                        </span>
                      ) : null}
                    </ForgeButton>
                  </li>
                );
              })
            )}
          </ul>

          <div className="workspace-file-viewer" data-testid="workspace-file-viewer">
            {renderFileViewerToolbar(false)}
            {fileError ? (
              <div className="loop-inline-alert tone-danger workspace-file-alert">
                <span>{fileError}</span>
                {hasConflict && selectedFilePath ? (
                  <ForgeButton
                    onClick={() => void loadFile(selectedFilePath, true)}
                    size="xs"
                    type="button"
                    variant="secondary"
                  >
                    {isZh ? "重新加载" : "Reload"}
                  </ForgeButton>
                ) : null}
              </div>
            ) : null}
            {saveBanner ? (
              <div
                className="loop-inline-alert tone-success"
                data-testid="workspace-file-save-success"
              >
                {saveBanner}
              </div>
            ) : null}
            {renderFileViewerBody(false)}
          </div>
        </div>
      )}

      {isExpandedModalOpen && fileContent
        ? createPortal(
            <ForgeDialog
              closeLabel={isZh ? "关闭文件预览" : "Close file viewer"}
              eyebrow={isZh ? "项目文件" : "Project file"}
              onClose={() => setIsExpandedModalOpen(false)}
              open
              size="lg"
              title={fileContent.path}
            >
              <div className="workspace-file-dialog-body">
                {renderFileViewerToolbar(true)}
                {fileError ? (
                  <div className="loop-inline-alert tone-danger workspace-file-alert">
                    <span>{fileError}</span>
                    {hasConflict && selectedFilePath ? (
                      <ForgeButton
                        onClick={() => void loadFile(selectedFilePath, true)}
                        size="xs"
                        type="button"
                        variant="secondary"
                      >
                        {isZh ? "重新加载" : "Reload"}
                      </ForgeButton>
                    ) : null}
                  </div>
                ) : null}
                {saveBanner ? (
                  <div className="loop-inline-alert tone-success">{saveBanner}</div>
                ) : null}
                {renderFileViewerBody(true)}
              </div>
            </ForgeDialog>,
            document.body
          )
        : null}
    </aside>
  );
}
