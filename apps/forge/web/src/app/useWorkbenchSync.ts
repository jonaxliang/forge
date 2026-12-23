import {
  getExecutionSettings,
  listAttentionInbox,
  listLocalClis,
  type LocalCliPresetId,
  listProjects,
  listSkills,
  listWorkflowFiles,
  type ExecutionSettings,
  type Project
} from "@forge/sdk";
import { useEffect, useRef, useState } from "react";
import { saveStoredLocale, type Locale } from "../i18n";
import { type ActivePage, getPathForPage, saveStoredPreferredMode, readActivePageFromLocation } from "./routes";
import { getBrowserStorage, readStoredProjectId, saveStoredProjectId } from "./preferences";
import { isTaskWorkflowTemplate } from "../features/workflows/templates";
import { getExecutorOptionValue } from "../features/settings/executors";
import type { WorkbenchState, WorkflowTemplateDialog } from "./useWorkbenchState";

export function useWorkbenchSync(
  {
    navigation: { setActivePage, setActiveWorkbenchAction, setLocale },
    templates: { setActiveWorkflowTemplateDialog, setSelectedPreviewWorkflowId, setWorkflowFiles },
    projects: {
      selectedProjectId, setSelectedProjectId, projects, setProjects, setProjectsLoaded,
      setEditedProjectName, setProjectStatus
    },
    settings: {
      setSkills, setExecutionSettings, setDefaultExecutorType, setLocalClis, setIsDetectingLocalClis,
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

  async function refreshAttentionInbox(projectIdOverride?: string | null) {
    try {
      const targetProjectId =
        projectIdOverride === undefined ? selectedProjectId || null : projectIdOverride;
      const items = await listAttentionInbox(targetProjectId);
      setAttentionInboxItems(items);
    } catch {
      // Ignore transient inbox errors in offline tests
    }
  }

  async function refreshWorkspaceAfterIntegration() {
    try {
      await Promise.all([refreshPlanning(), refreshTasks()]);
      await refreshAttentionInbox();
    } catch {
      // ignore
    }
  }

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
    void refreshAttentionInbox(selectedProjectId || null);
  }, [selectedProjectId, tasks, requirements]);

  useEffect(() => {
    let cancelled = false;

    Promise.all([listWorkflowFiles("", selectedProjectId), getExecutionSettings()])
      .then(([nextWorkflowFiles, nextExecutionSettings]) => {
        if (!cancelled) {
          setWorkflowFiles(nextWorkflowFiles);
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

  useEffect(() => {
    const project = projects.find((item) => item.id === selectedProjectId);

    setEditedProjectName(project?.name ?? "");
    setDefaultExecutorType(project?.defaultExecutorType ?? "model-api");
    setSelectedDecompositionExecutorValue(
      getExecutorOptionValue(
        project?.defaultExecutorType ?? "model-api",
        project?.defaultLocalCliPreset ?? null
      )
    );
  }, [projects, selectedProjectId]);

  useEffect(() => {
    let cancelled = false;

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
  }, [selectedProjectId]);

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
      setActiveWorkbenchAction(null);
      setActiveWorkflowTemplateDialog(null);
    }

    window.addEventListener("popstate", handlePopState);

    return () => {
      window.removeEventListener("popstate", handlePopState);
    };
  }, []);

  function handleNavigatePage(page: ActivePage, thread?: { project: string; task: string }) {
    setActivePage(page);
    setActiveWorkbenchAction(null);
    setActiveWorkflowTemplateDialog(null);
    saveStoredPreferredMode(getBrowserStorage(), page);

    if (typeof window !== "undefined") {
      const nextPath = getPathForPage(page) + (thread ? "?" + new URLSearchParams(thread) : "");

      if (window.location.pathname !== nextPath) {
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
    cliScanFailed, refreshLocalClis, refreshAttentionInbox, refreshWorkspaceAfterIntegration,
    handleNavigatePage, handleOpenWorkflowTemplateDialog, handleCloseWorkflowTemplateDialog,
    handleChangeLocale, handleExecutionSettingsUpdated
  };
}
