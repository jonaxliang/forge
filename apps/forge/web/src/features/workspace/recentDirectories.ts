const key = "forge:recent-workspace-directories";

export function recentDirectories(): string[] {
  try {
    const paths: unknown = JSON.parse(window.localStorage.getItem(key) ?? "[]");
    return Array.isArray(paths) ? paths.filter(path => typeof path === "string" && path.trim()).slice(0, 5) : [];
  } catch {
    return [];
  }
}

export function rememberDirectory(path: string | null | undefined) {
  if (!path) return;
  try {
    const paths = [path, ...recentDirectories().filter(item => item !== path)];
    window.localStorage.setItem(key, JSON.stringify(paths.slice(0, 5)));
  } catch {
    // Saving a project still works when browser storage is disabled.
  }
}

export function clearRecentDirectories() {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Storage may be unavailable in private browsing.
  }
}
