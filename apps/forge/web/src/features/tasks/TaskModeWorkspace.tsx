import { userError } from "../../shared/user-error";
import {
  MergeProgressBanner,
  type MergeProgressState
} from "../../shared/components/MergeProgressBanner";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getMessages } from "../../i18n";
import {
  AcceptanceReviewRequired, goalStrategy, taskWorkspaceAction, type AcceptanceReview,
  acceptTask, cancelTaskWorkflowRun, deleteDirectTask, getProjectGitStatus,
  listTaskWorkflowRuns, retryTaskWorkflowNodeRun, runDirectTask, submitTaskFeedback, updateDirectTask, type RunDirectTaskRequest,
  type AutomationEntry, type DetectedLocalCli, type ExecutionSettings, type LocalCliQuotaMap, type Project, type ProjectGitStatus,
  type Task, type TaskStrategy, type WorkflowRunWithNodes
} from "@forge/sdk";
import { getLocalCliPreset } from "@forge/core";
import { ForgeAlert, ForgeButton, ForgeDialog } from "@forge/ui";
import { MascotCue } from "../../shared/components/Feedback";
import { useViewTransition } from "../../shared/components/Motion";
import { TaskReview } from "./TaskReview";
import { TaskWorklist } from "./TaskWorklist";
import { GitChangesPanel, renderColorizedDiff, WorkspaceFilesPanel } from "../workspace";
import { TaskThreadHeader } from "./TaskThreadHeader";
import { TaskModelSwitcher, useTaskModelSwitcher } from "./TaskModelSwitcher";
import { TaskWorkspaceBar } from "./TaskWorkspaceBar";
import { useTaskImages } from "./TaskImages";
import { TaskFollowUp } from "./TaskFollowUp";
import { useTaskModels, type ModelChoice } from "./task-models";
import { Automations } from "./Automations";
import { TaskList, useTaskList } from "./TaskList";
import { readLocal, saveLocal, useDraft } from "./task-drafts";
import { TaskConversation, type OptimisticConversationTurn } from "./TaskConversation";
import { TaskComposer, useTaskComposerDraft, type TaskNotice } from "./TaskComposer";

export function resolveQuickSelectStrategy({
  currentStrategy,
  defaultStrategy,
  choice,
  promptText
}: {
  currentStrategy: TaskStrategy;
  defaultStrategy: TaskStrategy;
  choice: Pick<ModelChoice, "executorType" | "localCliPreset"> | undefined;
  promptText: string;
}): TaskStrategy {
  const supportsReadOnly =
    !choice ||
    choice.executorType !== "local-cli" ||
    Boolean(getLocalCliPreset(choice.localCliPreset)?.readOnlyArgs);
  const isReadOnlyStrategy = currentStrategy === "analysis" || currentStrategy === "plan";
  const inferred = promptText ? goalStrategy(promptText, "") : null;
  const promptDemandsReadOnly = inferred === "analysis" || inferred === "plan";
  const needsFallback =
    currentStrategy === "pair" ||
    (isReadOnlyStrategy && !supportsReadOnly && !promptDemandsReadOnly);
  if (!needsFallback) {
    return currentStrategy;
  }
  const defaultCompatible =
    defaultStrategy !== "pair" &&
    (supportsReadOnly || (defaultStrategy !== "analysis" && defaultStrategy !== "plan"));
  return defaultCompatible ? defaultStrategy : "quick";
}

type TaskModeWorkspaceProps = {
  automationVersion?: number;
  templates?: { id: string; name: string }[];
  locale: "zh" | "en";
  project: Project | null;
  hasProjects?: boolean;
  tasks: Task[];
  reconnectVersion?: number;
  workflowRunsByTaskId: Record<string, WorkflowRunWithNodes[]>;
  localClis: DetectedLocalCli[];
  localCliQuotas?: LocalCliQuotaMap;
  refreshingLocalCliQuotas?: boolean;
  onRefreshLocalCliQuotas?: () => void;
  executionSettings: ExecutionSettings | null;
  onTaskCreated: (task: Task) => void;
  onTaskUpdated: (task: Task) => void;
  onTaskDeleted: (taskId: string) => void;
  onWorkflowRunsUpdated: (
    taskId: string,
    runs: WorkflowRunWithNodes[]
  ) => void;
  onOpenSettings: () => void;
  onCreateProject: () => void;
  onManageProjects?: () => void;
  onProjectUpdated?: (project: Project) => void;
};

export function TaskModeWorkspace({
  automationVersion = 0,
  templates = [],
  locale,
  project,
  hasProjects = false,
  tasks,
  reconnectVersion,
  workflowRunsByTaskId,
  localClis,
  localCliQuotas,
  refreshingLocalCliQuotas,
  onRefreshLocalCliQuotas,
  executionSettings,
  onTaskCreated,
  onTaskUpdated,
  onTaskDeleted,
  onWorkflowRunsUpdated,
  onOpenSettings,
  onCreateProject,
  onManageProjects,
  onProjectUpdated
}: TaskModeWorkspaceProps) {
  const isZh = locale === "zh";


  // View state: "new" (Codex-style centered new task composer) vs selected task thread
  const scope = "forge:tasks:" + project?.id;
  const [initialThread] = useState(() => {
    const query = typeof window === "undefined" ? null : new URLSearchParams(window.location?.search);
    const linkedProject = query?.get("project");
    if (linkedProject && (linkedProject === project?.id || linkedProject === project?.shortId)) {
      const thread = query?.get("task");
      if (thread) return tasks.find(task => task.taskNumber?.toString() === thread)?.id ?? thread;
    }
    return readLocal<string>(scope + ":thread", "");
  });
  const [isComposingNew, setIsComposingNew] = useState(
    () => initialThread ? initialThread === "new" : tasks.length === 0
  );
  const [selectedTaskId, setSelectedTaskId] = useState<string>(() => {
    if (initialThread) return initialThread;
    if (tasks.length === 0) {
      return "";
    }
    return (
      [...tasks].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
        ?.id ?? ""
    );
  });

  const [followUpFeedback, setFollowUpFeedback] = useDraft(scope + ":feedback:" + selectedTaskId);
  const followUpImages = useTaskImages(scope + ":feedback:" + selectedTaskId);
  const latestFollowUpRef = useRef(followUpFeedback);
  latestFollowUpRef.current = followUpFeedback;
  const latestFollowUpImagesRef = useRef(followUpImages.files);
  latestFollowUpImagesRef.current = followUpImages.files;
  const [optimisticTurns, setOptimisticTurns] = useState<
    Record<string, OptimisticConversationTurn & { baseRunCount: number; basePendingCount: number }>
  >({});

  const [busyTaskIds, setBusyTaskIds] = useState<Set<string>>(() => new Set());
  const [mergeProgressByTaskId, setMergeProgressByTaskId] = useState<Record<string, MergeProgressState>>({});
  const [notice, setNotice] = useState<TaskNotice>(null);
  const [review, setReview] = useState<(AcceptanceReview & { id: string; refreshed: boolean }) | null>(null);
  const [automationEntries, setAutomationEntries] = useState<AutomationEntry[]>([]);
  const [openAutomation, setOpenAutomation] = useState<{ id: string; nonce: number } | null>(null);
  const labels = getMessages(locale).taskViews;

  useEffect(() => {
    setAutomationEntries([]);
  }, [project?.id]);

  const runningAutomations = useMemo(
    () =>
      automationEntries.filter(
        (entry) => Boolean(entry.running) || entry.runs.some((run) => run.status === "running")
      ),
    [automationEntries]
  );

  const handleSelectRunningAutomation = useCallback((id: string) => {
    setOpenAutomation((prev) => ({ id, nonce: (prev?.nonce ?? 0) + 1 }));
  }, []);

  // Workspace directory, Files & Git Changes state
  const [gitStatus, setGitStatus] = useState<ProjectGitStatus | null>(null);
  const [isLoadingGitStatus, setIsLoadingGitStatus] = useState(false);
  const [activeRightPanel, setActiveRightPanel] = useState<"git" | "files" | null>(null);
  const [isEditingWorkspacePath, setIsEditingWorkspacePath] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() =>
    readLocal<boolean>("forge:tasks:sidebar-collapsed", false)
  );

  function toggleSidebar() {
    setIsSidebarCollapsed((current) => {
      const next = !current;
      saveLocal("forge:tasks:sidebar-collapsed", next);
      return next;
    });
  }

  useEffect(() => {
    if (typeof window === "undefined") return;
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "b") {
        event.preventDefault();
        toggleSidebar();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const models = useTaskModels(executionSettings, localClis, isZh);
  const { modelChoices } = models;
  const draft = useTaskComposerDraft(project, scope, modelChoices, executionSettings, localClis.length);

  const list = useTaskList(tasks, locale);
  const { sortedTasks, filteredTasks, readyInitTasks } = list;

  useEffect(() => {
    if (isComposingNew || !sortedTasks.length) {
      return;
    }
    if (selectedTaskId && sortedTasks.some((t) => t.id === selectedTaskId)) {
      return;
    }
    const linked = sortedTasks.find(task => task.taskNumber?.toString() === selectedTaskId);
    const fallback = linked?.id ?? filteredTasks[0]?.id ?? sortedTasks[0]?.id ?? "";
    if (fallback) {
      setSelectedTaskId(fallback);
    } else {
      setIsComposingNew(true);
    }
  }, [filteredTasks, isComposingNew, selectedTaskId, sortedTasks]);

  const selectedTask = isComposingNew
    ? null
    : sortedTasks.find((task) => task.id === selectedTaskId) ?? null;
  const taskViewRef = useViewTransition<HTMLDivElement>(selectedTask?.id);

  useEffect(() => {
    if (!selectedTask?.id) return;
    let cancelled = false;
    void listTaskWorkflowRuns(selectedTask.id)
      .then((runs) => {
        if (!cancelled && runs.length > 0) {
          onWorkflowRunsUpdated(selectedTask.id, runs);
        }
      })
      .catch(() => {
        // ignore offline test errors
      });
    return () => {
      cancelled = true;
    };
  }, [selectedTask?.id, reconnectVersion]);

  useEffect(() => {
    if (!project || (!isComposingNew && !selectedTask) || typeof window === "undefined") return;
    const thread = isComposingNew ? "new" : selectedTaskId;
    saveLocal(scope + ":thread", thread);
    const url = new URL(window.location.href);
    url.searchParams.set("project", project.shortId ?? project.id);
    url.searchParams.set("task", selectedTask?.taskNumber?.toString() ?? thread);
    window.history.replaceState(window.history.state, "", url);
  }, [scope, project?.id, project?.shortId, selectedTask?.id, selectedTask?.taskNumber, isComposingNew, selectedTaskId]);

  const selectedRuns = useMemo(() => {
    if (!selectedTask) {
      return [];
    }
    const runs = workflowRunsByTaskId[selectedTask.id] ?? [];
    return [...runs].sort((left, right) =>
      left.workflowRun.createdAt.localeCompare(right.workflowRun.createdAt)
    );
  }, [selectedTask, workflowRunsByTaskId]);
  const latestRun = selectedRuns.at(-1) ?? null;

  const gitRequest = useRef(0);
  const refreshGitStatus = (projectId: string) => {
    const request = ++gitRequest.current;
    setIsLoadingGitStatus(true);
    void getProjectGitStatus(projectId)
      .then((status) => {
        if (request === gitRequest.current) setGitStatus(status);
      })
      .catch(() => {
        // ignore offline / SSR test environments
      })
      .finally(() => {
        if (request === gitRequest.current) setIsLoadingGitStatus(false);
      });
  };

  useEffect(() => {
    if (!project?.id) {
      setGitStatus(null);
      return;
    }
    refreshGitStatus(project.id);
  }, [project?.id, project?.workspacePath, reconnectVersion]);

  const runningTasks = useRef(new Set<string>());
  useEffect(() => {
    const finished = tasks.some(task => runningTasks.current.has(task.id) && task.status !== "running");
    runningTasks.current = new Set(tasks.filter(task => task.status === "running").map(task => task.id));
    if (finished && project?.workspacePath) refreshGitStatus(project.id);
  }, [tasks, project?.id, project?.workspacePath]);

  function setTaskBusy(taskId: string, busy: boolean) {
    setBusyTaskIds((prev) => {
      const next = new Set(prev);
      if (busy) next.add(taskId);
      else next.delete(taskId);
      return next;
    });
  }

  const editor = useTaskModelSwitcher({
    selectedTask, models, locale, setTaskBusy, onTaskUpdated, setNotice
  });

  if (!project) {
    return (
      <section className="codex-empty-shell">
        <div className="onboarding-ambient" aria-hidden="true">
          <span className="onboarding-glow onboarding-glow-primary" />
          <span className="onboarding-mote mote-1" />
          <span className="onboarding-mote mote-2" />
          <span className="onboarding-mote mote-3" />
        </div>
        <div className="codex-empty-card">
          <div className="codex-empty-header">
            <div className="first-project-mascot-wrap" aria-hidden="true">
              <span className="first-project-mascot-halo" />
              <MascotCue className="first-project-mascot" variant="guide" />
            </div>
            <div className="codex-empty-title-group">
              <p className="studio-label">
                {isZh ? "任务模式" : "TASK MODE"}
              </p>
              <h2>
                {hasProjects
                  ? isZh
                    ? "请先选择一个项目，再开始派发任务"
                    : "Select a Project to start dispatching tasks"
                  : isZh
                    ? "先创建一个项目，再开始派发任务"
                    : "Create a Project to start dispatching tasks"}
              </h2>
            </div>
          </div>
          <p>
            {isZh
              ? "任务按项目组织。创建或选择项目后，即可派发任务给本机 CLI 或模型 API，或组合多个模型接力协作与并行对比。"
              : "Tasks are organized by Project. Create or select a Project to dispatch work to a Local CLI or Model API, or combine multiple models in sequential handoff or parallel comparison."}
          </p>
          <p className="onboarding-gentle-reminder">
            <span className="onboarding-reminder-dot" aria-hidden="true" />
            <span>
              {hasProjects
                ? isZh
                  ? "也可以直接在左上角项目选择器里快速切换。"
                  : "You can also switch directly from the Project picker in the top-left."
                : isZh
                  ? "只需取个名字就能开始，默认配置会自动帮你准备好。"
                  : "Just pick a name to begin — sensible defaults are ready for you."}
            </span>
          </p>
          <ForgeButton
            variant="ember"
            onClick={hasProjects && onManageProjects ? onManageProjects : onCreateProject}
            type="button"
          >
            {hasProjects
              ? isZh
                ? "管理所有项目"
                : "Manage all Projects"
              : isZh
                ? "创建第一个项目"
                : "Create First Project"}
          </ForgeButton>
        </div>
      </section>
    );
  }

  function revealTaskView(focusPrompt = false) {
    window.requestAnimationFrame(() => {
      if (focusPrompt) draft.promptInputRef.current?.focus();
      if (window.matchMedia("(max-width: 960px)").matches) {
        taskViewRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    });
  }

  function handleOpenNewTaskCanvas() {
    setReview(null);
    setIsComposingNew(true);
    setNotice(null);
    revealTaskView(true);
  }

  function handleSelectTaskThread(taskId: string) {
    setReview(null);
    setIsComposingNew(false);
    setSelectedTaskId(taskId);
    setNotice(null);
    revealTaskView();
  }

  async function saveDecisions(task: Task, decisions: string[]) {
    setTaskBusy(task.id, true);
    try {
      onTaskUpdated(await updateDirectTask(task.id, { decisions }));
    } catch (error) {
      setNotice({ tone: "danger", text: userError(error, locale, isZh ? "保存约定失败" : "Failed to save decisions") });
    } finally {
      setTaskBusy(task.id, false);
    }
  }

  async function handleRunTask(task: Task, feedback?: string, consume = false, fromComposer = false, transition?: RunDirectTaskRequest) {
    setTaskBusy(task.id, true);
    setNotice(null);
    const rawDraftText = fromComposer ? feedback ?? "" : "";
    const capturedFiles = fromComposer ? [...followUpImages.files] : [];
    const fallbackImageText = isZh ? "请分析附图" : "Analyze the attached images";
    const optimisticText = (feedback?.trim() || (capturedFiles.length ? fallbackImageText : "")).trim();
    const optimisticId = `optimistic-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    if (fromComposer) {
      setFollowUpFeedback("");
      if (capturedFiles.length > 0) {
        followUpImages.update([]);
      }
      if (optimisticText) {
        saveLocal(scope + ":scroll:" + task.id, null);
        setOptimisticTurns((current) => ({
          ...current,
          [task.id]: {
            id: optimisticId,
            text: optimisticText,
            imageCount: capturedFiles.length,
            createdAt: new Date().toISOString(),
            queued: task.status === "running",
            baseRunCount: (workflowRunsByTaskId[task.id] ?? []).length,
            basePendingCount: task.execution?.pending.length ?? 0
          }
        }));
      }
    }

    const clearOptimistic = () => {
      if (!fromComposer) return;
      setOptimisticTurns((current) => {
        if (current[task.id]?.id !== optimisticId) return current;
        const next = { ...current };
        delete next[task.id];
        return next;
      });
    };

    try {
      let submittedFeedback = feedback;
      if (fromComposer && project) {
        submittedFeedback = await followUpImages.attach(
          project.id,
          feedback?.trim() || fallbackImageText,
          capturedFiles
        );
      }
      const started = transition ? await runDirectTask(task.id, { ...transition, feedback: submittedFeedback }) : consume
        ? await submitTaskFeedback(task.id, { consumePending: true })
        : submittedFeedback
          ? await submitTaskFeedback(task.id, { feedback: submittedFeedback.trim() })
          : await runDirectTask(task.id);
      clearOptimistic();
      onTaskUpdated(started.task);
      if (!("queued" in started)) {
        onWorkflowRunsUpdated(task.id, [{
          nodeRuns: started.nodeRuns,
          workflowRun: started.workflowRun
        }]);
      }
    } catch (error) {
      clearOptimistic();
      if (fromComposer) {
        if (!latestFollowUpRef.current.trim() && rawDraftText) {
          setFollowUpFeedback(rawDraftText);
        }
        if (latestFollowUpImagesRef.current.length === 0 && capturedFiles.length > 0) {
          followUpImages.update(capturedFiles);
        }
      }
      setNotice({
        tone: "danger",
        text: userError(error, locale, isZh ? "启动任务失败" : "Failed to run task")
      });
    } finally {
      setTaskBusy(task.id, false);
    }
  }

  async function handleRunAllReady() {
    for (const task of readyInitTasks) {
      void handleRunTask(task);
    }
  }

  async function resumeTask(task: Task, runId: string, nodeId: string) {
    setTaskBusy(task.id, true);
    setNotice(null);
    try {
      const resumed = await retryTaskWorkflowNodeRun(task.id, runId, nodeId);
      onTaskUpdated(resumed.task);
      onWorkflowRunsUpdated(task.id, [{ workflowRun: resumed.workflowRun, nodeRuns: resumed.nodeRuns }]);
    } catch (error) {
      setNotice({ tone: "danger", text: userError(error, locale) });
    } finally {
      setTaskBusy(task.id, false);
    }
  }

  async function handleAcceptTask(task: Task, revision?: string, force?: boolean) {
    setTaskBusy(task.id, true);
    setNotice(null);
    try {
      const accepted = await acceptTask(task.id, "", revision, force);
      setReview(null);
      onTaskUpdated(accepted);
      return true;
    } catch (error) {
      if (error instanceof AcceptanceReviewRequired) {
        setReview({ ...error.review, id: task.id, refreshed: Boolean(revision) });
        return false;
      }
      setReview(null);
      setNotice({
        tone: "danger",
        text: userError(error, locale, isZh ? "未能标记任务为已完成" : "Failed to mark task complete")
      });
      return false;
    } finally {
      setTaskBusy(task.id, false);
    }
  }

  function setMergeProgress(taskId: string, next: MergeProgressState | null) {
    setMergeProgressByTaskId((current) => {
      if (!next) {
        if (!(taskId in current)) return current;
        const copy = { ...current };
        delete copy[taskId];
        return copy;
      }
      return { ...current, [taskId]: next };
    });
  }

  async function finishAppliedTask(appliedTask: Task, complete: boolean, startedAt: number) {
    onTaskUpdated(appliedTask);
    if (project) refreshGitStatus(project.id);
    if (!appliedTask.execution?.workspace?.applied) return;
    if (complete) {
      setMergeProgress(appliedTask.id, { phase: "completing", startedAt, completeAfter: true });
      if (await handleAcceptTask(appliedTask)) {
        setNotice({ tone: "success", text: labels.summary.completed });
      }
    } else {
      setNotice({ tone: "success", text: labels.applied });
    }
  }

  async function applyTaskChanges(task: Task) {
    const complete = task.status === "pending_acceptance";
    const startedAt = Date.now();
    setTaskBusy(task.id, true);
    setMergeProgress(task.id, { phase: "applying", startedAt, completeAfter: complete });
    setNotice(null);
    try {
      const result = await taskWorkspaceAction(task.id, "apply");
      await finishAppliedTask(result.task, complete, startedAt);
    } catch (error) {
      const rawMessage = error instanceof Error ? error.message : typeof error === "string" ? error : "";
      const text = userError(error, locale);
      if (/^No unapplied changes\.$/i.test(rawMessage.trim())) {
        if (complete) {
          setMergeProgress(task.id, { phase: "completing", startedAt, completeAfter: true });
          if (await handleAcceptTask(task)) {
            setNotice({ tone: "success", text: labels.summary.completed });
          }
        } else {
          setNotice({ tone: "success", text: labels.applied });
        }
        return;
      }
      if (/冲突|conflict/i.test(rawMessage) || /冲突|conflict/i.test(text)) {
        try {
          setMergeProgress(task.id, { phase: "rebasing", startedAt, completeAfter: complete });
          const rebased = await taskWorkspaceAction(task.id, "rebase");
          onTaskUpdated(rebased.task);
          if (rebased.conflicts?.length) {
            const files = rebased.conflicts.join(", ");
            setMergeProgress(task.id, {
              phase: "resolving",
              startedAt,
              completeAfter: complete,
              conflictFiles: rebased.conflicts
            });
            await handleRunTask(
              rebased.task,
              isZh
                ? `已将项目目录最新改动同步到独立工作树，以下文件存在 Git 合并冲突标记（<<<<<<< / ======= / >>>>>>>）：${files}。请保留双方有效改动解决冲突，并运行验证命令确认通过。`
                : `Synced latest project changes into the isolated worktree. Resolve Git conflict markers (<<<<<<< / ======= / >>>>>>>) in ${files} while preserving both sides' intended changes, then run checks to verify.`,
              false,
              false,
              { autoApplyAfterRun: { complete } }
            );
            return;
          }
          if (rebased.results?.some(r => !r.passed)) {
            setNotice({ tone: "danger", text: labels.failedChecks });
            return;
          }
          setMergeProgress(task.id, { phase: "reapplying", startedAt, completeAfter: complete });
          const applied = await taskWorkspaceAction(task.id, "apply", rebased.revision);
          await finishAppliedTask(applied.task, complete, startedAt);
        } catch (rebaseError) {
          setNotice({ tone: "danger", text: userError(rebaseError, locale) });
        }
        return;
      }
      setNotice({ tone: "danger", text });
    } finally {
      setMergeProgress(task.id, null);
      setTaskBusy(task.id, false);
    }
  }

  async function resolveReview(task: Task, changes: NonNullable<typeof review>) {
    if (changes.action === "manual") return handleAcceptTask(task, changes.revision);
    if (changes.action === "rerun") {
      setReview(null);
      return handleRunTask(task);
    }
    setTaskBusy(task.id, true);
    try {
      setReview(null);
      const result = await taskWorkspaceAction(task.id, "verify");
      onTaskUpdated(result.task);
      setNotice(result.results?.length && result.results.every(check => check.passed)
        ? { tone: "success", text: labels.passedChecks }
        : { tone: "danger", text: labels.failedChecks });
    } catch (error) {
      setReview(null);
      setNotice({ tone: "danger", text: userError(error, locale, labels.failedChecks) });
    } finally {
      setTaskBusy(task.id, false);
    }
  }

  async function handleCancelRun(task: Task, workflowRunId: string) {
    setTaskBusy(task.id, true);
    try {
      const cancelled = await cancelTaskWorkflowRun(task.id, workflowRunId);
      onTaskUpdated(cancelled.task);
      onWorkflowRunsUpdated(task.id, [{
        nodeRuns: cancelled.nodeRuns,
        workflowRun: cancelled.workflowRun
      }]);
    } catch (error) {
      setNotice({
        tone: "danger",
        text: userError(error, locale, isZh ? "取消运行失败" : "Failed to cancel run")
      });
    } finally {
      setTaskBusy(task.id, false);
    }
  }

  async function handleDeleteTask(task: Task) {
    setTaskBusy(task.id, true);
    try {
      await deleteDirectTask(task.id);
      onTaskDeleted(task.id);
      if (selectedTaskId === task.id) {
        setSelectedTaskId("");
      }
    } catch (error) {
      setNotice({
        tone: "danger",
        text: userError(error, locale, isZh ? "删除任务失败" : "Failed to delete task")
      });
    } finally {
      setTaskBusy(task.id, false);
    }
  }

  function handleQuickSelectModel(nextChoiceId: string) {
    const nextChoice = modelChoices.find((choice) => choice.id === nextChoiceId);
    const nextStrategy = resolveQuickSelectStrategy({
      currentStrategy: draft.strategy,
      defaultStrategy: draft.defaults.strategy,
      choice: nextChoice,
      promptText: (draft.prompt || draft.customTitle).trim()
    });
    draft.setMembers(undefined);
    draft.setSelectedModelIds([nextChoiceId]);
    if (draft.collaborationMode !== "single" && draft.collaborationMode !== "smart") {
      draft.setCollaborationMode("single");
    }
    if (nextStrategy !== draft.strategy) {
      draft.setStrategy(nextStrategy);
    }
    if (!isComposingNew) {
      setIsComposingNew(true);
    }
    setNotice(null);
    window.setTimeout(() => draft.promptInputRef.current?.focus(), 0);
  }

  return (
    <div
      className={`codex-workspace${isSidebarCollapsed ? " is-sidebar-collapsed" : ""}`}
      data-testid="task-mode-workspace"
    >
      <TaskList
        modelChoices={modelChoices}
        selectedModelIds={draft.selectedModelIds}
        localCliQuotas={localCliQuotas}
        refreshingLocalCliQuotas={refreshingLocalCliQuotas}
        onQuickSelectModel={handleQuickSelectModel}
        onRefreshLocalCliQuotas={onRefreshLocalCliQuotas}
        busyTaskIds={busyTaskIds}
        onDelete={handleDeleteTask}
        runningAutomations={runningAutomations}
        onSelectAutomation={handleSelectRunningAutomation}
        automations={
          <Automations
            project={project}
            locale={locale}
            templates={templates}
            version={automationVersion + (reconnectVersion ?? 0)}
            models={modelChoices}
            onEntriesChange={setAutomationEntries}
            externalOpen={openAutomation}
          />
        }
        isZh={isZh}
        list={list}
        isComposingNew={isComposingNew}
        selectedTask={selectedTask}
        onNew={handleOpenNewTaskCanvas}
        onSelect={handleSelectTaskThread}
        onRunAll={handleRunAllReady}
      />

      {/* Right Main Stage: Workspace & Git Context Bar + Composer / Active Task Thread + Git Diff Panel */}
      <section
        className={`codex-stage${activeRightPanel ? " has-git-panel" : ""}`}
        aria-label={
          isComposingNew
            ? isZh
              ? "新建任务画布"
              : "New Task Composer"
            : isZh
              ? "任务执行详情"
              : "Task Execution Thread"
        }
      >
        <TaskWorkspaceBar
          locale={locale}
          project={project}
          gitStatus={gitStatus}
          isSidebarCollapsed={isSidebarCollapsed}
          onToggleSidebar={toggleSidebar}
          isEditingWorkspacePath={isEditingWorkspacePath}
          setIsEditingWorkspacePath={setIsEditingWorkspacePath}
          activeRightPanel={activeRightPanel}
          setActiveRightPanel={setActiveRightPanel}
          refreshGitStatus={refreshGitStatus}
          onProjectUpdated={onProjectUpdated}
          setNotice={setNotice}
        />

        <div className="codex-stage-split">
          <div className="codex-stage-primary" ref={taskViewRef}>
            {isComposingNew || !selectedTask ? (
              <TaskComposer
                hasRunningTasks={sortedTasks.some(task => task.status === "running")}
                baselines={sortedTasks.filter(task => task.projectId === project.id && task.status !== "running" &&
                  task.execution?.findings?.length)}
                setTaskBusy={setTaskBusy}
                draft={draft}
                models={models}
                project={project}
                locale={locale}
                gitStatus={gitStatus}
                notice={notice}
                setNotice={setNotice}
                onOpenSettings={onOpenSettings}
                onEditWorkspacePath={() => setIsEditingWorkspacePath(true)}
                onProjectUpdated={onProjectUpdated}
                onCreated={(task) => {
                  onTaskCreated(task);
                  list.setSearch("");
                  list.setFilter("all");
                  handleSelectTaskThread(task.id);
                }}
                onStarted={(task, run) => {
                  onTaskUpdated(task);
                  onWorkflowRunsUpdated(task.id, [run]);
                }}
              />
            ) : (
              /* Active Task Chat Window */
              <div
                className={`codex-thread-view${
                  selectedTask.status === "running" || Boolean(mergeProgressByTaskId[selectedTask.id]) ? " is-running" : ""
                }`}
              >
                <div className="codex-thread-ambient" aria-hidden="true" />
                <TaskThreadHeader
                  key={selectedTask.id}
                  selectedTask={selectedTask}
                  busy={busyTaskIds.has(selectedTask.id)}
                  mergePhase={mergeProgressByTaskId[selectedTask.id]?.phase}
                  isZh={isZh}
                  openTaskModelDialog={editor.openTaskModelDialog}
                  handleAcceptTask={handleAcceptTask}
                  onApplyChanges={applyTaskChanges}
                  handleRunTask={handleRunTask}
                  handleDeleteTask={handleDeleteTask}
                />
                <TaskModelSwitcher
                  editor={editor}
                  selectedTask={selectedTask}
                  busy={busyTaskIds.has(selectedTask.id)}
                  onOpenSettings={onOpenSettings}
                />

                {mergeProgressByTaskId[selectedTask.id] ? (
                  <MergeProgressBanner
                    isZh={isZh}
                    state={mergeProgressByTaskId[selectedTask.id]!}
                  />
                ) : selectedTask.status === "running" && selectedTask.execution?.autoApplyAfterRun ? (
                  <ForgeAlert tone="info">
                    {isZh
                      ? `AI 解冲并验证通过后，将自动合入本地项目${selectedTask.execution.autoApplyAfterRun.complete ? "并完成任务" : ""}。`
                      : `Once AI conflict resolution passes checks, changes will auto-apply to the project${selectedTask.execution.autoApplyAfterRun.complete ? " and complete the task" : ""}.`}
                  </ForgeAlert>
                ) : null}

                {notice ? (
                  <ForgeAlert
                    dismissLabel={isZh ? "关闭提示" : "Dismiss"}
                    onDismiss={() => setNotice(null)}
                    tone={notice.tone}
                  >
                    {notice.text}
                  </ForgeAlert>
                ) : null}

                {review?.id === selectedTask.id &&
                  selectedTask.status === "pending_acceptance" && createPortal(
                  <ForgeDialog key={review.revision} open size="lg"
                    title={labels.changesTitle}
                    eyebrow={selectedTask.title} closeLabel={labels.closeChanges}
                    onClose={() => setReview(null)}
                    footer={<>
                      <ForgeButton onClick={() => setReview(null)}>{labels.closeChanges}</ForgeButton>
                      {review.action !== "manual" && (
                        <ForgeButton
                          variant="secondary"
                          disabled={busyTaskIds.has(selectedTask.id)}
                          onClick={() => void handleAcceptTask(selectedTask, review.revision, true)}
                        >
                          {isZh ? "忽略变化并完成" : "Complete anyway"}
                        </ForgeButton>
                      )}
                      <ForgeButton variant="ember"
                        disabled={busyTaskIds.has(selectedTask.id)}
                        onClick={() => void resolveReview(selectedTask, review)}>
                        {review.action === "manual" ? labels.manualAccept :
                          review.action === "verify" ? labels.verifyNow : labels.rerunNow}
                      </ForgeButton>
                    </>}>
                    <div className="acceptance-changes">
                      {review.refreshed && <p role="alert">{labels.changedAgain}</p>}
                      <div>{review.action === "manual" ? labels.manualHint :
                        review.action === "verify" ? labels.verifyHint : labels.rerunHint}</div>
                      {review.action === "verify" && <code>{selectedTask.verifyCommands?.join(" · ")}</code>}
                      <strong>{review.files.join(" · ")}</strong>
                      {review.truncated && <div>{labels.incompleteDiff}</div>}
                      {renderColorizedDiff(review.diff)}
                    </div>
                  </ForgeDialog>, document.body
                )}

                <TaskConversation
                  scope={scope}
                  locale={locale}
                  selectedTask={selectedTask}
                  selectedRuns={selectedRuns}
                  optimisticTurn={(() => {
                    const entry = optimisticTurns[selectedTask.id];
                    if (!entry) return null;
                    if (entry.queued) {
                      return (selectedTask.execution?.pending.length ?? 0) <= entry.basePendingCount ? entry : null;
                    }
                    return selectedRuns.length <= entry.baseRunCount ? entry : null;
                  })()}
                  isBusy={busyTaskIds.has(selectedTask.id)}
                  onRetry={handleRunTask}
                  onFillDecision={(reply) => setFollowUpFeedback(reply)}
                  onSubmitDecision={(reply) => void handleRunTask(selectedTask, reply, false, true)}
                >
                  <TaskReview key={selectedTask.id + latestRun?.workflowRun.id} task={selectedTask} run={latestRun} isZh={isZh}
                    projectShortId={project?.shortId}
                    parentNumber={tasks.find(task => task.id === selectedTask.execution?.parentId)?.taskNumber}
                    onResume={resumeTask}
                    onFork={fork => { onTaskCreated(fork); handleSelectTaskThread(fork.id); }}
                    busy={busyTaskIds.has(selectedTask.id)}
                    setBusy={busy => setTaskBusy(selectedTask.id, busy)}
                    onUpdate={updated => { onTaskUpdated(updated); refreshGitStatus(project.id); }} onContinue={(feedback, transition) => void handleRunTask(selectedTask, feedback, false, false, transition)}
                    onConsume={() => void handleRunTask(selectedTask, undefined, true)} />
                  {latestRun?.workflowRun.status === "succeeded" && <TaskWorklist
                    key={latestRun.workflowRun.id + JSON.stringify(selectedTask.execution?.decisions)}
                    task={selectedTask} runId={latestRun.workflowRun.id} isZh={isZh} models={modelChoices}
                    busy={busyTaskIds.has(selectedTask.id)}
                    onSave={items => void saveDecisions(selectedTask, items)}
                    onRun={(phase, text, agent) => void handleRunTask(selectedTask, text, false, false, {
                      phase, ...(agent ? { collaborators: [agent], collaborationMode: "single" } : {})
                    })} />}
                </TaskConversation>

                <TaskFollowUp
                  models={modelChoices}
                  images={followUpImages}
                  selectedTask={selectedTask}
                  latestRun={latestRun}
                  busy={busyTaskIds.has(selectedTask.id)}
                  isZh={isZh}
                  isEditingTaskModels={editor.isEditingTaskModels}
                  followUpFeedback={followUpFeedback}
                  setFollowUpFeedback={setFollowUpFeedback}
                  openTaskModelDialog={editor.openTaskModelDialog}
                  handleRunTask={(task, text, transition) => handleRunTask(task, text, false, true, transition)}
                  handleCancelRun={handleCancelRun}
                />
              </div>
            )}
          </div>
          {activeRightPanel === "git" ? (
            <GitChangesPanel
              activeTaskTitle={
                selectedTask?.title ?? (draft.title || null)
              }
              gitStatus={gitStatus}
              isLoading={isLoadingGitStatus}
              locale={locale}
              onClose={() => setActiveRightPanel(null)}
              onEditWorkspacePath={() => setIsEditingWorkspacePath(true)}
              onRefresh={() => refreshGitStatus(project.id)}
              onStatusUpdated={(nextStatus) => setGitStatus(nextStatus)}
              projectId={project.id}
            />
          ) : activeRightPanel === "files" ? (
            <WorkspaceFilesPanel
              hasRunningTasks={sortedTasks.some((task) => task.status === "running")}
              locale={locale}
              onClose={() => setActiveRightPanel(null)}
              onEditWorkspacePath={() => setIsEditingWorkspacePath(true)}
              onFileSaved={() => refreshGitStatus(project.id)}
              projectId={project.id}
              workspacePath={project.workspacePath}
            />
          ) : null}
        </div>
      </section>
    </div>
  );
}
