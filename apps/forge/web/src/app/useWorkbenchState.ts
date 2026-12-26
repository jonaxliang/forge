import { useTemplateLibrary } from "../features/workflows/use-template-library";
import { useRequirementEditor } from "../features/requirements/use-requirement-editor";
import {
  getRequirementSnapshot,
  type AttentionInboxItem,
  type DecompositionResult,
  type DetectedLocalCli,
  type ExecutionSettings,
  type ExecutorType,
  type LocalCliQuotaMap,
  type Project,
  type Requirement,
  type Skill,
  type Task,
  type WorkflowRunWithNodes,
  type WorkflowFileMetadata
} from "@forge/sdk";
import { type SkillUploadMode } from "../features/settings/SkillLibrary";
import { useEffect, useRef, useState } from "react";
import { getMessages, readStoredLocale, type Locale } from "../i18n";
import { useRequirementPlanning, useRequirementSync } from "../features/requirements/use-requirement-planning";
import { useTaskWorkspace } from "../features/tasks/use-task-workspace";
import { shouldShowModelConfigurationStatus } from "../features/settings/status";
import { type ActivePage, type SettingsSection, readActivePageFromLocation, readSettingsSection, settingsSections } from "./routes";
import {
  getBrowserStorage,
  readStoredProjectId,
  readStoredTaskBoardRequirementId,
  readStoredTaskWorkflowSelections
} from "./preferences";
import { useViewTransition } from "../shared/components/Motion";
import { type StatusMessage, isIdleStatus } from "../shared/components/Feedback";
import { getVisibleTaskBoardTasks, canStartTaskWorkflow } from "../features/tasks/board";
import { type ArtifactPreviewDialogState, getProjectArtifacts } from "../features/artifacts/artifacts";
import { getExecutorOptionValue } from "../features/settings/executors";

type ActiveWorkbenchAction = "project" | "projects" | "requirement" | null;

type WorkflowRunExecutorDialogState = {
  assignments: Record<string, string>;
  taskId: string;
  workflowFileId: string;
} | null;
type WorkflowRunDetailDialogState = {
  taskId: string;
  workflowRunId: string;
} | null;
export type WorkflowTemplateDialog = "new" | "import" | null;
type InitialProject = Omit<Project, "defaultExecutorType"> &
  Partial<Pick<Project, "defaultExecutorType">>;
export type AppProps = {
  initialExecutionSettings?: ExecutionSettings | null;
  initialDecompositionResults?: DecompositionResult[];
  initialModelEditorKind?: ExecutorType | null;
  initialPage?: ActivePage;
  initialProjects?: InitialProject[];
  initialRequirements?: Requirement[];
  initialSelectedSkillId?: string;
  initialSkillContentDialogOpen?: boolean;
  initialSkillUploadDialogOpen?: boolean;
  initialSkillUploadMode?: SkillUploadMode;
  initialSettingsSection?: SettingsSection;
  initialSkills?: Skill[];
  initialTasks?: Task[];
  initialWorkbenchAction?: ActiveWorkbenchAction;
  initialClarificationRequirementId?: string;
  initialEditingRequirementId?: string;
  initialWorkflowTemplateDialog?: WorkflowTemplateDialog;
  initialEditingWorkflowId?: string;
  initialPreviewWorkflowId?: string;
  initialRequirementAcceptanceDialog?: string;
  initialArtifactPreviewDialog?: ArtifactPreviewDialogState;
  initialTaskDetailId?: string;
  initialWorkflowRunDetailDialog?: WorkflowRunDetailDialogState;
  initialWorkflowRunsByTaskId?: Record<string, WorkflowRunWithNodes[]>;
  initialWorkflowFiles?: WorkflowFileMetadata[];
};
function normalizeProject(project: InitialProject): Project {
  return {
    ...project,
    defaultExecutorType: project.defaultExecutorType ?? "model-api"
  };
}

export function useWorkbenchState({
  initialExecutionSettings = null,
  initialDecompositionResults = [],
  initialModelEditorKind = null,
  initialPage,
  initialProjects = [],
  initialRequirements = [],
  initialSelectedSkillId = "",
  initialSkillContentDialogOpen = false,
  initialSkillUploadDialogOpen = false,
  initialSkillUploadMode = "zip",
  initialSettingsSection,
  initialSkills = [],
  initialTasks = [],
  initialWorkbenchAction = null,
  initialClarificationRequirementId = "",
  initialEditingRequirementId = "",
  initialWorkflowTemplateDialog = null,
  initialEditingWorkflowId = "",
  initialPreviewWorkflowId = "",
  initialRequirementAcceptanceDialog = "",
  initialArtifactPreviewDialog = null,
  initialWorkflowRunDetailDialog = null,
  initialWorkflowRunsByTaskId = {},
  initialWorkflowFiles = []
}: AppProps = {}) {
  const normalizedInitialProjects = initialProjects.map(normalizeProject);
  const [activePage, setActivePage] = useState<ActivePage>(
    () => initialPage ?? readActivePageFromLocation()
  );
  const [activeSettingsSection, setActiveSettingsSection] =
    useState<SettingsSection>(() => initialSettingsSection ?? readSettingsSection());
  const pageRef = useViewTransition<HTMLElement>(activePage, "x",
    ["tasks", "control-room", "requirements", "artifacts", "workflow-templates", "settings"].indexOf(activePage)
  );
  const settingsRef = useViewTransition<HTMLDivElement>(activeSettingsSection, "y",
    settingsSections.indexOf(activeSettingsSection)
  );
  const [activeWorkbenchAction, setActiveWorkbenchAction] =
    useState<ActiveWorkbenchAction>(initialWorkbenchAction);
  const [activeWorkflowTemplateDialog, setActiveWorkflowTemplateDialog] =
    useState<WorkflowTemplateDialog>(initialWorkflowTemplateDialog);
  const [selectedProjectId, setSelectedProjectId] = useState(() => {
    if (typeof window !== "undefined" && window.location?.pathname === "/tasks") {
      const linkedProject = new URLSearchParams(window.location.search).get("project");
      if (linkedProject) {
        return normalizedInitialProjects.find(project => project.shortId === linkedProject)?.id ?? linkedProject;
      }
    }
    const storedProjectId = readStoredProjectId(getBrowserStorage());

    return normalizedInitialProjects.some((project) => project.id === storedProjectId)
      ? storedProjectId
      : normalizedInitialProjects[0]?.id ?? storedProjectId;
  });
  const [locale, setLocale] = useState<Locale>(() =>
    readStoredLocale(typeof window === "undefined" ? undefined : window.localStorage)
  );
  const t = getMessages(locale);
  const [projects, setProjects] = useState<Project[]>(normalizedInitialProjects);
  const [projectsLoaded, setProjectsLoaded] = useState(normalizedInitialProjects.length > 0);
  const [projectName, setProjectName] = useState("");
  const [projectWorkspacePath, setProjectWorkspacePath] = useState("");
  const [showProjectFormWorkspacePicker, setShowProjectFormWorkspacePicker] =
    useState(false);
  const [editedProjectName, setEditedProjectName] = useState(() => {
    const storedProjectId = readStoredProjectId(getBrowserStorage());
    const selectedInitialProjectId = normalizedInitialProjects.some(
      (project) => project.id === storedProjectId
    )
      ? storedProjectId
      : normalizedInitialProjects[0]?.id ?? storedProjectId;

    return (
      normalizedInitialProjects.find((project) => project.id === selectedInitialProjectId)
        ?.name ?? ""
    );
  });
  const [projectStatus, setProjectStatus] = useState<StatusMessage>({
    kind: "status",
    key: "projectIdle"
  });
  const library = useTemplateLibrary(initialWorkflowFiles, initialPreviewWorkflowId, initialEditingWorkflowId);
  const { workflowFiles, workflowImportStatus } = library;
  const [skills, setSkills] = useState<Skill[]>(initialSkills);
  const skillProject = useRef(selectedProjectId);
  useEffect(() => {
    skillProject.current = selectedProjectId;
  }, [selectedProjectId]);

  const planning = useRequirementPlanning(initialRequirements, initialDecompositionResults);
  const { requirements, decompositionResults, setRequirements, refreshPlanning } = planning;
  const editor = useRequirementEditor(
    requirements, initialEditingRequirementId, initialClarificationRequirementId, initialRequirementAcceptanceDialog
  );
  const [selectedTaskBoardRequirementId, setSelectedTaskBoardRequirementId] =
    useState(() => readStoredTaskBoardRequirementId(getBrowserStorage()));
  const [focusedRequirementId, setFocusedRequirementId] = useState(selectedTaskBoardRequirementId);
  const [workflowView, setWorkflowView] = useState<"requirements" | "board">("requirements");

  const [selectedTaskWorkflowIds, setSelectedTaskWorkflowIds] = useState<
    Record<string, string>
  >(() => readStoredTaskWorkflowSelections(getBrowserStorage()));
  const [artifactFormatFilter, setArtifactFormatFilter] = useState("all");
  const [taskBoardStatus, setTaskBoardStatus] = useState<StatusMessage>({
    kind: "status",
    key: "taskBoardIdle"
  });
  const [executionSettings, setExecutionSettings] =
    useState<ExecutionSettings | null>(initialExecutionSettings);
  const initialSelectedProject = normalizedInitialProjects.find(
    (project) => project.id === selectedProjectId
  );
  const [defaultExecutorType, setDefaultExecutorType] = useState<ExecutorType>(
    initialSelectedProject?.defaultExecutorType ?? "model-api"
  );

  const [workflowRunExecutorDialog, setWorkflowRunExecutorDialog] =
    useState<WorkflowRunExecutorDialogState>(null);
  const [workflowRunDetailDialog, setWorkflowRunDetailDialog] =
    useState<WorkflowRunDetailDialogState>(initialWorkflowRunDetailDialog);
  const taskWorkspace = useTaskWorkspace({
    selectedProjectId: projectsLoaded ? selectedProjectId : null,
    initialTasks,
    initialWorkflowRunsByTaskId,
    detailTaskId: workflowRunDetailDialog?.taskId,
    setRequirements
  });
  const { tasks, workflowRunsByTaskId, refreshTasks, reconnectVersion } = taskWorkspace;
  const planningSync = useRequirementSync({ refreshPlanning, refreshTasks, reconnectVersion });
  const { requirementStatus } = planningSync;
  const [artifactPreviewDialog, setArtifactPreviewDialog] =
    useState<ArtifactPreviewDialogState>(initialArtifactPreviewDialog);

  const [retryingNodeRunIds, setRetryingNodeRunIds] = useState<Set<string>>(
    () => new Set()
  );
  const [isRunningAllTaskWorkflows, setIsRunningAllTaskWorkflows] =
    useState(false);
  const [workflowRunExecutorError, setWorkflowRunExecutorError] = useState("");
  const [selectedDecompositionExecutorValue, setSelectedDecompositionExecutorValue] =
    useState(
      getExecutorOptionValue(
        initialSelectedProject?.defaultExecutorType ?? "model-api",
        initialSelectedProject?.defaultLocalCliPreset ?? null
      )
    );
  const [localClis, setLocalClis] = useState<DetectedLocalCli[]>([]);
  const [isDetectingLocalClis, setIsDetectingLocalClis] = useState(false);
  const [localCliQuotas, setLocalCliQuotas] = useState<LocalCliQuotaMap>({});
  const [refreshingLocalCliQuotas, setRefreshingLocalCliQuotas] = useState(false);
  const [defaultLocalCliPreset, setDefaultLocalCliPreset] = useState(
    initialExecutionSettings?.defaultLocalCliPreset ?? ""
  );
  const [attentionInboxItems, setAttentionInboxItems] = useState<
    AttentionInboxItem[]
  >([]);

  const [detailReviewFeedbackByNodeId, setDetailReviewFeedbackByNodeId] =
    useState<Record<string, string>>({});
  const [settingsStatus, setSettingsStatus] = useState<StatusMessage>({
    kind: "status",
    key: "settingsIdle"
  });

  const selectedProject =
    projects.find((project) => project.id === selectedProjectId) ?? null;
  const projectRequirements = selectedProjectId
    ? requirements.filter(
        (requirement) => requirement.projectId === selectedProjectId
      )
    : requirements;
  const decompositionResultByRequirementId = new Map(
    decompositionResults.map((decompositionResult) => [
      decompositionResult.requirementId,
      decompositionResult
    ])
  );
  const [snapshots, setSnapshots] = useState<WorkflowFileMetadata[]>([]);
  const frozen = new Map<string, { owner: string; runId?: string }>();
  for (const requirement of projectRequirements) {
    if (requirement.workflowMode && requirement.workflowFileId) frozen.set(requirement.workflowFileId, { owner: requirement.id });
  }
  for (const task of tasks) {
    if (task.mode === "direct" || task.projectId !== selectedProjectId) continue;
    for (const { workflowRun } of workflowRunsByTaskId[task.id] ?? []) {
      const id = workflowRun.workflowFileId;
      if (id.startsWith("wff_snapshot_") && !frozen.has(id)) frozen.set(id, { owner: task.requirementId, runId: workflowRun.id });
    }
  }
  const needsSnapshots = activePage === "requirements" || activePage === "control-room" ||
    activePage === "artifacts" || workflowRunDetailDialog || editor.requirementAcceptanceDialogRequirementId;
  const bindings = needsSnapshots && selectedProjectId ? JSON.stringify([...frozen]) : "[]";
  useEffect(() => {
    let active = true;
    const ids = JSON.parse(bindings) as [string, { owner: string; runId?: string }][];
    const missing = ids.filter(([fileId]) => !snapshots.some(file => file.id === fileId));
    if (missing.length) {
      void Promise.allSettled(missing.map(([, binding]) => getRequirementSnapshot(binding.owner, selectedProjectId, "", binding.runId)))
        .then(results => {
          if (active) setSnapshots(current => [...current, ...results.flatMap(result =>
            result.status === "fulfilled" ? [result.value] : [])]);
        });
    }
    return () => { active = false; };
  }, [bindings, selectedProjectId]);
  const allProjectTasks = selectedProjectId
    ? tasks.filter(
        (task) => task.projectId === selectedProjectId
      )
    : tasks;
  const directTasks = allProjectTasks.filter((task) => task.mode === "direct");
  const projectTasks = allProjectTasks.filter((task) => task.mode !== "direct");
  const activeTaskBoardRequirementId = projectRequirements.some(
    (requirement) => requirement.id === selectedTaskBoardRequirementId
  )
    ? selectedTaskBoardRequirementId
    : "";
  const visibleTaskBoardTasks = getVisibleTaskBoardTasks(
    projectTasks,
    activeTaskBoardRequirementId
  );
  const runAllTaskCandidates = visibleTaskBoardTasks.filter(
    (task) => canStartTaskWorkflow(task)
  );
  const projectTaskIds = new Set(projectTasks.map((task) => task.id));
  const readyDeliveries = new Set(projectTasks.filter(task => task.status === "pending_acceptance")
    .map(task => task.requirementId));
  for (const task of projectTasks) {
    if (task.status !== "completed" && task.status !== "pending_acceptance") readyDeliveries.delete(task.requirementId);
  }
  const seenDeliveries = new Set<string>();
  const inbox = attentionInboxItems.flatMap(item => {
    if (item.taskId && !projectTaskIds.has(item.taskId)) return [];
    if (item.kind !== "task_acceptance" || !readyDeliveries.has(item.requirementId)) return [item];
    if (seenDeliveries.has(item.requirementId)) return [];
    seenDeliveries.add(item.requirementId);
    return [{ ...item, taskId: undefined, taskTitle: undefined, summary: item.requirementTitle, detail: "" }];
  });
  const workflowRunCount = Object.entries(workflowRunsByTaskId).reduce(
    (count, [taskId, runs]) =>
      projectTaskIds.has(taskId) ? count + runs.length : count,
    0
  );
  const projectArtifacts = getProjectArtifacts({
    projectRequirements,
    projectTasks,
    workflowFiles: [...workflowFiles, ...snapshots],
    workflowRunsByTaskId
  });
  const latestStatusMessage =
    [
      taskBoardStatus,
      requirementStatus,
      workflowImportStatus,
      projectStatus
    ].find((status) => !isIdleStatus(status));

  const hasProjects = projects.length > 0;
  const hasGeneratedWork =
    projectRequirements.length > 0 ||
    projectTasks.length > 0 ||
    workflowRunCount > 0;
  const showControlRoomPanels = hasProjects && hasGeneratedWork;
  const isModelConfigured = executionSettings?.modelConfigured ?? false;
  const isLocalCliConfigured =
    defaultExecutorType === "local-cli" ||
    selectedProject?.defaultExecutorType === "local-cli" ||
    Boolean(executionSettings?.localCliConfigured);
  const showModelConfigurationStatus = shouldShowModelConfigurationStatus({
    modelConfigured: isModelConfigured || isLocalCliConfigured,
    requirementCount: projectRequirements.length
  });
  const workbenchTitle = hasProjects
    ? t.workbench.readyTitle
    : t.workbench.firstProjectTitle;
  const workbenchBody = hasProjects
    ? t.workbench.readyBody
    : t.workbench.firstProjectBody;

  const installedLocalCliOptions = localClis
    .filter((cli) => cli.id !== "custom" && cli.installed)
    .map((cli) => ({
      label:
        locale === "zh"
          ? `本机 CLI · ${cli.name}`
          : `Local CLI · ${cli.name}`,
      value: `local-cli:${cli.id}`
    }));
  const executorOptions = [
    ...installedLocalCliOptions,
    ...(defaultLocalCliPreset &&
    !installedLocalCliOptions.some(
      (option) => option.value === `local-cli:${defaultLocalCliPreset}`
    )
      ? [
          {
            label:
              locale === "zh"
                ? `本机 CLI · ${defaultLocalCliPreset}`
                : `Local CLI · ${defaultLocalCliPreset}`,
            value: `local-cli:${defaultLocalCliPreset}`
          }
        ]
      : []),
    {
      label: t.workspace.modelApiExecutorLabel,
      value: "model-api"
    }
  ];

  return {
    settings: {
      initialModelEditorKind, initialSelectedSkillId, initialSkillContentDialogOpen,
      initialSkillUploadDialogOpen, initialSkillUploadMode, skills, executionSettings,
      setSkills: (next: Parameters<typeof setSkills>[0]) => {
        if (skillProject.current === selectedProjectId) setSkills(next);
      },
      setExecutionSettings, defaultExecutorType, setDefaultExecutorType, localClis, setLocalClis,
      isDetectingLocalClis, setIsDetectingLocalClis, localCliQuotas, setLocalCliQuotas,
      refreshingLocalCliQuotas, setRefreshingLocalCliQuotas, defaultLocalCliPreset, setDefaultLocalCliPreset,
      settingsStatus, isModelConfigured, executorOptions,
      setSettingsStatus: (next: StatusMessage) => {
        if (skillProject.current === selectedProjectId) setSettingsStatus(next);
      }
    },
    navigation: {
      activePage, setActivePage, activeSettingsSection, setActiveSettingsSection, pageRef,
      settingsRef, activeWorkbenchAction, setActiveWorkbenchAction, locale, setLocale, t,
      latestStatusMessage, hasProjects, hasGeneratedWork, showControlRoomPanels,
      showModelConfigurationStatus, workbenchTitle, workbenchBody
    },
    templates: { ...library, snapshots, activeWorkflowTemplateDialog, setActiveWorkflowTemplateDialog },
    projects: {
      selectedProjectId, setSelectedProjectId, projects, setProjects, setProjectsLoaded, projectName,
      setProjectName, projectWorkspacePath, setProjectWorkspacePath, showProjectFormWorkspacePicker,
      setShowProjectFormWorkspacePicker, editedProjectName, setEditedProjectName, projectStatus,
      setProjectStatus, selectedProject
    },
    planning: {
      ...planning, ...editor, ...planningSync, projectRequirements,
      decompositionResultByRequirementId, selectedDecompositionExecutorValue,
      setSelectedDecompositionExecutorValue
    },
    board: {
      directAttention: directTasks.filter(task => task.status === "failed" || task.status === "pending_acceptance")
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      focusedRequirementId, setFocusedRequirementId, workflowView, setWorkflowView,
      ...taskWorkspace, setSelectedTaskBoardRequirementId, selectedTaskWorkflowIds,
      setSelectedTaskWorkflowIds, taskBoardStatus, setTaskBoardStatus, workflowRunExecutorDialog,
      setWorkflowRunExecutorDialog, workflowRunDetailDialog, setWorkflowRunDetailDialog,
      retryingNodeRunIds, setRetryingNodeRunIds, isRunningAllTaskWorkflows,
      setIsRunningAllTaskWorkflows, workflowRunExecutorError, setWorkflowRunExecutorError,
      attentionInboxItems: inbox,
      setAttentionInboxItems, detailReviewFeedbackByNodeId, directTasks,
      setDetailReviewFeedbackByNodeId, visibleTaskBoardTasks, projectTasks,
      activeTaskBoardRequirementId, runAllTaskCandidates
    },
    artifacts: {
      artifactFormatFilter, setArtifactFormatFilter, artifactPreviewDialog, setArtifactPreviewDialog,
      projectArtifacts
    }
  };
}

export type WorkbenchState = ReturnType<typeof useWorkbenchState>;
