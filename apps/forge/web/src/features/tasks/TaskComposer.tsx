import { TaskImages, TaskImageTrigger, useTaskImages } from "./TaskImages";
import {
  createDirectTask, goalStrategy, runDirectTask, updateProject,
  type TaskStrategy, type TaskCollaborationMode, type Project, type ProjectGitStatus,
  type ProjectTaskDefaults, type ExecutionSettings, type Task, type WorkflowRunWithNodes
} from "@forge/sdk";
import {
  ForgeAlert,
  ForgeButton,
  ForgeForm,
  ForgeSelect,
  ForgeTextarea
} from "@forge/ui";
import { TaskSettingsDialog } from "./TaskSettingsDialog";
import { AnchoredPanel } from "../../shared/components/AnchoredPanel";
import { ComposerModelsDialog } from "./ComposerModelsDialog";
import { handoffOf, handoffSummary } from "./handoff";
import { classifyRequest, getLocalCliPreset, isCheckedAdjustment } from "@forge/core";
import { ModelLogo } from "../../shared/components/ModelLogo";
import { useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { getMessages } from "../../i18n";
import { userError } from "../../shared/user-error";
import { ForgeCatCompanion } from "../../shared/components/ForgeCatCompanion";
import { WorkspaceIcon } from "../../shared/components/WorkspaceIcon";
import { readLocal, saveLocal, useDraft } from "./task-drafts";
import { choiceId, findModelChoice, type ModelChoice, type useTaskModels } from "./task-models";

function CodeWave({ hasPrompt }: { hasPrompt: boolean }) {
  const id = useId();
  return (
    <svg className="composer-code-wave" data-writing={hasPrompt} viewBox="0 0 960 160"
      preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <g>
        {Array.from({ length: 13 }, (_, i) => (
          <path key={i} d={`M-60 ${55 + i * 7} C240 ${215 - i * 14} 350 ${-125 + i * 23} 590 ${85 + i * 3} S890 ${-10 + i * 16} 1040 65`}
            opacity={0.06 + i * 0.009} />
        ))}
        <defs>
          <path id={id} d="M-60 92 C240 142 350 -20 590 92 S890 18 1040 65" />
        </defs>
        <use href={`#${id}`} opacity=".3" />
        <use href={`#${id}`} className="composer-code-sparks" />
        <text dy="-9">
          <textPath href={`#${id}`} startOffset="16%">
            {"const task = "}<tspan>{"{"}</tspan>{" prompt, context "}<tspan>{"}"}</tspan>
            <tspan dx="88">{"</>"}</tspan>
            <tspan dx="64">await</tspan>{" forge.run(task)"}
            <tspan dx="78">{"() =>"}</tspan>{" result"}
          </textPath>
        </text>
      </g>
    </svg>
  );
}

function deriveTaskTitle(prompt: string, customTitle: string): string {
  const trimmedCustom = customTitle.trim();
  if (trimmedCustom) {
    return trimmedCustom;
  }
  const firstLine = prompt
    .split(/\r?\n/)
    .map((line) => line.replace(/^#+\s*/, "").trim())
    .find(Boolean);
  if (!firstLine) {
    return "";
  }
  return firstLine.length > 72 ? `${firstLine.slice(0, 72)}…` : firstLine;
}

const strategies = [
  ["quick", "快速执行", "Quick"],
  ["plan", "仅制定计划", "Plan only"],
  ["loop", "执行并验证", "Build & verify"],
  ["pair", "双模型执行与评审", "Paired review"],
  ["analysis", "只读分析", "Analysis"]
] as const;

export type TaskNotice = { tone: "info" | "success" | "danger"; text: string } | null;

export function useTaskComposerDraft(
  project: Project | null,
  scope: string,
  modelChoices: ModelChoice[],
  executionSettings: ExecutionSettings | null,
  localCliCount: number
) {
  const promptInputRef = useRef<HTMLTextAreaElement | null>(null);
  const [defaults, setDefaults] = useState<ProjectTaskDefaults>(() => project?.taskDefaults ?? {
    strategy: "quick" as TaskStrategy, isolated: true, commands: "",
    models: [] as string[], mode: "smart" as TaskCollaborationMode
  });
  const workspacePrefKey = scope + ":workspace-mode";
  const savedWorkspacePref = readLocal<{ isolated?: boolean; snapshot?: boolean } | null>(workspacePrefKey, null);
  const [strategy, setStrategy] = useState(defaults.strategy);
  const [members, setMembers] = useState(defaults.collaborators);
  const [isolated, setIsolatedState] = useState(
    typeof savedWorkspacePref?.isolated === "boolean" ? savedWorkspacePref.isolated : defaults.isolated
  );
  const [snapshot, setSnapshotState] = useState(
    typeof savedWorkspacePref?.snapshot === "boolean"
      ? savedWorkspacePref.snapshot
      : (project?.taskDefaults?.snapshot ?? true)
  );
  function setWorkspaceMode(nextIsolated: boolean, nextSnapshot: boolean) {
    setIsolatedState(nextIsolated);
    setSnapshotState(nextSnapshot);
    saveLocal(workspacePrefKey, { isolated: nextIsolated, snapshot: nextSnapshot });
  }
  const setIsolated = (next: boolean) => setWorkspaceMode(next, snapshot);
  const setSnapshot = (next: boolean) => setWorkspaceMode(isolated, next);
  const [setupCommand, setSetupCommand] = useState(project?.taskDefaults?.setupCommand ?? "");
  const [previewUrl, setPreviewUrl] = useState(project?.taskDefaults?.previewUrl ?? "");
  const [previewSelector, setPreviewSelector] = useState(project?.taskDefaults?.previewSelector ?? "");
  const [prompt, setPrompt] = useDraft(scope + ":prompt");
  const images = useTaskImages(scope);
  const [customTitle, setCustomTitle] = useDraft(scope + ":title");
  const [verifyCommandInput, setVerifyCommandInput] = useDraft(scope + ":commands:" + project?.updatedAt, defaults.commands);
  const [collaborationMode, setCollaborationMode] =
    useState<TaskCollaborationMode>(defaults.mode);
  const [isSubmitting, setIsSubmitting] = useState(false);

  function resolveModelSelection(current: string[]) {
    if (current.length && current.some(id => id.startsWith("model-config:")) && !executionSettings) return current;
    if (current.length && current.some(id => id.startsWith("local-cli:")) && !localCliCount) return current;
    const validCurrent = current
      .map((id) => findModelChoice(modelChoices, id)?.id)
      .filter((id): id is string => Boolean(id));
    if (validCurrent.length > 0) {
      return validCurrent;
    }
    const ready = modelChoices.filter(choice => choice.ready);
    const preferred = ready.find(choice => choice.modelConfigId &&
      choice.modelConfigId === executionSettings?.defaultModelConfigId);
    const matchesProject = (choice: ModelChoice) => choice.executorType === project?.defaultExecutorType &&
      (choice.executorType !== "local-cli" || !project.defaultLocalCliPreset ||
        choice.localCliPreset === project.defaultLocalCliPreset);
    const firstReady = preferred && matchesProject(preferred) ? preferred :
      ready.find(matchesProject) ?? preferred ?? ready[0];
    if (firstReady) {
      return [firstReady.id];
    }
    return modelChoices[0] ? [modelChoices[0].id] : [];
  }

  const [modelIds, setSelectedModelIds] = useState(defaults.models);
  const selectedModelIds = resolveModelSelection(modelIds);

  return {
    images,
    title: deriveTaskTitle(prompt, customTitle),
    dynamicStrategy: executionSettings?.dynamicStrategy ?? false,
    settingsLoaded: Boolean(executionSettings),
    members, setMembers,
    defaults, setDefaults, promptInputRef, isSubmitting, setIsSubmitting,
    strategy, setStrategy, isolated, setIsolated, snapshot, setSnapshot, setWorkspaceMode,
    setupCommand, setSetupCommand, previewUrl, setPreviewUrl, previewSelector, setPreviewSelector,
    prompt, setPrompt, customTitle, setCustomTitle, verifyCommandInput, setVerifyCommandInput,
    collaborationMode, setCollaborationMode, selectedModelIds, setSelectedModelIds
  };
}

export function TaskComposer({
  draft, models, project, locale, gitStatus, notice, setNotice, onOpenSettings, baselines,
  hasRunningTasks = false,
  onEditWorkspacePath, onProjectUpdated, onCreated, onStarted, setTaskBusy
}: {
  draft: ReturnType<typeof useTaskComposerDraft>;
  baselines: Task[];
  hasRunningTasks?: boolean;
  models: ReturnType<typeof useTaskModels>;
  project: Project;
  locale: "zh" | "en";
  gitStatus: ProjectGitStatus | null;
  notice: TaskNotice;
  setNotice: (notice: TaskNotice) => void;
  onOpenSettings: () => void;
  onEditWorkspacePath: () => void;
  onProjectUpdated?: (project: Project) => void;
  onCreated: (task: Task) => void;
  setTaskBusy: (taskId: string, busy: boolean) => void;
  onStarted: (task: Task, run: WorkflowRunWithNodes) => void;
}) {
  const isZh = locale === "zh";
  const { modelChoices, buildCollaboratorsPayload } = models;
  const { members, setMembers } = draft;
  const { images } = draft;
  const { strategyHints } = getMessages(locale).workspace;
  const { taskViews: views, taskHints } = getMessages(locale);
  const [automaticOverride, setAutomatic] = useState<boolean>();
  const [baselineTaskId, setBaseline] = useState("");
  const {
    defaults, setDefaults, promptInputRef, isSubmitting, setIsSubmitting,
    strategy: selectedStrategy, setStrategy, isolated, setIsolated, snapshot, setWorkspaceMode,
    setupCommand, setSetupCommand, previewUrl, setPreviewUrl, previewSelector, setPreviewSelector,
    prompt, setPrompt, customTitle, setCustomTitle, verifyCommandInput, setVerifyCommandInput,
    collaborationMode, setCollaborationMode, selectedModelIds, setSelectedModelIds
  } = draft;
  const collaborators = members ?? buildCollaboratorsPayload(selectedModelIds);
  const fixed = collaborationMode === "sequential" && handoffOf(collaborators);
  const canAuto = draft.dynamicStrategy && collaborationMode !== "development" && selectedStrategy !== "pair" && !fixed;
  const automatic = canAuto && (automaticOverride ?? !project.taskDefaults);
  const strategy = automatic ? goalStrategy(prompt || customTitle, verifyCommandInput) : selectedStrategy;
  const [isPromptFocused, setIsPromptFocused] = useState(false);
  const [panel, setPanel] = useState<"strategy" | "workspace" | "models" | "pair" | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const activeStrategy = strategies.find(([value]) => value === strategy) ?? strategies[0];
  const strategyRef = useRef<HTMLButtonElement>(null);
  const workspaceRef = useRef<HTMLButtonElement>(null);

  const selectedModels = selectedModelIds
    .map((id) => modelChoices.find((choice) => choice.id === id))
    .filter((choice): choice is ModelChoice => Boolean(choice));
  const modeLabel = {
    single: views.solo,
    smart: views.smart,
    development: views.development,
    parallel: isZh ? "并行" : "Parallel",
    sequential: isZh ? "接力" : "Handoff"
  }[collaborationMode];
  const agentSummary = collaborators.map(member => member.model || member.label)
    .join(collaborationMode === "sequential" ? " → " : collaborationMode === "smart" ? " · " : " ∥ ");
  const pickerHint = [agentSummary, strategy === "pair" ? strategyHints.pair : taskHints[collaborationMode]]
    .filter(Boolean).join("\n");
  const primaryModel = selectedModels[0];
  const usesCli = selectedModels.some(model => model.executorType === "local-cli");
  const readOnly = strategy === "plan" || strategy === "analysis";
  const needsDirectory = usesCli || (!readOnly && Boolean(verifyCommandInput.trim()));
  const canChooseWorkspace = needsDirectory && !readOnly && Boolean(gitStatus?.isGitRepo);
  const useWorktree = needsDirectory && (isolated || collaborationMode === "development") && Boolean(gitStatus?.isGitRepo);
  const workspaceShortLabel = useWorktree
    ? isZh ? "独立目录 (Worktree)" : "Isolated (Worktree)"
    : isZh ? "当前目录 (非 Worktree)" : "Current dir (No Worktree)";
  const invalidPair = strategy === "pair" && selectedModels.length !== 2;
  const readOnlyChoices = modelChoices.filter(choice => choice.ready &&
    (choice.executorType === "model-api" || Boolean(getLocalCliPreset(choice.localCliPreset)?.readOnlyArgs)));
  const readOnlyExamples = Array.from(new Set(readOnlyChoices.map(choice => choice.label)))
    .slice(0, 2)
    .join(isZh ? "、" : " or ");
  const teamError = readOnly && selectedModels.some(model => model.executorType === "local-cli" &&
    !getLocalCliPreset(model.localCliPreset)?.readOnlyArgs)
    ? readOnlyExamples
      ? isZh ? `请选择支持只读的执行器（当前可用：${readOnlyExamples}）。实施前可切换模型。` : `Select a read-only capable agent (available: ${readOnlyExamples}). Switch agents before implementation.`
      : isZh ? "请选择支持只读的本机 CLI 或模型 API。实施前可切换模型。" : "Select a Local CLI with read-only support or a Model API. Switch agents before implementation."
    : collaborationMode === "development" && !useWorktree
    ? isZh ? "并行开发需要 Git 工作树和快速执行策略" : "Parallel development requires a Git worktree and Quick strategy"
    : members && (members.length !== selectedModels.length ||
        members.some((item, index) => choiceId(item) !== selectedModels[index]?.id))
    ? isZh ? "请重新选择可用成员" : "Reselect available members"
    : invalidPair
    ? isZh ? "配对评审需要两位 Agent" : "Paired review requires two agents"
    : (collaborationMode === "smart" || collaborationMode === "single") &&
      (selectedModels.some(model => !model.ready) || (draft.settingsLoaded && selectedModels.length === 0))
      ? isZh ? "请配置可用的模型" : "Configure an available model"
    : collaborationMode !== "single" && collaborationMode !== "smart" && (selectedModels.length < 2 || selectedModels.some(model => !model.ready))
      ? isZh ? "请选择至少两位可用的 Agent" : "Select at least two available agents"
      : null;

  const hasInput = Boolean(prompt.trim() || customTitle.trim() || images.files.length);
  async function createTaskInternal(runImmediately: boolean) {
    const trimmedPrompt = prompt.trim() || (images.files.length && !customTitle.trim()
      ? isZh ? "请分析附图" : "Analyze the attached images" : "");
    const resolvedTitle = deriveTaskTitle(trimmedPrompt, customTitle);
    const trimmedBody = trimmedPrompt || resolvedTitle;
    if (!resolvedTitle || !project || selectedModels.length === 0 || teamError || isSubmitting) {
      return;
    }

    if (previewSelector && !previewUrl) {
      setNotice({ tone: "danger", text: isZh ? "请配置本地预览地址" : "Enter a local preview URL" });
      return;
    }
    if (needsDirectory && (!project.workspacePath || !gitStatus?.exists || gitStatus.workspacePath !== project.workspacePath)) {
      onEditWorkspacePath();
      setNotice({ tone: "danger", text: isZh ? "请先配置有效的项目工作目录" : "Set a valid project directory first." });
      return;
    }
    setIsSubmitting(true);
    setNotice(null);
    let startingId: string | undefined;

    try {
      const verifyCommands = verifyCommandInput
        .split(/\r?\n/)
        .map((cmd) => cmd.trim())
        .filter(Boolean);
      const primary = selectedModels[0]!;

      const created = await createDirectTask({
        ...(automatic ? { automatic: true } : {}),
        ...(strategy === "analysis" && baselineTaskId ? { baselineTaskId } : {}),
        strategy,
        isolated: useWorktree, snapshot, setupCommand: useWorktree ? setupCommand : "",
        previewUrl, previewSelector,
        body: await images.attach(project.id, trimmedBody),
        collaborationMode,
        collaborators,
        executorType: primary.executorType,
        localCliPreset: primary.localCliPreset ?? null,
        projectId: project.id,
        title: resolvedTitle,
        verifyCommands
      });

      onCreated(created);
      images.update([]);
      setPrompt("");
      setMembers(defaults.collaborators);
      setCustomTitle("");
      setVerifyCommandInput(defaults.commands);
      setAutomatic(undefined);
      setStrategy(defaults.strategy);
      setSetupCommand(project.taskDefaults?.setupCommand ?? "");
      setPreviewUrl(project.taskDefaults?.previewUrl ?? "");
      setPreviewSelector(project.taskDefaults?.previewSelector ?? "");
      setSelectedModelIds([...defaults.models]);
      setCollaborationMode(defaults.mode);
      setPanel(null);

      if (runImmediately) {
        startingId = created.id;
        setTaskBusy(startingId, true);
        const started = await runDirectTask(created.id, {
          collaborationMode,
          collaborators,
          executorType: primary.executorType,
          localCliPreset: primary.localCliPreset ?? null,
          verifyCommands
        });
        onStarted(started.task, { nodeRuns: started.nodeRuns, workflowRun: started.workflowRun });
      } else {
        setNotice({
          tone: "info",
          text: isZh
            ? `任务「${created.title}」已加入待执行列表`
            : `Queued "${created.title}"`
        });
      }
    } catch (error) {
      setNotice({
        tone: "danger",
        text: userError(error, locale, startingId ? views.startFailed : isZh ? "创建任务失败" : "Failed to create task")
      });
    } finally {
      if (startingId) setTaskBusy(startingId, false);
      setIsSubmitting(false);
    }
  }

  async function handleComposerSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await createTaskInternal(true);
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      if (!isSubmitting && hasInput && !event.nativeEvent.isComposing) {
        void createTaskInternal(true);
      }
    }
  }


  const workspaceCopy = getMessages(locale).workspace;
  const changedCount = gitStatus?.isGitRepo ? gitStatus.changedFiles.length : 0;
  const quickStarters = [
    {
      id: "inspect",
      icon: "analysis" as const,
      label: workspaceCopy.inspectProject,
      hint: workspaceCopy.inspectProjectHint,
      goal: workspaceCopy.inspectionGoal,
      strategy: "analysis" as const
    },
    changedCount > 0
      ? {
          id: "review-changes",
          icon: "bug" as const,
          label: `${workspaceCopy.reviewChanges} (${changedCount})`,
          hint: workspaceCopy.reviewChangesHint(changedCount),
          goal: workspaceCopy.reviewChangesGoal,
          strategy: "analysis" as const
        }
      : {
          id: "review-code",
          icon: "bug" as const,
          label: workspaceCopy.reviewCode,
          hint: workspaceCopy.reviewCodeHint,
          goal: workspaceCopy.reviewCodeGoal,
          strategy: "analysis" as const
        },
    {
      id: "plan-feature",
      icon: "plan" as const,
      label: workspaceCopy.planFeature,
      hint: workspaceCopy.planFeatureHint,
      goal: workspaceCopy.planFeatureGoal,
      strategy: "plan" as const
    },
    {
      id: "explore-architecture",
      icon: "layers" as const,
      label: workspaceCopy.exploreArchitecture,
      hint: workspaceCopy.exploreArchitectureHint,
      goal: workspaceCopy.exploreArchitectureGoal,
      strategy: "analysis" as const
    }
  ];

  return (
    <div className="codex-composer-stage">
      <div className="codex-composer-ambient" aria-hidden="true" />
      <div className="codex-composer-intro">
        <CodeWave hasPrompt={prompt.length > 0} />
        <h2>{workspaceCopy.taskComposerHeading}</h2>
        {!hasInput && !fixed && collaborationMode !== "development" && (
          <div className="composer-quick-chips" role="group" aria-label={isZh ? "快捷意图" : "Quick starters"}>
            {quickStarters.map((starter) => (
              <ForgeButton
                key={starter.id}
                type="button"
                variant="custom"
                className="composer-quick-chip"
                data-forge-hint={starter.hint}
                disabled={isSubmitting}
                onClick={() => {
                  setPrompt(starter.goal);
                  setAutomatic(false);
                  setStrategy(starter.strategy);
                  promptInputRef.current?.focus();
                }}
              >
                <WorkspaceIcon name={starter.icon} />
                <span>{starter.label}</span>
              </ForgeButton>
            ))}
          </div>
        )}
      </div>

      <div className="codex-composer-dock">
        <ForgeCatCompanion
          locale={locale}
          mood={isSubmitting ? "forging" : hasInput ? "idea" : isPromptFocused ? "listen" : "ready"}
          teamSize={collaborationMode === "single" ? 1 : selectedModels.length}
        />

        <ForgeForm
          className={`codex-composer-card${isSubmitting ? " is-submitting" : ""}`}
          onSubmit={handleComposerSubmit}
        >
          <div className="codex-composer-input-wrap">
            <ForgeTextarea
              disabled={isSubmitting}
              onPaste={images.paste}
              aria-label={isZh ? "任务描述" : "Task prompt"}
              className="codex-prompt-textarea"
              id="codex-task-prompt"
              onBlur={() => setIsPromptFocused(false)}
              onChange={(event) => setPrompt(event.target.value)}
              onFocus={() => { setIsPromptFocused(true); setPanel(null); }}
              onKeyDown={handleComposerKeyDown}
              placeholder={
                isZh
                  ? "描述想完成的任务，或直接粘贴图片…"
                  : "Describe a task or paste an image…"
              }
              ref={promptInputRef}
              rows={5}
              value={prompt}
            />
            <TaskImages draft={images} disabled={isSubmitting} isZh={isZh} showTrigger={false} />
          </div>

          <div className="codex-composer-footer">
            <div className="composer-pickers">
              <ForgeButton variant="custom" type="button" aria-haspopup="dialog" disabled={isSubmitting} aria-expanded={panel === "models" || panel === "pair"} data-testid="agent-picker"
                data-forge-hint={pickerHint || undefined}
                onClick={event => { event.currentTarget.focus(); setPanel("models"); }}>
                <ModelLogo brand={primaryModel?.localCliPreset ?? primaryModel?.modelProvider}
                  fallback={<WorkspaceIcon name="tasks" />} />
                {selectedModels.length > 1 ? (
                  <span>{modeLabel} · {selectedModels.length}</span>
                ) : (
                  <>
                    <span>{primaryModel?.label ?? (isZh ? "选择模型" : "Select model")}</span>
                    <span className="composer-agent-mode">{modeLabel}</span>
                  </>
                )}
                <WorkspaceIcon name="arrow" />
              </ForgeButton>
              <ForgeButton variant="custom" type="button" ref={strategyRef} aria-haspopup="dialog" disabled={isSubmitting} aria-expanded={panel === "strategy"}
                data-forge-hint={strategyHints[automatic ? "auto" : strategy]}
                aria-label={isZh ? `执行策略，${activeStrategy[1]}` : `Strategy, ${activeStrategy[2]}`}
                onClick={() => setPanel(panel === "strategy" ? null : "strategy")}>
                <WorkspaceIcon name={strategy} />
                {automatic && (isZh ? "自动 · " : "Auto · ")}{activeStrategy[isZh ? 1 : 2]}
                <WorkspaceIcon name="arrow" />
              </ForgeButton>
              {canChooseWorkspace && (
                <ForgeButton
                  variant="custom"
                  type="button"
                  ref={workspaceRef}
                  data-testid="workspace-mode-picker"
                  aria-haspopup="dialog"
                  disabled={isSubmitting}
                  aria-expanded={panel === "workspace"}
                  data-forge-hint={!useWorktree ? taskHints.current : snapshot ? taskHints.snapshot : taskHints.head}
                  aria-label={isZh ? `执行目录，${workspaceShortLabel}` : `Execution workspace, ${workspaceShortLabel}`}
                  onClick={() => setPanel(panel === "workspace" ? null : "workspace")}
                >
                  <WorkspaceIcon name={useWorktree ? "fork" : "folder"} />
                  {workspaceShortLabel}
                  <WorkspaceIcon name="arrow" />
                </ForgeButton>
              )}
              <ForgeButton variant="custom" type="button" aria-haspopup="dialog" disabled={isSubmitting}
                data-forge-hint={taskHints.settings}
                onClick={event => {
                  event.currentTarget.focus();
                  setPanel(null);
                  setSettingsOpen(true);
                }}>
                <WorkspaceIcon name="sliders" />
                {views.moreSettings}
              </ForgeButton>
              <TaskImageTrigger draft={images} disabled={isSubmitting} isZh={isZh} />
            </div>
            <div className="codex-composer-actions">
              <kbd>⌘ ↵</kbd>
              <ForgeButton
                variant={hasRunningTasks ? "secondary" : "ghost"}
                className="composer-queue-btn"
                disabled={
                  isSubmitting || Boolean(teamError) || !hasInput || selectedModels.length === 0
                }
                data-forge-hint={taskHints.queue}
                onClick={() => void createTaskInternal(false)}
                type="button"
              >
                {isZh ? "加入队列" : "Queue"}
              </ForgeButton>
              <ForgeButton variant="ember"
                disabled={
                  isSubmitting ||
                  !hasInput ||
                  selectedModels.length === 0 || Boolean(teamError)
                }
                type="submit"
              >
                {isSubmitting
                  ? isZh
                    ? "启动中..."
                    : "Starting..."
                  : isZh ? "执行" : "Run"}
              </ForgeButton>
            </div>
          </div>

          {strategy === "analysis" && baselines.length > 0 && <label className="task-baseline">
            {isZh ? "对比清单" : "Compare with"}
            <ForgeSelect value={baselineTaskId} onChange={event => setBaseline(event.target.value)}>
              <option value="">{isZh ? "不对比" : "No comparison"}</option>
              {baselines.map(task => <option key={task.id} value={task.id}>
                #{task.taskNumber} · {task.title}
              </option>)}
            </ForgeSelect>
          </label>}
          {teamError && <div className="agent-warning">{teamError}</div>}
        </ForgeForm>
        {(panel === "models" || panel === "pair") && (
          <ComposerModelsDialog locale={locale} modelChoices={modelChoices} goal={prompt || customTitle} checks={verifyCommandInput}
            initial={{ members: collaborators, strategy: panel === "pair" ? "pair" : strategy,
              collaborationMode: panel === "pair" ? "sequential" : collaborationMode }}
            onClose={() => setPanel(null)}
            onOpenSettings={() => { setPanel(null); onOpenSettings(); }}
            onApply={next => {
              setMembers(next.members);
              setSelectedModelIds(next.members.map(choiceId));
              if (next.collaborationMode === "development") setIsolated(true);
              if (next.strategy !== strategy || next.collaborationMode === "development" ||
                  (next.collaborationMode === "sequential" && handoffOf(next.members))) {
                setAutomatic(false);
                setStrategy(next.strategy);
              }
              setCollaborationMode(next.collaborationMode);
              setPanel(null);
            }} />
        )}
        {panel === "strategy" && (
          <AnchoredPanel anchor={strategyRef} label={isZh ? "执行策略" : "Strategy"} onClose={() => setPanel(null)}>
            <div className="task-strategy-menu">
              {draft.dynamicStrategy && <ForgeButton variant={automatic ? "secondary" : "ghost"} active={automatic}
                data-forge-hint={strategyHints.auto}
                disabled={!canAuto}
                aria-pressed={automatic} onClick={() => {
                  setAutomatic(true);
                  setPanel(null);
                  strategyRef.current?.focus();
                }}>
                {isZh ? "按目标自动选择" : "Auto by goal"}
              </ForgeButton>}
              {strategies.map(([value, cn, en]) => (
                <ForgeButton key={value} variant={!automatic && strategy === value ? "secondary" : "ghost"}
                  data-forge-hint={strategyHints[value]}
                  active={!automatic && strategy === value} aria-pressed={!automatic && strategy === value}
                  onClick={() => {
                    setAutomatic(false);
                    strategyRef.current?.focus();
                    if (value === "pair") {
                      setPanel("pair");
                      return;
                    }
                    setPanel(null);
                    setStrategy(value);
                    if (strategy === "pair" || collaborationMode === "development" && value !== "quick" ||
                      fixed && (value === "plan" || value === "analysis")) {
                      setMembers(undefined);
                      setCollaborationMode("single");
                      setSelectedModelIds(selectedModelIds.slice(0, 1));
                    }
                  }}>
                  <WorkspaceIcon name={value} />{isZh ? cn : en}
                </ForgeButton>
              ))}
            </div>
          </AnchoredPanel>
        )}
        {panel === "workspace" && canChooseWorkspace && (
          <AnchoredPanel anchor={workspaceRef} label={isZh ? "执行目录" : "Execution workspace"} onClose={() => setPanel(null)}>
            <div className="task-strategy-menu">
              <ForgeButton
                variant={useWorktree && snapshot ? "secondary" : "ghost"}
                active={useWorktree && snapshot}
                aria-pressed={useWorktree && snapshot}
                data-forge-hint={taskHints.snapshot}
                onClick={() => {
                  setWorkspaceMode(true, true);
                  setPanel(null);
                  workspaceRef.current?.focus();
                }}
              >
                <WorkspaceIcon name="fork" />
                {isZh ? "独立目录 (Worktree · 含未提交修改)" : "Isolated (Worktree · incl. uncommitted)"}
              </ForgeButton>
              <ForgeButton
                variant={useWorktree && !snapshot ? "secondary" : "ghost"}
                active={useWorktree && !snapshot}
                aria-pressed={useWorktree && !snapshot}
                data-forge-hint={taskHints.head}
                onClick={() => {
                  setWorkspaceMode(true, false);
                  setPanel(null);
                  workspaceRef.current?.focus();
                }}
              >
                <WorkspaceIcon name="fork" />
                {isZh ? "独立目录 (Worktree · 仅最新提交)" : "Isolated (Worktree · latest commit)"}
              </ForgeButton>
              <ForgeButton
                variant={!useWorktree ? "secondary" : "ghost"}
                active={!useWorktree}
                aria-pressed={!useWorktree}
                disabled={collaborationMode === "development"}
                data-forge-hint={
                  collaborationMode === "development"
                    ? (isZh ? "并行开发模式需要独立 Worktree 隔离各成员改动。" : "Parallel development requires an isolated worktree.")
                    : taskHints.current
                }
                onClick={() => {
                  setWorkspaceMode(false, false);
                  setPanel(null);
                  workspaceRef.current?.focus();
                }}
              >
                <WorkspaceIcon name="folder" />
                {isZh ? "当前目录 (非 Worktree · 直接修改)" : "Current directory (No Worktree · direct)"}
              </ForgeButton>
            </div>
          </AnchoredPanel>
        )}
        <div className="task-strategy composer-context">
          {usesCli && !project.workspacePath && <ForgeButton variant="custom" type="button" className="choose-directory" onClick={() => onEditWorkspacePath()}>
            <WorkspaceIcon name="folder" />{isZh ? "先设置项目工作目录" : "Set the project directory"} <WorkspaceIcon name="arrow" />
          </ForgeButton>}
          {fixed ? <small>{handoffSummary(collaborators, verifyCommandInput, strategy === "loop", isZh)}</small>
            : strategy === "loop" && <small>{isZh ? "执行后自动验证和评审，未通过时最多重试两次。" : "Verify and review the result, with up to two retries."}</small>}
          {!fixed && !readOnly && collaborators.length === 1 && classifyRequest(prompt || customTitle).needsPlan &&
            goalStrategy(prompt || customTitle, "") === "loop" &&
            <ForgeButton size="xs" variant="secondary" onClick={() => setPanel("models")}>
              {isZh ? "建议先规划再实现 · 查看分工" : "Plan first · View recommendation"}
            </ForgeButton>}
          {fixed && !verifyCommandInput.trim() && <small>{taskHints.noChecks}</small>}
          {automatic && strategy === "quick" && isCheckedAdjustment(prompt || customTitle, verifyCommandInput) &&
            <small>{getMessages(locale).workspace.conditionalReviewHint}</small>}
          {readOnly && !teamError && <small>{isZh ? "只读模式不运行验证命令。" : "Checks are disabled in read-only mode."}</small>}
          {strategy === "pair" && <small>{isZh ? "第一位实现，第二位评审" : "First implements, second reviews"}</small>}
          {useWorktree && setupCommand && <small>{isZh ? "初始化" : "Setup"} · {setupCommand}</small>}
          {!readOnly && verifyCommandInput.trim() && <small>{isZh ? "自动验证" : "Verify"} · {verifyCommandInput}</small>}
        </div>
      </div>

      {settingsOpen && (
        <TaskSettingsDialog
          locale={locale}
          gitStatus={gitStatus}
          usesCli={usesCli}
          readOnly={readOnly}
          invalidPair={invalidPair}
          initial={{ customTitle, isolated, snapshot, setupCommand, previewUrl, previewSelector, commands: verifyCommandInput }}
          onClose={() => setSettingsOpen(false)}
          onApply={async ({ customTitle, ...settings }, saveDefaults) => {
            if (saveDefaults) {
              const value = { ...settings, isolated: collaborationMode === "development" || settings.isolated,
                strategy, models: selectedModelIds, collaborators, mode: collaborationMode };
              const saved = await updateProject(project.id, { taskDefaults: value });
              onProjectUpdated?.(saved);
              setDefaults(value);
              setAutomatic(undefined);
              setStrategy(value.strategy);
              setNotice({ tone: "success", text: isZh ? "已保存项目默认配置" : "Project defaults saved" });
            }
            setCustomTitle(customTitle);
            setWorkspaceMode(collaborationMode === "development" || settings.isolated, settings.snapshot);
            setSetupCommand(settings.setupCommand);
            setPreviewUrl(settings.previewUrl);
            setPreviewSelector(settings.previewSelector);
            setVerifyCommandInput(settings.commands);
            setSettingsOpen(false);
          }}
        />
      )}

      {notice ? (
        <ForgeAlert
          dismissLabel={isZh ? "关闭提示" : "Dismiss"}
          onDismiss={() => setNotice(null)}
          tone={notice.tone}
        >
          {notice.text}
        </ForgeAlert>
      ) : null}
    </div>
  );
}
