import { existsSync, readdirSync, statSync, type Dirent } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";

const SKIPPED_SCAN_DIRS = new Set([
  ".git",
  ".hg",
  ".svn",
  ".forge",
  ".next",
  ".nuxt",
  ".turbo",
  ".cache",
  ".venv",
  "venv",
  "node_modules",
  "dist",
  "build",
  "out",
  "target",
  "vendor",
  "coverage"
]);
const DEFAULT_WORKSPACE_SCAN_ROOTS = [
  "Codes",
  "Code",
  "Projects",
  "Developer",
  "workspace",
  "workspaces",
  "repos",
  "src",
  "github"
];

export type DiscoveredWorkspaceRepo = {
  name: string;
  path: string;
  displayPath: string;
};

export type WorkspaceDirectoryEntry = {
  name: string;
  path: string;
  displayPath?: string;
  isGitRepo: boolean;
};

export type WorkspaceDiscoveryResult = {
  currentPath: string;
  currentDisplayPath?: string;
  parentPath: string | null;
  isGitRepo: boolean;
  directories: WorkspaceDirectoryEntry[];
  repos: DiscoveredWorkspaceRepo[];
  requestedPath?: string | null;
  requestedDisplayPath?: string | null;
  pathExists?: boolean;
  matchQuery?: string | null;
  suggestedDirectories?: WorkspaceDirectoryEntry[];
};

function isDirectoryGitRepo(dirPath: string): boolean {
  try {
    return existsSync(join(dirPath, ".git"));
  } catch {
    return false;
  }
}

function isExistingDirectory(dirPath: string): boolean {
  try {
    return existsSync(dirPath) && statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

function isEntryDirectory(parentDir: string, entry: Dirent): boolean {
  if (entry.isDirectory()) {
    return true;
  }
  if (entry.isSymbolicLink()) {
    return isExistingDirectory(join(parentDir, entry.name));
  }
  return false;
}

function expandHomePath(rawPath: string, home: string): string {
  const trimmed = rawPath.trim();
  if (trimmed === "~") {
    return home;
  }
  if (trimmed.startsWith("~/") || trimmed.startsWith("~\\")) {
    return join(home, trimmed.slice(2));
  }
  return trimmed;
}

export function normalizeWorkspacePathInput(
  rawPath: string | null | undefined,
  home = homedir()
): string | null {
  const trimmed = rawPath?.trim();
  if (!trimmed) {
    return null;
  }
  const expanded = expandHomePath(trimmed, resolve(home));
  if (isAbsolute(expanded)) {
    return resolve(expanded);
  }
  return trimmed;
}

function formatDisplayPath(fullPath: string, home: string): string {
  if (fullPath === home) {
    return "~";
  }
  const rel = relative(home, fullPath);
  if (rel && !rel.startsWith("..") && !isAbsolute(rel)) {
    return `~/${rel.replaceAll("\\", "/")}`;
  }
  return fullPath;
}

function listMatchingDirectories(
  baseDir: string,
  home: string,
  matchQuery: string | null
): WorkspaceDirectoryEntry[] {
  const lowerQuery = matchQuery?.toLowerCase() ?? null;
  if (lowerQuery && /[\\/]/.test(lowerQuery)) {
    return [];
  }
  const allowHidden = Boolean(lowerQuery && lowerQuery.startsWith("."));
  const directories: WorkspaceDirectoryEntry[] = [];

  try {
    const entries = readdirSync(baseDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!isEntryDirectory(baseDir, entry)) {
        continue;
      }
      if (!allowHidden && entry.name.startsWith(".")) {
        continue;
      }
      const lowerName = entry.name.toLowerCase();
      if (SKIPPED_SCAN_DIRS.has(entry.name)) {
        if (!lowerQuery || !lowerName.startsWith(lowerQuery)) {
          continue;
        }
      }
      if (lowerQuery) {
        if (lowerQuery.length === 1) {
          if (!lowerName.startsWith(lowerQuery)) {
            continue;
          }
        } else if (!lowerName.includes(lowerQuery)) {
          continue;
        }
      }
      const childPath = join(baseDir, entry.name);
      directories.push({
        displayPath: formatDisplayPath(childPath, home),
        isGitRepo: isDirectoryGitRepo(childPath),
        name: entry.name,
        path: childPath
      });
    }
  } catch {
    // ignore unreadable folder
  }

  directories.sort((left, right) => {
    if (lowerQuery) {
      const leftLower = left.name.toLowerCase();
      const rightLower = right.name.toLowerCase();
      const leftExact = leftLower === lowerQuery ? 1 : 0;
      const rightExact = rightLower === lowerQuery ? 1 : 0;
      if (leftExact !== rightExact) {
        return rightExact - leftExact;
      }
      const leftPrefix = leftLower.startsWith(lowerQuery) ? 1 : 0;
      const rightPrefix = rightLower.startsWith(lowerQuery) ? 1 : 0;
      if (leftPrefix !== rightPrefix) {
        return rightPrefix - leftPrefix;
      }
    }
    if (left.isGitRepo !== right.isGitRepo) {
      return left.isGitRepo ? -1 : 1;
    }
    return left.name.localeCompare(right.name);
  });

  return directories;
}

export function discoverLocalWorkspaces(
  options: {
    browsePath?: string | null;
    homeDir?: string;
    extraRoots?: string[];
    maxRepos?: number;
  } = {}
): WorkspaceDiscoveryResult {
  const home = resolve(options.homeDir?.trim() || homedir());
  const maxRepos = Math.max(1, options.maxRepos ?? 300);
  const candidateRoots = [
    ...(options.extraRoots ?? []).map((entry) => resolve(expandHomePath(entry, home))),
    ...DEFAULT_WORKSPACE_SCAN_ROOTS.map((folder) => join(home, folder))
  ].filter((dirPath, idx, list) => {
    if (list.indexOf(dirPath) !== idx) return false;
    return isExistingDirectory(dirPath);
  });

  const repos: DiscoveredWorkspaceRepo[] = [];
  const seenRepos = new Set<string>();

  const pushRepo = (repoPath: string) => {
    const normalized = resolve(repoPath);
    if (seenRepos.has(normalized) || repos.length >= maxRepos) {
      return;
    }
    seenRepos.add(normalized);
    repos.push({
      displayPath: formatDisplayPath(normalized, home),
      name: basename(normalized) || normalized,
      path: normalized
    });
  };

  try {
    const cwd = resolve(process.cwd());
    if (isDirectoryGitRepo(cwd)) {
      pushRepo(cwd);
    }
  } catch {
    // ignore cwd errors
  }

  const scanRecursive = (dirPath: string, depth: number) => {
    if (repos.length >= maxRepos || depth > 3) {
      return;
    }
    if (isDirectoryGitRepo(dirPath)) {
      pushRepo(dirPath);
      return;
    }
    if (depth === 3) {
      return;
    }
    let entries;
    try {
      entries = readdirSync(dirPath, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (repos.length >= maxRepos) break;
      if (!isEntryDirectory(dirPath, entry)) continue;
      if (entry.name.startsWith(".") || SKIPPED_SCAN_DIRS.has(entry.name)) {
        continue;
      }
      scanRecursive(join(dirPath, entry.name), depth + 1);
    }
  };

  for (const rootDir of candidateRoots) {
    if (repos.length >= maxRepos) break;
    scanRecursive(rootDir, 0);
  }

  let resolvedBrowsePath = candidateRoots[0] ?? home;
  let requestedPath: string | null = null;
  let requestedDisplayPath: string | null = null;
  let pathExists = true;
  let matchQuery: string | null = null;
  const rawBrowse = options.browsePath?.trim() ?? "";

  if (rawBrowse) {
    const expanded = expandHomePath(rawBrowse, home);
    const requested = isAbsolute(expanded)
      ? resolve(expanded)
      : resolve(home, expanded);
    requestedPath = requested;
    requestedDisplayPath = formatDisplayPath(requested, home);

    if (isExistingDirectory(requested)) {
      resolvedBrowsePath = requested;
      pathExists = true;
    } else {
      pathExists = false;
      let cursor = dirname(requested);
      let foundAncestor: string | null = null;
      while (cursor) {
        if (isExistingDirectory(cursor)) {
          foundAncestor = cursor;
          break;
        }
        const next = dirname(cursor);
        if (!next || next === cursor) {
          break;
        }
        cursor = next;
      }

      resolvedBrowsePath = foundAncestor ?? candidateRoots[0] ?? home;
      if (foundAncestor) {
        const relMissing = relative(foundAncestor, requested);
        const segments = relMissing.split(/[\\/]/).filter(Boolean);
        matchQuery =
          segments.length > 0 ? segments.join("/") : basename(requested) || null;
      } else {
        matchQuery = basename(requested) || rawBrowse;
      }
    }

    const homeParent = dirname(home);
    if (
      resolvedBrowsePath !== "/" &&
      resolvedBrowsePath !== home &&
      resolvedBrowsePath !== homeParent
    ) {
      scanRecursive(resolvedBrowsePath, 1);
    }
  }

  const parentCandidate = dirname(resolvedBrowsePath);
  const parentPath =
    parentCandidate && parentCandidate !== resolvedBrowsePath
      ? parentCandidate
      : null;

  const directories = listMatchingDirectories(
    resolvedBrowsePath,
    home,
    matchQuery
  );

  const suggestedDirectories: WorkspaceDirectoryEntry[] = [];
  if (!pathExists && directories.length === 0) {
    const seenSuggested = new Set<string>();
    const pushSuggested = (entry: WorkspaceDirectoryEntry) => {
      const normalized = resolve(entry.path);
      if (seenSuggested.has(normalized)) {
        return;
      }
      seenSuggested.add(normalized);
      suggestedDirectories.push(entry);
    };

    if (rawBrowse.startsWith("~/") || rawBrowse.startsWith("~\\")) {
      const rootAlt = resolve(`/${rawBrowse.slice(2)}`);
      if (isExistingDirectory(rootAlt)) {
        pushSuggested({
          displayPath: formatDisplayPath(rootAlt, home),
          isGitRepo: isDirectoryGitRepo(rootAlt),
          name: basename(rootAlt) || rootAlt,
          path: rootAlt
        });
      } else {
        const rootAltParent = dirname(rootAlt);
        const rootAltBase = basename(rootAlt);
        if (rootAltBase.length >= 2 && isExistingDirectory(rootAltParent)) {
          for (const altMatch of listMatchingDirectories(
            rootAltParent,
            home,
            rootAltBase
          ).slice(0, 4)) {
            pushSuggested(altMatch);
          }
        }
      }
    }

    const queryForRepos = (matchQuery ?? rawBrowse).toLowerCase();
    if (queryForRepos.length >= 2 && !/[\\/]/.test(queryForRepos)) {
      for (const repo of repos) {
        if (suggestedDirectories.length >= 6) {
          break;
        }
        if (
          repo.name.toLowerCase().includes(queryForRepos) ||
          repo.displayPath.toLowerCase().includes(queryForRepos)
        ) {
          pushSuggested({
            displayPath: repo.displayPath,
            isGitRepo: true,
            name: repo.name,
            path: repo.path
          });
        }
      }
    }
  }

  return {
    currentDisplayPath: formatDisplayPath(resolvedBrowsePath, home),
    currentPath: resolvedBrowsePath,
    directories: directories.slice(0, 120),
    isGitRepo: isDirectoryGitRepo(resolvedBrowsePath),
    matchQuery,
    parentPath,
    pathExists,
    repos,
    requestedDisplayPath,
    requestedPath,
    suggestedDirectories
  };
}
