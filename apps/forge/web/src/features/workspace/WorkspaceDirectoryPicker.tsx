import { ForgeButton, ForgeSearch } from "@forge/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { userError } from "../../shared/user-error";
import { useTabIndicator } from "../../shared/components/Motion";
import {
  discoverWorkspaces,
  type WorkspaceDirectoryEntry,
  type WorkspaceDiscoveryResult
} from "@forge/sdk";

export type WorkspaceDirectoryPickerProps = {
  locale: "zh" | "en";
  value?: string;
  onSelect: (workspacePath: string, repoName?: string) => void;
  onNavigate?: (workspacePath: string) => void;
  onClose?: () => void;
};

export function isPathLikeWorkspaceQuery(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) {
    return false;
  }
  return (
    trimmed.startsWith("/") ||
    trimmed.startsWith("~") ||
    trimmed.startsWith(".") ||
    /^[a-zA-Z]:/.test(trimmed) ||
    trimmed.includes("/") ||
    trimmed.includes("\\")
  );
}

export function WorkspaceDirectoryPicker({
  locale,
  value,
  onSelect,
  onNavigate,
  onClose
}: WorkspaceDirectoryPickerProps) {
  const isZh = locale === "zh";
  const trimmedValue = value?.trim() ?? "";
  const initialValueRef = useRef(trimmedValue);
  const mountedRef = useRef(false);
  const lastNavigatedPathRef = useRef<string | null>(null);
  const requestSeqRef = useRef(0);

  const [hasEditedState, setHasEditedState] = useState(false);
  const [tab, setTab] = useState<"repos" | "browse">("repos");
  const indicator = useTabIndicator();
  const [filterText, setFilterText] = useState("");
  const [discovery, setDiscovery] = useState<WorkspaceDiscoveryResult | null>(
    null
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isActivelyFiltering =
    hasEditedState || trimmedValue !== initialValueRef.current;

  const loadDiscovery = (
    browsePath?: string,
    options: { isInitial?: boolean; queryHint?: string } = {}
  ) => {
    const reqId = ++requestSeqRef.current;
    setLoading(true);
    setError(null);
    void discoverWorkspaces(browsePath)
      .then((res) => {
        if (reqId !== requestSeqRef.current) {
          return;
        }
        setDiscovery(res);
        if (res.repos.length === 0) {
          setTab("browse");
          return;
        }
        if (options.isInitial) {
          if (
            browsePath &&
            isPathLikeWorkspaceQuery(browsePath) &&
            !res.repos.some(
              (repo) =>
                repo.path === browsePath ||
                repo.displayPath === browsePath ||
                (res.requestedPath ? repo.path === res.requestedPath : false)
            )
          ) {
            setTab("browse");
          }
          return;
        }
        if (options.queryHint && !isPathLikeWorkspaceQuery(options.queryHint)) {
          const lower = options.queryHint.toLowerCase();
          const hasRepoMatch = res.repos.some(
            (repo) =>
              repo.name.toLowerCase().includes(lower) ||
              repo.displayPath.toLowerCase().includes(lower) ||
              repo.path.toLowerCase().includes(lower)
          );
          if (
            !hasRepoMatch &&
            (res.pathExists ||
              res.directories.length > 0 ||
              (res.suggestedDirectories?.length ?? 0) > 0)
          ) {
            setTab("browse");
          }
        }
      })
      .catch((err) => {
        if (reqId !== requestSeqRef.current) {
          return;
        }
        setError(
          userError(err, locale, isZh ? "读取本地目录失败" : "Failed to scan local directories")
        );
      })
      .finally(() => {
        if (reqId === requestSeqRef.current) {
          setLoading(false);
        }
      });
  };

  const navigateToDirectory = (targetPath: string) => {
    lastNavigatedPathRef.current = targetPath;
    setTab("browse");
    onNavigate?.(targetPath);
    loadDiscovery(targetPath);
  };

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      loadDiscovery(trimmedValue || undefined, { isInitial: true });
      return;
    }

    if (lastNavigatedPathRef.current === trimmedValue) {
      lastNavigatedPathRef.current = null;
      return;
    }

    if (!trimmedValue) {
      initialValueRef.current = "";
      setHasEditedState(false);
      if ((discovery?.repos.length ?? 0) > 0) {
        setTab("repos");
      }
      const timer = window.setTimeout(() => {
        loadDiscovery(undefined);
      }, 100);
      return () => window.clearTimeout(timer);
    }

    setHasEditedState(true);
    const pathLike = isPathLikeWorkspaceQuery(trimmedValue);
    if (pathLike) {
      setTab("browse");
    } else if ((discovery?.repos.length ?? 0) > 0) {
      setTab("repos");
    }

    const timer = window.setTimeout(() => {
      loadDiscovery(trimmedValue, { queryHint: trimmedValue });
    }, 120);

    return () => window.clearTimeout(timer);
  }, [trimmedValue]);

  const activeRepoQuery = useMemo(() => {
    const manual = filterText.trim();
    if (manual) {
      return manual;
    }
    if (isActivelyFiltering && trimmedValue) {
      return trimmedValue;
    }
    return "";
  }, [filterText, isActivelyFiltering, trimmedValue]);

  const filteredRepos = useMemo(() => {
    const repos = discovery?.repos ?? [];
    const query = activeRepoQuery.toLowerCase().replace(/[\\/]+$/, "");
    const resolvedReq =
      isActivelyFiltering &&
      discovery?.requestedPath &&
      isPathLikeWorkspaceQuery(trimmedValue)
        ? discovery.requestedPath.toLowerCase().replace(/[\\/]+$/, "")
        : "";

    const matched = !query
      ? repos
      : repos.filter((repo) => {
          const lowerName = repo.name.toLowerCase();
          const lowerDisplay = repo.displayPath.toLowerCase();
          const lowerPath = repo.path.toLowerCase();
          return (
            lowerName.includes(query) ||
            lowerDisplay.includes(query) ||
            lowerPath.includes(query) ||
            (resolvedReq ? lowerPath.includes(resolvedReq) : false)
          );
        });

    if (!trimmedValue) {
      return matched;
    }
    return [...matched].sort((a, b) => {
      const aCurrent =
        a.path === trimmedValue || a.displayPath === trimmedValue ? 1 : 0;
      const bCurrent =
        b.path === trimmedValue || b.displayPath === trimmedValue ? 1 : 0;
      return bCurrent - aCurrent;
    });
  }, [
    activeRepoQuery,
    discovery?.repos,
    discovery?.requestedPath,
    isActivelyFiltering,
    trimmedValue
  ]);

  const totalRepoCount = discovery?.repos.length ?? 0;
  const repoCountLabel =
    activeRepoQuery && discovery
      ? `${filteredRepos.length}/${totalRepoCount}`
      : `${totalRepoCount}`;

  const currentFolderName = useMemo(() => {
    const current = discovery?.currentPath ?? "";
    const parts = current.split(/[\\/]/).filter(Boolean);
    return parts.at(-1) ?? current;
  }, [discovery?.currentPath]);

  const pathExists = discovery?.pathExists !== false;
  const suggestedDirectories = discovery?.suggestedDirectories ?? [];

  const renderDirectoryRow = (
    dir: WorkspaceDirectoryEntry,
    showFullDisplay = false
  ) => (
    <div
      className="workspace-picker-dir-row"
      data-testid={`workspace-dir-${dir.name}`}
      key={dir.path}
    >
      <ForgeButton variant="custom"
        className="workspace-picker-dir-open"
        onClick={() => navigateToDirectory(dir.path)}
        type="button"
      >
        <span aria-hidden="true">📁</span>
        <span>{dir.name}</span>
        {showFullDisplay || dir.displayPath ? (
          <code className="workspace-picker-repo-path">
            {dir.displayPath ?? dir.path}
          </code>
        ) : null}
        {dir.isGitRepo ? <span className="git-branch-pill">Git</span> : null}
      </ForgeButton>
      <ForgeButton variant="custom"
        className="button-secondary git-mini-btn"
        onClick={() => onSelect(dir.path, dir.name)}
        type="button"
      >
        {isZh ? "选用" : "Select"}
      </ForgeButton>
    </div>
  );

  return (
    <div
      aria-label={isZh ? "本地代码仓库与目录选择" : "Local Workspace Picker"}
      className="workspace-picker-panel"
      data-testid="workspace-directory-picker"
    >
      <div className="workspace-picker-toolbar">
        <div className="workspace-picker-tabs" role="tablist">
          <ForgeButton variant="custom"
            aria-selected={tab === "repos"}
            className={`workspace-picker-tab${tab === "repos" ? " is-active" : ""}`}
            onClick={() => setTab("repos")}
            role="tab"
            type="button"
          >
            {isZh
              ? `本地 Git 仓库 (${repoCountLabel})`
              : `Git Repos (${repoCountLabel})`}
            {tab === "repos" && indicator}
          </ForgeButton>
          <ForgeButton variant="custom"
            aria-selected={tab === "browse"}
            className={`workspace-picker-tab${tab === "browse" ? " is-active" : ""}`}
            onClick={() => setTab("browse")}
            role="tab"
            type="button"
          >
            {isZh ? "浏览文件夹" : "Browse Folders"}
            {tab === "browse" && indicator}
          </ForgeButton>
        </div>

        <div className="workspace-picker-toolbar-right">
          {loading && discovery ? (
            <span className="workspace-picker-status-hint">
              {isZh ? "匹配中…" : "Matching…"}
            </span>
          ) : null}
          {tab === "repos" ? (
            <ForgeSearch
              aria-label={isZh ? "筛选本地仓库" : "Filter local repositories"}
              className="workspace-picker-search"
              onChange={(event) => setFilterText(event.target.value)}
              placeholder={isZh ? "搜索 ~/Codes 仓库…" : "Filter repos…"}
              clearLabel={isZh ? "清空搜索" : "Clear search"}
              onClear={() => setFilterText("")}
              value={filterText}
            />
          ) : null}
          {onClose ? (
            <ForgeButton variant="custom"
              className="button-secondary git-mini-btn"
              onClick={onClose}
              type="button"
            >
              {isZh ? "收起" : "Close"}
            </ForgeButton>
          ) : null}
        </div>
      </div>

      {error ? (
        <div className="loop-inline-alert tone-danger">{error}</div>
      ) : null}

      {tab === "repos" ? (
        <div className="workspace-picker-list" role="listbox">
          {loading && !discovery ? (
            <p className="workspace-picker-empty">
              {isZh ? "正在扫描本机代码仓库…" : "Scanning local repositories…"}
            </p>
          ) : filteredRepos.length === 0 ? (
            <p className="workspace-picker-empty">
              {isZh
                ? "未找到匹配的 Git 仓库，可切换到「浏览文件夹」手动选择目录。"
                : "No matching Git repositories found. Switch to Browse Folders."}
            </p>
          ) : (
            filteredRepos.map((repo) => {
              const isCurrent =
                trimmedValue === repo.path || trimmedValue === repo.displayPath;
              return (
                <ForgeButton variant="custom"
                  aria-selected={isCurrent}
                  className={`workspace-picker-item${isCurrent ? " is-selected" : ""}`}
                  data-testid={`discovered-repo-${repo.name}`}
                  key={repo.path}
                  onClick={() => onSelect(repo.path, repo.name)}
                  role="option"
                  type="button"
                >
                  <span className="workspace-picker-item-main">
                    <strong className="workspace-picker-repo-name">
                      {repo.name}
                    </strong>
                    <code className="workspace-picker-repo-path">
                      {repo.displayPath}
                    </code>
                  </span>
                  <span className="workspace-picker-pick-tag">
                    {isCurrent
                      ? isZh
                        ? "当前目录"
                        : "Current"
                      : isZh
                        ? "选用"
                        : "Select"}
                  </span>
                </ForgeButton>
              );
            })
          )}
        </div>
      ) : (
        <div className="workspace-picker-browser">
          <div className="workspace-picker-crumb-bar">
            <div className="workspace-picker-crumb-left">
              {discovery?.parentPath ? (
                <ForgeButton variant="custom"
                  className="button-secondary git-mini-btn"
                  disabled={loading}
                  onClick={() => navigateToDirectory(discovery.parentPath!)}
                  type="button"
                >
                  {isZh ? "↑ 上级" : "↑ Up"}
                </ForgeButton>
              ) : null}
              <code className="workspace-picker-current-path">
                {discovery?.currentPath ?? (isZh ? "加载中…" : "Loading…")}
              </code>
              {pathExists && discovery?.isGitRepo ? (
                <span className="git-branch-pill">Git</span>
              ) : null}
              {discovery?.matchQuery ? (
                <span className="workspace-picker-match-pill">
                  {isZh
                    ? `匹配 "${discovery.matchQuery}" (${discovery.directories.length})`
                    : `Match "${discovery.matchQuery}" (${discovery.directories.length})`}
                </span>
              ) : null}
            </div>
            {discovery?.currentPath && pathExists ? (
              <ForgeButton variant="secondary" size="xs"
                data-testid="workspace-use-current-folder"
                onClick={() =>
                  onSelect(
                    discovery.currentPath,
                    currentFolderName || undefined
                  )
                }
                type="button"
              >
                {isZh ? "选用此目录" : "Use folder"}
              </ForgeButton>
            ) : null}
          </div>

          <div className="workspace-picker-list">
            {(discovery?.directories ?? []).length > 0 ? (
              (discovery?.directories ?? []).map((dir) =>
                renderDirectoryRow(dir)
              )
            ) : !pathExists ? (
              <>
                <p className="workspace-picker-empty">
                  {isZh
                    ? `未找到匹配目录：${discovery?.requestedDisplayPath || discovery?.requestedPath || trimmedValue}`
                    : `No matching directory for ${discovery?.requestedDisplayPath || discovery?.requestedPath || trimmedValue}`}
                </p>
                {suggestedDirectories.length > 0 ? (
                  <>
                    <div className="workspace-picker-section-caption">
                      {isZh ? "相近可用目录" : "Suggested directories"}
                    </div>
                    {suggestedDirectories.map((dir) =>
                      renderDirectoryRow(dir, true)
                    )}
                  </>
                ) : null}
              </>
            ) : (
              <p className="workspace-picker-empty">
                {isActivelyFiltering && trimmedValue
                  ? isZh
                    ? "该目录已匹配（暂无子文件夹），可点击右上角「选用此目录」或直接保存。"
                    : "Directory matched (no subdirectories). Click “Use folder” or Save."
                  : isZh
                    ? "当前目录下没有子文件夹。"
                    : "No subdirectories."}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
