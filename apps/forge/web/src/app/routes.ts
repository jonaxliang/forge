import { getBrowserStorage } from "./preferences";

export const settingsSections = ["basic", "model", "skills", "integrations", "analytics"] as const;
export type SettingsSection = typeof settingsSections[number];

export function readSettingsSection(): SettingsSection {
  const search = typeof window === "undefined" ? "" : window.location?.search;
  const section = new URLSearchParams(search).get("section");
  return settingsSections.find(value => value === section) ?? "basic";
}

export type ActivePage =
  | "artifacts"
  | "control-room"
  | "requirements"
  | "settings"
  | "tasks"
  | "workflow-templates";

const preferredModeStorageKey = "forge:preferred-mode";

const pagePathByPage: Record<ActivePage, string> = {
  artifacts: "/artifacts",
  "control-room": "/main",
  requirements: "/requirements",
  settings: "/settings",
  tasks: "/tasks",
  "workflow-templates": "/workflow-templates"
};

export function resolvePageFromPath(pathname: string): ActivePage {
  const normalizedPath = pathname.replace(/\/+$/, "") || "/";

  if (normalizedPath === pagePathByPage.settings) {
    return "settings";
  }
  if (normalizedPath === pagePathByPage.tasks) {
    return "tasks";
  }
  if (normalizedPath === pagePathByPage.requirements) {
    return "requirements";
  }
  if (normalizedPath === pagePathByPage["workflow-templates"]) {
    return "workflow-templates";
  }
  if (normalizedPath === pagePathByPage.artifacts) {
    return "artifacts";
  }
  return "control-room";
}

export function getPathForPage(page: ActivePage) {
  return pagePathByPage[page];
}

export function readStoredPreferredMode(
  storage?: Pick<Storage, "getItem">
): "tasks" | "workflow" | null {
  try {
    const raw = storage?.getItem(preferredModeStorageKey)?.trim();
    return raw === "tasks" || raw === "workflow" ? raw : null;
  } catch {
    return null;
  }
}

export function getPageMode(page: ActivePage) {
  if (page === "settings") return null;
  return page === "tasks" ? "tasks" : "workflow";
}

export function saveStoredPreferredMode(
  storage: Pick<Storage, "setItem"> | undefined,
  page: ActivePage
) {
  const mode = getPageMode(page);
  if (!mode) {
    return;
  }

  try {
    storage?.setItem(preferredModeStorageKey, mode);
  } catch {
    // ignore restricted storage
  }

  if (typeof document !== "undefined") {
    try {
      const cookieVal = mode === "tasks" ? "tasks" : "main";
      document.cookie = `forge_last_mode=${cookieVal}; path=/; max-age=31536000; SameSite=Lax`;
    } catch {
      // ignore cookie errors in non-browser tests
    }
  }
}

export function readActivePageFromLocation(): ActivePage {
  if (typeof window === "undefined") {
    return "control-room";
  }
  const pathname = window.location?.pathname ?? "/";
  const normalized = pathname.replace(/\/+$/, "") || "/";
  if (normalized === "/" && readStoredPreferredMode(getBrowserStorage()) === "tasks") {
    return "tasks";
  }
  const resolved = resolvePageFromPath(pathname);
  saveStoredPreferredMode(getBrowserStorage(), resolved);
  return resolved;
}
