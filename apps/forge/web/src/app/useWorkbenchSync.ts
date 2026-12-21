import {
  getExecutionSettings,
  listAttentionInbox,
  listLocalClis,
  listProjects,
  listSkills,
  listWorkflowFiles,
  type ExecutionSettings,
  type Project
} from "@forge/sdk";
import { useEffect } from "react";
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
  async function refreshLocalClis() {
    setIsDetectingLocalClis(true);
    try {
      const detected = await listLocalClis();
      setLocalClis(detected);
      setDefaultLocalCliPreset((current) => {
        if (current) {
          return current;
        }
        return (
          detected.find((cli) => cli.id !== "custom" && cli.installed)?.id ??
          "claude"
        );
      });
    } catch {
      // Ignore detection failure in unit tests without fetch mock
    } finally {
      setIsDetectingLocalClis(false);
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
    void refreshLocalClis();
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
      void listWorkflowFiles().then(next => { if (active) setWorkflowFiles(next); }).catch(() => {});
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

    Promise.all([listWorkflowFiles(), getExecutionSettings()])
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
  }, []);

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
    refreshLocalClis, refreshAttentionInbox, refreshWorkspaceAfterIntegration,
    handleNavigatePage, handleOpenWorkflowTemplateDialog, handleCloseWorkflowTemplateDialog,
    handleChangeLocale, handleExecutionSettingsUpdated
  };
}
