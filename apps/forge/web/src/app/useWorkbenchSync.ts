import {
  getExecutionSettings,
  listAttentionInbox,
  listLocalCliQuotas,
  listLocalClis,
  type LocalCliPresetId,
  listProjects,
  listSkills,
  listWorkflowFiles,
  type ExecutionSettings,
  type Project
} from "@forge/sdk";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { saveStoredLocale, type Locale } from "../i18n";
import { type ActivePage, type SettingsSection, getPathForPage, saveStoredPreferredMode, readActivePageFromLocation, readSettingsSection } from "./routes";
import { getBrowserStorage, readStoredProjectId, saveStoredProjectId } from "./preferences";
import { isTaskWorkflowTemplate } from "../features/workflows/templates";
import { getExecutorOptionValue } from "../features/settings/executors";
import type { WorkbenchState, WorkflowTemplateDialog } from "./useWorkbenchState";

export function useWorkbenchSync(
  {
    navigation: { setActivePage, setActiveSettingsSection, setActiveWorkbenchAction, setLocale },
    templates: { setActiveWorkflowTemplateDialog, setSelectedPreviewWorkflowId, setWorkflowFiles },
    projects: {
      selectedProjectId, setSelectedProjectId, projects, setProjects, setProjectsLoaded,
      setEditedProjectName, setProjectStatus
    },
    settings: {
      setSkills, executionSettings, setExecutionSettings, setDefaultExecutorType, localClis, setLocalClis,
      setIsDetectingLocalClis, setLocalCliQuotas, setRefreshingLocalCliQuotas,
      setDefaultLocalCliPreset, setSettingsStatus
    },
    planning: {
      requirements, refreshPlanning, setSelectedRequirementWorkflowId,
      setSelectedDecompositionExecutorValue
    },
    board: { tasks, refreshTasks, setAttentionInboxItems, workspaceVersion, reconnectVersion }
  }: Pick<WorkbenchState, "navigation" | "templates" | "projects" | "settings" | "planning" | "board">
) {
  const [cliScanFailed, setCliScanFailed] = useState(false);
  const scanId = useRef(0);
  async function refreshLocalClis(presetId?: LocalCliPresetId, refresh = true) {
    const id = ++scanId.current;
    setCliScanFailed(false);
    setIsDetectingLocalClis(true);
    try {
      const detected = await listLocalClis("", { includeVersion: false, presetId });
      if (id !== scanId.current) return;
      const update = (rows: typeof detected) => setLocalClis(current => {
        if (!presetId) return rows;
        if (!current.some(cli => cli.id === presetId)) return [...current, ...rows];
        return current.map(cli => rows.find(row => row.id === cli.id) ?? cli);
      });
      update(detected);
      if (presetId && !detected.some(cli => cli.installed)) return;
      if (!presetId) {
        setDefaultLocalCliPreset(current => current ||
          detected.find(cli => cli.id !== "custom" && cli.installed)?.id || "claude");
      }
      if (detected.some(cli => cli.installed && cli.id !== "custom")) {
        const versions = await listLocalClis("", { presetId, refresh });
        if (id === scanId.current) update(versions);
      }
    } catch {
      if (id === scanId.current) setCliScanFailed(true);
    } finally {
      if (id === scanId.current) setIsDetectingLocalClis(false);
    }
  }

  const inboxRequest = useRef(0);
  const inboxProject = useRef(selectedProjectId);
  const inboxTimer = useRef<number | undefined>(undefined);
  async function refreshAttentionInbox() {
    window.clearTimeout(inboxTimer.current);
    inboxTimer.current = undefined;
    const request = ++inboxRequest.current;
    try {
      const items = await listAttentionInbox(inboxProject.current || null);
      if (request === inboxRequest.current) setAttentionInboxItems(items);
    } catch {
      // Ignore transient inbox errors in offline tests
    }
  }

  async function refreshWorkspaceAfterIntegration() {
    try {
      await Promise.all([refreshPlanning(), refreshTasks()]);
    } catch {
      // ignore
    }
  }

  const quotaPresets = useMemo(() => {
    const configs = executionSettings?.modelConfigs ?? [];
    const active = new Set<LocalCliPresetId>();
    for (const item of configs) {
      if (item.kind !== "local-cli" || !item.localCliPreset) continue;
      if (item.localCliPreset !== "codex" && item.localCliPreset !== "agy") continue;
      if (localClis.length === 0 || localClis.some(cli => cli.id === item.localCliPreset && cli.installed)) {
        active.add(item.localCliPreset as LocalCliPresetId);
      }
    }
    return [...active].sort();
  }, [executionSettings?.modelConfigs, localClis]);
  const quotaPresetsKey = quotaPresets.join(",");
  const quotaRequestId = useRef(0);

  const refreshLocalCliQuotas = useCallback(async (refresh = true) => {
    const presets = quotaPresetsKey ? (quotaPresetsKey.split(",") as LocalCliPresetId[]) : [];
    if (!presets.length) return;
    const req = ++quotaRequestId.current;
    setRefreshingLocalCliQuotas(true);
    try {
      await Promise.all(
        presets.map(async (presetId) => {
          try {
            const next = await listLocalCliQuotas("", { presetId, refresh });
            if (req !== quotaRequestId.current) return;
            setLocalCliQuotas((current) => {
              const updated = { ...current };
              if (next[presetId]) updated[presetId] = next[presetId];
              else delete updated[presetId];
              return updated;
            });
          } catch {
            // Quota lookup is optional; keep silent in offline or unsupported environments.
          }
        })
      );
    } finally {
      if (req === quotaRequestId.current) {
        setRefreshingLocalCliQuotas(false);
      }
    }
  }, [quotaPresetsKey, setLocalCliQuotas, setRefreshingLocalCliQuotas]);

  useEffect(() => {
    if (!quotaPresetsKey) return;
    void refreshLocalCliQuotas(false);
    return () => { quotaRequestId.current++; };
  }, [quotaPresetsKey, refreshLocalCliQuotas]);

  useEffect(() => {
    void refreshLocalClis(undefined, false);
    return () => { scanId.current++; };
  }, []);

  useEffect(() => {
    if (!workspaceVersion && !reconnectVersion) return;
    let active = true;
    const timer = setTimeout(() => {
      void listProjects().then(next => {
        if (!active) return;
        setProjects(current => JSON.stringify(current) === JSON.stringify(next) ? current : next);
        setSelectedProjectId(current => next.some(p => p.id === current) ? current : next[0]?.id ?? "");
      }).catch(() => {});
      void getExecutionSettings().then(next => { if (active) setExecutionSettings(next); }).catch(() => {});
      void listWorkflowFiles("", selectedProjectId).then(next => { if (active) setWorkflowFiles(next); }).catch(() => {});
      void listSkills(selectedProjectId).then(next => { if (active) setSkills(next); }).catch(() => {});
      void refreshPlanning().catch(() => {});
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [workspaceVersion, reconnectVersion, selectedProjectId]);

  useEffect(() => {
    inboxProject.current = selectedProjectId;
    setAttentionInboxItems([]);
    return () => {
      inboxRequest.current++;
      window.clearTimeout(inboxTimer.current);
      inboxTimer.current = undefined;
    };
  }, [selectedProjectId]);

  useEffect(() => {
    if (inboxTimer.current === undefined) {
      inboxTimer.current = window.setTimeout(() => void refreshAttentionInbox(), 100);
    }
  }, [selectedProjectId, tasks, requirements]);

  useEffect(() => {
    let cancelled = false;

    listWorkflowFiles("", selectedProjectId)
      .then((nextWorkflowFiles) => {
        if (!cancelled) {
          setWorkflowFiles(nextWorkflowFiles);
          setSelectedRequirementWorkflowId(nextWorkflowFiles[0]?.id ?? "");
          setSelectedPreviewWorkflowId((currentWorkflowFileId) =>
            nextWorkflowFiles.some(
              (workflowFile) =>
                workflowFile.id === currentWorkflowFileId &&
                isTaskWorkflowTemplate(workflowFile)
            )
              ? currentWorkflowFileId
              : ""
          );
        }
      })
      .catch(() => {
        if (!cancelled) {
          setWorkflowFiles([]);
          setSelectedRequirementWorkflowId("");
          setSelectedPreviewWorkflowId("");
        }
      });

    getExecutionSettings()
      .then((nextExecutionSettings) => {
        if (!cancelled) {
          setExecutionSettings(nextExecutionSettings);
          const nextSelectedProject =
            projects.find((project) => project.id === selectedProjectId) ??
            projects[0];
          setDefaultExecutorType(
            nextSelectedProject?.defaultExecutorType ??
              nextExecutionSettings.defaultExecutorType
          );
          setSelectedDecompositionExecutorValue(
            getExecutorOptionValue(
              nextSelectedProject?.defaultExecutorType ??
                nextExecutionSettings.defaultExecutorType,
              nextSelectedProject?.defaultLocalCliPreset ??
                nextExecutionSettings.defaultLocalCliPreset ??
                null
            )
          );
          if (nextExecutionSettings.defaultLocalCliPreset) {
            setDefaultLocalCliPreset(nextExecutionSettings.defaultLocalCliPreset);
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setExecutionSettings((currentSettings) =>
            currentSettings ?? {
              defaultExecutorType: "model-api",
              defaultModelConfigId: "",
              modelBaseUrl: "",
              modelConfigs: [],
              modelConfigured: false,
              modelName: "",
              modelProvider: "openai-compatible",
              updatedAt: ""
            }
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedProjectId]);

  const projectName = projects.find(item => item.id === selectedProjectId)?.name;
  useEffect(() => {
    setEditedProjectName(projectName ?? "");
  }, [selectedProjectId, projectName]);

  useEffect(() => {
    const project = projects.find((item) => item.id === selectedProjectId);
    setDefaultExecutorType(project?.defaultExecutorType ?? "model-api");
    setSelectedDecompositionExecutorValue(
      getExecutorOptionValue(
        project?.defaultExecutorType ?? "model-api",
        project?.defaultLocalCliPreset ?? null
      )
    );
  }, [projects, selectedProjectId]);

  const selectedProjectWorkspacePath =
    projects.find((project) => project.id === selectedProjectId)?.workspacePath ?? "";

  useEffect(() => {
    let cancelled = false;

    setSkills([]);
    setSettingsStatus({ kind: "status", key: "settingsIdle" });
    listSkills(selectedProjectId)
      .then((nextSkills) => {
        if (!cancelled) {
          setSkills(nextSkills);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSettingsStatus({ kind: "status", key: "skillListUnavailable" });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedProjectId, selectedProjectWorkspacePath]);

  useEffect(() => {
    let cancelled = false;

    listProjects()
      .then((nextProjects) => {
        if (!cancelled) {
          setProjects(nextProjects);
          setSelectedProjectId((currentProjectId) => {
            const storedProjectId = readStoredProjectId(getBrowserStorage());
            const candidateProjectId = currentProjectId || storedProjectId;
            const nextProjectId = nextProjects.find(
              (project) => project.id === candidateProjectId || project.shortId === candidateProjectId
            )?.id ?? nextProjects[0]?.id ?? "";

            saveStoredProjectId(getBrowserStorage(), nextProjectId);

            return nextProjectId;
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setProjectStatus({ kind: "status", key: "projectListUnavailable" });
        }
      })
      .finally(() => {
        if (!cancelled) setProjectsLoaded(true);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") {
      return undefined;
    }

    function handlePopState() {
      setActivePage(readActivePageFromLocation());
      setActiveSettingsSection(readSettingsSection());
      setActiveWorkbenchAction(null);
      setActiveWorkflowTemplateDialog(null);
    }

    window.addEventListener("popstate", handlePopState);

    return () => {
      window.removeEventListener("popstate", handlePopState);
    };
  }, []);

  function handleNavigatePage(page: ActivePage, thread?: { project: string; task: string }, section: SettingsSection = "basic") {
    setActivePage(page);
    if (page === "settings") setActiveSettingsSection(section);
    setActiveWorkbenchAction(null);
    setActiveWorkflowTemplateDialog(null);
    saveStoredPreferredMode(getBrowserStorage(), page);

    if (typeof window !== "undefined") {
      const query = page === "settings" && section !== "basic" ? { section } : thread;
      const nextPath = getPathForPage(page) + (query ? "?" + new URLSearchParams(query) : "");

      if (window.location.pathname + window.location.search !== nextPath) {
        window.history.pushState(null, "", nextPath);
      }
    }
  }

  function handleOpenWorkflowTemplateDialog(dialog: Exclude<WorkflowTemplateDialog, null>) {
    setActiveWorkflowTemplateDialog(dialog);
  }

  function handleCloseWorkflowTemplateDialog() {
    setActiveWorkflowTemplateDialog(null);
  }

  function handleChangeLocale(nextLocale: Locale) {
    setLocale(nextLocale);
    saveStoredLocale(
      typeof window === "undefined" ? undefined : window.localStorage,
      nextLocale
    );
  }

  function handleExecutionSettingsUpdated(
    nextSettings: ExecutionSettings,
    updatedProject?: Project
  ) {
    setExecutionSettings(nextSettings);
    setDefaultExecutorType(nextSettings.defaultExecutorType);
    if (nextSettings.defaultLocalCliPreset !== undefined) {
      setDefaultLocalCliPreset(nextSettings.defaultLocalCliPreset);
    }
    if (updatedProject) {
      setProjects((currentProjects) =>
        currentProjects.map((project) =>
          project.id === updatedProject.id ? updatedProject : project
        )
      );
    }
  }

  return {
    cliScanFailed, refreshLocalClis, refreshLocalCliQuotas, refreshAttentionInbox, refreshWorkspaceAfterIntegration,
    handleNavigatePage, handleOpenWorkflowTemplateDialog, handleCloseWorkflowTemplateDialog,
    handleChangeLocale, handleExecutionSettingsUpdated
  };
}
