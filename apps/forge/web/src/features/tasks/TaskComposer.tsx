import {
  createDirectTask, runDirectTask, updateProject,
  type TaskStrategy, type TaskCollaborationMode, type Project, type ProjectGitStatus,
  type ExecutionSettings, type Task, type WorkflowRunWithNodes
} from "@forge/sdk";
import { ForgeAlert, SegmentedControl, StatusBeacon } from "@forge/ui";
import { AgentTeam } from "./AgentTeam";
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { getMessages } from "../../i18n";
import { userError } from "../../shared/user-error";
import { ForgeCatCompanion } from "../../shared/components/ForgeCatCompanion";
import { WorkspaceIcon } from "../../shared/components/WorkspaceIcon";
import { useDraft } from "./task-drafts";
import type { ModelChoice, useTaskModels } from "./task-models";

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
  ["plan", "先规划", "Plan only"],
  ["loop", "工程闭环", "Build & review"],
  ["pair", "双模型评审", "Paired review"],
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
  const [defaults, setDefaults] = useState(() => project?.taskDefaults ?? {
    strategy: "quick" as TaskStrategy, isolated: true, commands: "",
    models: [] as string[], mode: "single" as TaskCollaborationMode
  });
  const [strategy, setStrategy] = useState(defaults.strategy);
  const [roles, setRoles] = useState<Record<string, string>>({});
  const [isolated, setIsolated] = useState(defaults.isolated);
  const [snapshot, setSnapshot] = useState(project?.taskDefaults?.snapshot ?? true);
  const [setupCommand, setSetupCommand] = useState(project?.taskDefaults?.setupCommand ?? "");
  const [previewUrl, setPreviewUrl] = useState(project?.taskDefaults?.previewUrl ?? "");
  const [previewSelector, setPreviewSelector] = useState(project?.taskDefaults?.previewSelector ?? "");
  const [prompt, setPrompt] = useDraft(scope + ":prompt");
  const [customTitle, setCustomTitle] = useDraft(scope + ":title");
  const [verifyCommandInput, setVerifyCommandInput] = useDraft(scope + ":commands:" + project?.updatedAt, defaults.commands);
  const [collaborationMode, setCollaborationMode] =
    useState<TaskCollaborationMode>(defaults.mode);
  const [isSubmitting, setIsSubmitting] = useState(false);

  function resolveModelSelection(current: string[]) {
    const validCurrent = current.filter((id) =>
      modelChoices.some((choice) => choice.id === id)
    );
    if (current.length && current.some(id => id.startsWith("model-config:")) && !executionSettings) return current;
    if (current.length && current.some(id => id.startsWith("local-cli:")) && !localCliCount) return current;
    if (validCurrent.length > 0) {
      return validCurrent;
    }
    if (executionSettings?.defaultModelConfigId) {
      const preferredConfig = `model-config:${executionSettings.defaultModelConfigId}`;
      if (modelChoices.some((choice) => choice.id === preferredConfig)) {
        return [preferredConfig];
      }
    }
    if (
      project?.defaultExecutorType === "local-cli" &&
      project.defaultLocalCliPreset
    ) {
      const preferred = `local-cli:${project.defaultLocalCliPreset}`;
      if (modelChoices.some((choice) => choice.id === preferred)) {
        return [preferred];
      }
    }
    const firstReady = modelChoices.find((choice) => choice.ready);
    if (firstReady) {
      return [firstReady.id];
    }
    return modelChoices[0] ? [modelChoices[0].id] : ["model-api"];
  }

  const [selectedModelIds, setSelectedModelIds] = useState(() => resolveModelSelection(defaults.models));
  useEffect(() => {
    setSelectedModelIds(resolveModelSelection);
  }, [
    executionSettings,
    localCliCount,
    selectedModelIds.length,
    modelChoices,
    project?.defaultExecutorType,
    project?.defaultLocalCliPreset
  ]);

  return {
    title: deriveTaskTitle(prompt, customTitle),
    roles, setRoles,
    defaults, setDefaults, promptInputRef, isSubmitting, setIsSubmitting,
    strategy, setStrategy, isolated, setIsolated, snapshot, setSnapshot,
    setupCommand, setSetupCommand, previewUrl, setPreviewUrl, previewSelector, setPreviewSelector,
    prompt, setPrompt, customTitle, setCustomTitle, verifyCommandInput, setVerifyCommandInput,
    collaborationMode, setCollaborationMode, selectedModelIds, setSelectedModelIds
  };
}

export function TaskComposer({
  draft, models, project, locale, gitStatus, notice, setNotice, onOpenSettings,
  onEditWorkspacePath, onProjectUpdated, onCreated, onStarted
}: {
  draft: ReturnType<typeof useTaskComposerDraft>;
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
  onStarted: (task: Task, run: WorkflowRunWithNodes) => void;
}) {
  const isZh = locale === "zh";
  const { modelChoices, buildCollaboratorsPayload } = models;
  const { roles, setRoles } = draft;
  const {
    defaults, setDefaults, promptInputRef, isSubmitting, setIsSubmitting,
    strategy, setStrategy, isolated, setIsolated, snapshot, setSnapshot,
    setupCommand, setSetupCommand, previewUrl, setPreviewUrl, previewSelector, setPreviewSelector,
    prompt, setPrompt, customTitle, setCustomTitle, verifyCommandInput, setVerifyCommandInput,
    collaborationMode, setCollaborationMode, selectedModelIds, setSelectedModelIds
  } = draft;
  const [isPromptFocused, setIsPromptFocused] = useState(false);
  const [panel, setPanel] = useState<"strategy" | "models" | "settings" | null>(null);
  const activeStrategy = strategies.find(([value]) => value === strategy) ?? strategies[0];
  const composerRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!panel) return;
    function dismiss(event: PointerEvent) {
      if (!composerRef.current?.contains(event.target as Node)) setPanel(null);
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [panel]);

  const selectedModels = selectedModelIds
    .map((id) => modelChoices.find((choice) => choice.id === id))
    .filter((choice): choice is ModelChoice => Boolean(choice));
  const effectiveCollaborationMode: TaskCollaborationMode =
    selectedModels.length <= 1
      ? "single"
      : collaborationMode === "parallel"
        ? "parallel"
        : "sequential";
  const usesCli = selectedModels.some(model => model.executorType === "local-cli");
  const readOnly = strategy === "plan" || strategy === "analysis";
  const needsDirectory = usesCli || (!readOnly && Boolean(verifyCommandInput.trim()));
  const useWorktree = needsDirectory && !readOnly && isolated && Boolean(gitStatus?.isGitRepo);
  const invalidPair = strategy === "pair" && selectedModels.length !== 2;
  const teamError = invalidPair
    ? isZh ? "配对评审需要两位 Agent" : "Paired review requires two agents"
    : collaborationMode !== "single" && (selectedModels.length < 2 || selectedModels.some(model => !model.ready))
      ? isZh ? "请选择至少两位可用的 Agent" : "Select at least two available agents"
      : null;

  function handleSwitchComposerMode(nextMode: TaskCollaborationMode) {
    setCollaborationMode(nextMode);
    if (nextMode !== "sequential" && strategy === "pair") setStrategy("quick");
    if (nextMode === "single") {
      setSelectedModelIds((current) =>
        current.length > 0 ? [current[0]!] : modelChoices[0] ? [modelChoices[0].id] : []
      );
      return;
    }

    // Switching into multi-model collaboration: auto-add a second ready model if available
    setSelectedModelIds((current) => {
      if (current.length >= 2) {
        return current;
      }
      const ready = current.filter(id => modelChoices.some(choice => choice.id === id && choice.ready));
      return [...ready, ...modelChoices.filter(choice => choice.ready && !ready.includes(choice.id))
        .map(choice => choice.id)].slice(0, 2);
    });
  }

  function handleToggleComposerModel(choiceId: string) {
    if (collaborationMode === "single") {
      setSelectedModelIds([choiceId]);
      return;
    }

    setSelectedModelIds((current) => {
      if (current.includes(choiceId)) {
        if (current.length <= 1) {
          return current;
        }
        return current.filter((id) => id !== choiceId);
      }
      return [...current, choiceId];
    });
  }

  function handleMoveComposerModel(index: number, direction: -1 | 1) {
    setSelectedModelIds((current) => {
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= current.length) {
        return current;
      }
      const next = [...current];
      const [moved] = next.splice(index, 1);
      next.splice(targetIndex, 0, moved!);
      return next;
    });
  }

  async function createTaskInternal(runImmediately: boolean) {
    const trimmedPrompt = prompt.trim();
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

    try {
      const verifyCommands = readOnly ? [] : verifyCommandInput
        .split(/\r?\n/)
        .map((cmd) => cmd.trim())
        .filter(Boolean);
      const collaborators = buildCollaboratorsPayload(selectedModelIds,
        collaborationMode === "single" || strategy === "pair" ? undefined : roles);
      const primary = selectedModels[0]!;

      const created = await createDirectTask({
        strategy,
        isolated: useWorktree, snapshot, setupCommand: useWorktree ? setupCommand : "",
        previewUrl, previewSelector,
        body: trimmedBody,
        collaborationMode: effectiveCollaborationMode,
        collaborators,
        executorType: primary.executorType,
        localCliPreset: primary.localCliPreset ?? null,
        projectId: project.id,
        title: resolvedTitle,
        verifyCommands
      });

      onCreated(created);
      setPrompt("");
      setRoles({});
      setCustomTitle("");
      setVerifyCommandInput(defaults.commands);
      setStrategy(defaults.strategy);
      setIsolated(defaults.isolated);
      setSnapshot(project.taskDefaults?.snapshot ?? true);
      setSetupCommand(project.taskDefaults?.setupCommand ?? "");
      setPreviewUrl(project.taskDefaults?.previewUrl ?? "");
      setPreviewSelector(project.taskDefaults?.previewSelector ?? "");
      setSelectedModelIds([...defaults.models]);
      setCollaborationMode(defaults.mode);
      setPanel(null);

      if (runImmediately) {
        const started = await runDirectTask(created.id, {
          collaborationMode: effectiveCollaborationMode,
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
        text: userError(error, locale, isZh ? "创建任务失败" : "Failed to create task")
      });
    } finally {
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
      if (!isSubmitting && (prompt.trim() || customTitle.trim())) {
        void createTaskInternal(true);
      }
    }
  }

  function handleToggleVerifyCommandChip(command: string) {
    const trimmed = command.trim();
    if (!trimmed) {
      return;
    }
    const currentLines = verifyCommandInput
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const exists = currentLines.includes(trimmed);
    const nextLines = exists
      ? currentLines.filter((line) => line !== trimmed)
      : [...currentLines, trimmed];
    setVerifyCommandInput(nextLines.join("\n"));
  }

  return (
    <div className="codex-composer-stage">
      <div className="codex-composer-intro">
        <CodeWave hasPrompt={prompt.length > 0} />
        <h2>{getMessages(locale).workspace.taskComposerHeading}</h2>
      </div>

      <div className="codex-composer-dock">
        <ForgeCatCompanion
          collaborationMode={effectiveCollaborationMode}
          isFocused={isPromptFocused}
          isSubmitting={isSubmitting}
          isZh={isZh}
          modelCount={selectedModels.length}
          promptLength={prompt.trim().length}
        />

        <form
          className={`codex-composer-card${
            isPromptFocused ? " is-focused" : ""
          }${isSubmitting ? " is-submitting" : ""}`}
          ref={composerRef}
          onKeyDown={event => {
            if (panel && event.key === "Escape" && !event.nativeEvent.isComposing) {
              composerRef.current?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus();
              setPanel(null);
            }
          }}
          onSubmit={handleComposerSubmit}
        >
          <div className="agent-mode">
            <SegmentedControl
              aria-label={isZh ? "Agent 协作方式" : "Agent collaboration"}
              size="sm" tone="ember"
              options={[
                { label: isZh ? "单 Agent" : "Solo", value: "single" as const },
                { label: isZh ? "接力" : "Handoff", value: "sequential" as const },
                { label: isZh ? "并行" : "Parallel", value: "parallel" as const }
              ]}
              value={collaborationMode}
              onChange={mode => {
                handleSwitchComposerMode(mode);
                setPanel(mode === "single" ? null : "models");
              }}
            />
            <div className="composer-pickers">
              <button type="button" aria-expanded={panel === "models"}
                onClick={() => setPanel(panel === "models" ? null : "models")}>
                <WorkspaceIcon name="tasks" />
                <span>{collaborationMode !== "single"
                  ? (isZh ? `团队 · ${selectedModels.length} 位 Agent` : `Team · ${selectedModels.length} agents`)
                  : selectedModels[0]?.label ?? (isZh ? "选择模型" : "Select model")}</span>
                <WorkspaceIcon name="arrow" />
              </button>
            </div>
          </div>
          {teamError ? <div className="agent-warning">
            {teamError}
          </div> : collaborationMode !== "single" && panel !== "models" && (
            <div className="agent-summary">
              {selectedModels.map(model => model.label).join(collaborationMode === "parallel" ? " ∥ " : " → ")}
              {collaborationMode === "parallel" && (isZh ? " → 首位汇总" : " → First agent synthesizes")}
            </div>
          )}
          {panel === "models" && (
            <div className="codex-model-section">
              <div className="codex-model-section-header">
                <strong className="task-input-label">{isZh ? "执行模型" : "Models"}</strong>
                {modelChoices.filter(choice => choice.ready).length < (collaborationMode === "single" ? 1 : 2) ? (
                  <button
                    className="codex-link-btn"
                    onClick={onOpenSettings}
                    type="button"
                  >
                    {isZh ? "配置模型" : "Configure"}
                  </button>
                ) : null}
              </div>

              <div
                className="codex-model-pills"
                role="group"
                aria-label={isZh ? "选择参与模型" : "Select Models"}
              >
                {modelChoices.map((choice) => {
                  const selectedIndex = selectedModelIds.indexOf(choice.id);
                  const isSelected = selectedIndex !== -1;
                  return (
                    <button
                      aria-pressed={isSelected}
                      disabled={!choice.ready && !isSelected && collaborationMode !== "single"}
                      className={`codex-model-pill${
                        isSelected ? " is-selected" : ""
                      }${!choice.ready ? " is-unconfigured" : ""}`}
                      key={choice.id}
                      onClick={() => {
                        handleToggleComposerModel(choice.id);
                        if (collaborationMode === "single") setPanel(null);
                      }}
                      type="button"
                    >
                      {isSelected && collaborationMode !== "single" ? (
                        <span className="codex-order-badge">
                          {selectedIndex + 1}
                        </span>
                      ) : (
                        <StatusBeacon
                          size="sm"
                          tone={choice.ready ? "success" : "neutral"}
                        />
                      )}
                      <span>{choice.label}</span>
                    </button>
                  );
                })}
              </div>

              {collaborationMode !== "single" && selectedModels.length > 1 && (
                <AgentTeam models={selectedModels} mode={collaborationMode} pair={strategy === "pair"}
                  isZh={isZh} roles={roles} onMove={handleMoveComposerModel}
                  onRole={(id, role) => setRoles(current => ({ ...current, [id]: role }))} />
              )}
            </div>
          )}
          <div className="codex-composer-input-wrap">
            <label className="task-input-label" htmlFor="codex-task-prompt">
              {isZh ? "任务描述" : "Task prompt"}
            </label>
            <textarea
              aria-label={isZh ? "任务描述" : "Task prompt"}
              className="codex-prompt-textarea"
              id="codex-task-prompt"
              onBlur={() => setIsPromptFocused(false)}
              onChange={(event) => setPrompt(event.target.value)}
              onFocus={() => { setIsPromptFocused(true); if (panel !== "models") setPanel(null); }}
              onKeyDown={handleComposerKeyDown}
              placeholder={
                isZh
                  ? "例如，修复任务切换时丢失的草稿，并补充回归测试…"
                  : "For example, fix draft recovery when switching tasks and add a regression test…"
              }
              ref={promptInputRef}
              rows={5}
              value={prompt}
            />
          </div>

          <div className="codex-composer-footer">
            <div className="composer-pickers">
              <button type="button" aria-expanded={panel === "strategy"}
                aria-label={isZh ? `执行策略，${activeStrategy[1]}` : `Strategy, ${activeStrategy[2]}`}
                onClick={() => setPanel(panel === "strategy" ? null : "strategy")}>
                <WorkspaceIcon name={strategy} />
                {activeStrategy[isZh ? 1 : 2]}
                <WorkspaceIcon name="arrow" />
              </button>
              <button type="button" aria-expanded={panel === "settings"}
                onClick={() => setPanel(panel === "settings" ? null : "settings")}>
                {isZh ? "更多设置" : "Settings"}
                <WorkspaceIcon name="arrow" />
              </button>
            </div>
            <div className="codex-composer-actions">
              <kbd>⌘ ↵</kbd>
              <button
                className="button-secondary"
                disabled={
                  isSubmitting || Boolean(teamError) || (!prompt.trim() && !customTitle.trim())
                }
                onClick={() => void createTaskInternal(false)}
                type="button"
              >
                {isZh ? "加入队列" : "Queue"}
              </button>
              <button
                className="codex-submit-btn"
                disabled={
                  isSubmitting ||
                  (!prompt.trim() && !customTitle.trim()) ||
                  selectedModels.length === 0 || Boolean(teamError)
                }
                type="submit"
              >
                {isSubmitting
                  ? isZh
                    ? "启动中..."
                    : "Starting..."
                  : isZh ? "执行" : "Run"}
              </button>
            </div>
          </div>

          {panel === "strategy" && (
            <div className="strategy-picker">
              <div role="group" aria-label={isZh ? "执行策略" : "Strategy"}>
                {strategies.map(([value, cn, en]) => <button key={value} type="button" aria-pressed={strategy === value}
                  onClick={() => {
                    setStrategy(value);
                    setPanel(null);
                    if (value === "pair") {
                      handleSwitchComposerMode("sequential");
                      setPanel("models");
                    }
                    else if (strategy === "pair") {
                      setCollaborationMode("single");
                      setSelectedModelIds(current => current.slice(0,1));
                    }
                  }}>
                  <WorkspaceIcon name={value} />{isZh ? cn : en}
                </button>)}
              </div>
            </div>
          )}


          {panel === "settings" && (
            <>
              <div className="task-strategy">
                {needsDirectory && !readOnly && gitStatus?.isGitRepo && <label>
                  {isZh ? "工作环境" : "Workspace"}
                  <select value={!isolated ? "current" : snapshot ? "snapshot" : "head"} onChange={event => {
                    setIsolated(event.target.value !== "current");
                    setSnapshot(event.target.value === "snapshot");
                  }}>
                    <option value="snapshot">{isZh ? "当前快照 · 隔离" : "Snapshot · isolated"}</option>
                    <option value="head">{isZh ? "干净 HEAD · 隔离" : "HEAD · isolated"}</option>
                    <option value="current">{isZh ? "直接修改当前目录" : "Edit current directory"}</option>
                  </select>
                </label>}
                <button type="button" className="button-secondary save-defaults" disabled={invalidPair}
                  onClick={async () => {
                    const value = { strategy, isolated, snapshot, setupCommand, previewUrl, previewSelector, commands: verifyCommandInput, models: selectedModelIds, mode: collaborationMode };
                    try {
                      const saved = await updateProject(project.id, { taskDefaults: value });
                      onProjectUpdated?.(saved);
                      setDefaults(value);
                      setNotice({ tone: "success", text: isZh ? "已保存项目默认配置" : "Project defaults saved" });
                    } catch (error) {
                      setNotice({ tone: "danger", text: userError(error, locale) });
                    }
                  }}>{isZh ? "保存为项目默认" : "Save project defaults"}</button>
                {useWorktree && snapshot && <small>{isZh ? "快照包含未提交的修改和未忽略的新文件。" : "Includes uncommitted changes and non-ignored new files."}</small>}
              </div>
              {!readOnly && (gitStatus?.suggestedVerifyCommands?.length ?? 0) > 0 ? (
                <div
                  className="detected-verify-strip"
                  data-testid="detected-verify-chips"
                >
                  <span className="detected-verify-label">
                    {isZh ? "验证命令" : "Verify"}
                  </span>
                  <div className="detected-verify-pills">
                    {(gitStatus?.suggestedVerifyCommands ?? []).map((cmd) => {
                      const activeCommands = verifyCommandInput
                        .split(/\r?\n/)
                        .map((line) => line.trim())
                        .filter(Boolean);
                      const isActive = activeCommands.includes(cmd);
                      return (
                        <button
                          aria-pressed={isActive}
                          className={`detected-verify-chip${
                            isActive ? " is-active" : ""
                          }`}
                          key={cmd}
                          onClick={() => handleToggleVerifyCommandChip(cmd)}
                          type="button"
                        >
                          <span aria-hidden="true">{isActive ? "✓" : "+"}</span>
                          <code>{cmd}</code>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
              <div className="codex-advanced-row">
                <label>
                  {isZh ? "任务标题（可选）" : "Custom title (optional)"}
                  <input
                    aria-label={isZh ? "任务标题" : "Task title"}
                    onChange={(event) => setCustomTitle(event.target.value)}
                    placeholder={
                      isZh
                        ? "留空则自动提取首行作为标题"
                        : "Auto-derived from first line if empty"
                    }
                    type="text"
                    value={customTitle}
                  />
                </label>
                <label>
                  {isZh ? "自动验证命令（可选）" : "Verify command (optional)"}
                  <textarea rows={2} disabled={readOnly}
                    aria-label={isZh ? "自动验证命令" : "Verify command"}
                    className="orca-verify-input"
                    onChange={(event) =>
                      setVerifyCommandInput(event.target.value)
                    }
                    placeholder={isZh ? "每行一条命令" : "One command per line"}
                    value={verifyCommandInput}
                  />
                </label>
                {useWorktree && <label>{isZh ? "工作树初始化命令（仅首次）" : "Worktree setup command (once)"}
                  <input value={setupCommand} onChange={e => setSetupCommand(e.target.value)} placeholder="pnpm install --frozen-lockfile" />
                </label>}
                <label>{isZh ? "运行中的本地预览地址" : "Running local preview URL"}
                  <input type="url" value={previewUrl} onChange={e => { setPreviewUrl(e.target.value); if (!e.target.value) setPreviewSelector(""); }} placeholder="http://localhost:3001/tasks" />
                  <small>{isZh ? "请让预览服务指向任务目录。执行前后将截取桌面和手机画面。" : "Serve the task directory here for desktop and mobile captures."}</small>
                </label>
                {previewUrl && <label>{isZh ? "验收时应可见的元素（CSS）" : "Required visible element (CSS)"}
                  <input value={previewSelector} onChange={e => setPreviewSelector(e.target.value)} placeholder='[data-testid="task-list"]' />
                </label>}
              </div>
            </>
          )}
        </form>
        <div className="task-strategy composer-context">
          {usesCli && !project.workspacePath && <button type="button" className="choose-directory" onClick={() => onEditWorkspacePath()}>
            <WorkspaceIcon name="folder" />{isZh ? "先设置项目工作目录" : "Set the project directory"} <WorkspaceIcon name="arrow" />
          </button>}
          {strategy === "loop" && <small>{isZh ? "执行后自动验证和评审，未通过时最多重试两次。" : "Verify and review the result, with up to two retries."}</small>}
          {readOnly && <small>{isZh ? "禁用验证命令，仅支持 Codex、Claude 和模型 API" : "No verification commands. Codex, Claude or Model API only."}</small>}
          {strategy === "pair" && <small>{isZh ? "第一位实现，第二位评审" : "First implements, second reviews"}</small>}
          {needsDirectory && !readOnly && gitStatus?.isGitRepo && !isolated && <small>{isZh ? "直接修改当前目录" : "Edit current directory"}</small>}
          {panel !== "settings" && useWorktree && setupCommand && <small>{isZh ? "初始化" : "Setup"} · {setupCommand}</small>}
          {panel !== "settings" && !readOnly && verifyCommandInput.trim() && <small>{isZh ? "自动验证" : "Verify"} · {verifyCommandInput}</small>}
        </div>
      </div>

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
