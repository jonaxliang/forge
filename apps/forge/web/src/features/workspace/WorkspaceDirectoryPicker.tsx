import { ForgeButton, ForgeSearch } from "@forge/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { userError } from "../../shared/user-error";
import { WorkspaceIcon } from "../../shared/components/WorkspaceIcon";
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
  onValidated?: (query: string, path: string | null) => void;
  onNewFolder?: (parent: string, suggestion: string) => void;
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
  onValidated,
  onNewFolder,
  onClose
}: WorkspaceDirectoryPickerProps) {
  const isZh = locale === "zh";
  const trimmedValue = value?.trim() ?? "";
  const firstLoad = useRef(true);
  const [tab, setTab] = useState<"repos" | "browse">("repos");
  const indicator = useTabIndicator();
  const [filterText, setFilterText] = useState("");
  const [discovery, setDiscovery] = useState<WorkspaceDiscoveryResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const initial = firstLoad.current;
    firstLoad.current = false;
    setLoading(true);
    setError("");
    if (!initial && isPathLikeWorkspaceQuery(trimmedValue) &&
        !discovery?.repos.some(repo => repo.path === trimmedValue)) setTab("browse");

    const timer = window.setTimeout(async () => {
      try {
        const result = await discoverWorkspaces(trimmedValue || undefined);
        if (!active) return;
        setDiscovery(result);
        if (trimmedValue) onValidated?.(trimmedValue, result.pathExists ? result.currentPath : null);
        if (!result.repos.length) setTab("browse");
        else if (initial && trimmedValue && !result.repos.some(repo => repo.path === result.requestedPath)) {
          setTab("browse");
        }
      } catch (cause) {
        if (active) setError(userError(cause, locale, isZh ? "读取本地目录失败" : "Failed to read folders"));
      } finally {
        if (active) setLoading(false);
      }
    }, initial ? 0 : 120);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [trimmedValue]);

  const repos = useMemo(() => {
    const query = filterText.trim().toLowerCase();
    return (discovery?.repos ?? []).filter(repo =>
      [repo.name, repo.path, repo.displayPath].some(text => text.toLowerCase().includes(query))
    ).sort((a, b) => Number(b.path === discovery?.requestedPath) - Number(a.path === discovery?.requestedPath));
  }, [discovery, filterText]);

  const missing = discovery?.pathExists === false;
  const suggested = discovery?.suggestedDirectories ?? [];
  const directories = discovery?.directories ?? [];
  const up = missing ? discovery?.currentPath : discovery?.parentPath;
  const current = discovery?.currentDisplayPath === "~" ? (isZh ? "个人主目录" : "Home")
    : discovery?.currentDisplayPath || discovery?.currentPath;

  function folderRow(dir: WorkspaceDirectoryEntry, showPath = false) {
    return (
      <ForgeButton variant="custom" className="workspace-picker-item" key={dir.path}
        data-testid={`workspace-dir-${dir.name}`} data-forge-hint={dir.path}
        onClick={() => onSelect(dir.path, dir.name)} type="button">
        <WorkspaceIcon name="folder" />
        <span className="workspace-picker-name">{showPath ? dir.displayPath || dir.path : dir.name}</span>
        {dir.isGitRepo && <span className="workspace-picker-meta">Git</span>}
        <WorkspaceIcon name="arrow" />
      </ForgeButton>
    );
  }

  return (
    <div className="workspace-picker-panel" data-testid="workspace-directory-picker"
      aria-label={isZh ? "本地代码仓库与目录选择" : "Local Workspace Picker"}>
      <div className="workspace-picker-toolbar">
        <div className="workspace-picker-tabs" role="tablist">
          <ForgeButton variant="custom" aria-selected={tab === "repos"}
            className={`workspace-picker-tab${tab === "repos" ? " is-active" : ""}`}
            onClick={() => setTab("repos")} role="tab" type="button">
            {isZh ? "本地 Git 仓库" : "Git Repos"}
            {!!discovery?.repos.length && <span className="workspace-picker-meta">{discovery.repos.length}</span>}
            {tab === "repos" && indicator}
          </ForgeButton>
          <ForgeButton variant="custom" aria-selected={tab === "browse"}
            className={`workspace-picker-tab${tab === "browse" ? " is-active" : ""}`}
            onClick={() => setTab("browse")} role="tab" type="button">
            {isZh ? "浏览文件夹" : "Browse Folders"}
            {tab === "browse" && indicator}
          </ForgeButton>
        </div>
        {onClose && <ForgeButton variant="ghost" size="xs" onClick={onClose} type="button">
          {isZh ? "收起" : "Close"}
        </ForgeButton>}
      </div>
      {tab === "repos" && <ForgeSearch
        aria-label={isZh ? "筛选本地仓库" : "Filter local repositories"}
        onChange={event => setFilterText(event.target.value)}
        placeholder={isZh ? "搜索仓库名称或路径" : "Search by name or path"}
        clearLabel={isZh ? "清空搜索" : "Clear search"}
        onClear={() => setFilterText("")} value={filterText} />}
      {error ? <div className="loop-inline-alert tone-danger">{error}</div>
        : loading && (!discovery || tab === "browse") ? (
          <p className="workspace-picker-empty">{isZh ? "正在读取目录…" : "Loading folders…"}</p>
        ) : tab === "repos" ? (
          <div className="workspace-picker-list" role="listbox">
            {repos.length === 0 && <p className="workspace-picker-empty">
              {isZh ? "没找到仓库，请换个关键词或浏览文件夹。" : "No repositories found. Try another search or browse folders."}
            </p>}
            {repos.map(repo => {
              const selected = repo.path === discovery?.requestedPath;
              return (
                <ForgeButton variant="custom" className="workspace-picker-item"
                  key={repo.path} role="option" aria-selected={selected} type="button"
                  data-testid={`discovered-repo-${repo.name}`} data-forge-hint={repo.path}
                  onClick={() => onSelect(repo.path, repo.name)}>
                  <WorkspaceIcon name="fork" />
                  <span className="workspace-picker-repo">
                    <strong className="workspace-picker-name">{repo.name}</strong>
                    <code className="workspace-picker-path">{repo.displayPath}</code>
                  </span>
                  {selected && <span className="workspace-picker-meta">{isZh ? "已选" : "Selected"}</span>}
                </ForgeButton>
              );
            })}
          </div>
        ) : discovery && (
          <>
            <div className="workspace-picker-location">
              {up && <ForgeButton size="xs" type="button"
                onClick={() => onSelect(up, up.split(/[\\/]/).at(-1))}>
                {isZh ? "↑ 上级" : "↑ Up"}
              </ForgeButton>}
              <code className="workspace-picker-path" data-forge-hint={discovery.currentPath}>{current}</code>
              {onNewFolder && <ForgeButton type="button" size="xs" variant="ghost"
                onClick={() => onNewFolder(discovery.currentPath, missing ? discovery.matchQuery?.split("/")[0] ?? "" : "")}>
                <WorkspaceIcon name="plus" />{isZh ? "新建文件夹" : "New folder"}
              </ForgeButton>}
              {!trimmedValue && <ForgeButton size="xs" type="button"
                onClick={() => onSelect(discovery.currentPath, discovery.currentPath.split(/[\\/]/).at(-1))}>
                {isZh ? "使用此目录" : "Use folder"}
              </ForgeButton>}
            </div>
            <div className="workspace-picker-list" key={discovery.currentPath}>
              {suggested.length > 0 && <div className="workspace-picker-caption">
                {isZh ? "你可能在找" : "Suggested folders"}
              </div>}
              {suggested.map(dir => folderRow(dir, true))}
              {directories.map(dir => folderRow(dir))}
              {!suggested.length && !directories.length && <p className="workspace-picker-empty">
                {missing ? (isZh ? "返回上级目录查看其他文件夹。" : "Go up to browse other folders.")
                  : (isZh ? "没有子文件夹" : "No subfolders")}
              </p>}
            </div>
          </>
        )}
    </div>
  );
}
