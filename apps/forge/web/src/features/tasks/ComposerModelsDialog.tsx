import { classifyRequest, getLocalCliPreset, goalStrategy } from "@forge/core";
import { assignHandoff, handoffOf, handoffSummary, supportsEffort, type Handoff } from "./handoff";
import { useState } from "react";
import { createPortal } from "react-dom";
import { inferParallelScopes, scopesOverlap, validScope, type TaskCollaborationMode, type TaskCollaborator, type TaskStrategy } from "@forge/sdk";
import { ForgeAlert, ForgeButton, ForgeDetails, ForgeDialog, ForgeInput, ForgeSelect, ForgeSummary, SegmentedControl } from "@forge/ui";
import { getMessages } from "../../i18n";
import { AgentTeam } from "./AgentTeam";
import { TaskModelIcon } from "./TaskModelIcon";
import { choiceId, newMember, type ModelChoice } from "./task-models";
import { readLocal, saveLocal } from "./task-drafts";

export type Selection = {
  strategy: TaskStrategy;
  collaborationMode: TaskCollaborationMode;
  members: TaskCollaborator[];
};

const presetKey = "forge:personal-team:v1";

function ensurePair(current: TaskCollaborator[], choices: ModelChoice[]) {
  const team = current.filter(member => choices.some(choice => choice.ready && choice.id === choiceId(member)));
  while (team.length < 2) {
    const next = choices.find(choice => choice.ready && !team.some(item => choice.id === choiceId(item))) ??
      choices.find(choice => choice.ready);
    if (!next) break;
    team.push(newMember(next, team));
  }
  return team;
}

function personalPreset() {
  const preset = readLocal<Selection | null>(presetKey, null);
  if (!preset || !Array.isArray(preset.members) || !preset.members.length ||
    !["smart", "single", "parallel", "sequential", "development"].includes(preset.collaborationMode) ||
    preset.members.some(member => typeof member?.id !== "string" || typeof member.label !== "string" ||
      typeof (member.model ?? "") !== "string" || typeof (member.role ?? "") !== "string" ||
      member.scope && (!Array.isArray(member.scope) || member.scope.some(path => typeof path !== "string")))) return null;
  return preset;
}

export function ComposerModelsDialog({
  initial, locale, modelChoices, onApply, onClose, onOpenSettings, editing, busy, goal, checks = ""
}: {
  checks?: string;
  goal: string;
  initial: Selection;
  locale: "zh" | "en";
  modelChoices: ModelChoice[];
  onApply: (value: Selection) => void;
  onClose: () => void;
  onOpenSettings: () => void;
  editing?: boolean;
  busy?: boolean;
}) {
  const isZh = locale === "zh";
  const t = (cn: string, en: string) => isZh ? cn : en;
  const { taskViews: views, taskHints: hints } = getMessages(locale);
  const pair = initial.strategy === "pair";
  const [mode, setMode] = useState(initial.collaborationMode);
  const [strategy, setStrategy] = useState(initial.strategy);
  const [members, setMembers] = useState(() => pair
    ? ensurePair(initial.members, modelChoices).slice(0, 2) : initial.members);
  const [objective, setObjective] = useState(initial.members[0]?.objective ?? "balanced");
  const [budget, setBudget] = useState(String(initial.members[0]?.tokenBudget ?? ""));
  const [upgrades, setUpgrades] = useState(initial.members[0]?.maxUpgrades ?? 1);
  const [preset, setPreset] = useState(personalPreset);
  const [message, setMessage] = useState("");
  const smart = mode === "smart";
  const routing = smart && members.length > 1;
  const dev = mode === "development";
  const solo = mode === "single";
  const readOnly = strategy === "analysis" || strategy === "plan";
  const sequential = mode === "sequential" && !pair && !readOnly;
  const handoff = sequential ? handoffOf(members) : undefined;
  const [refine, setRefine] = useState(initial.collaborationMode === "sequential" && initial.members.every(m => !m.role));
  const [target, setTarget] = useState<"quick" | "balanced" | "rigorous">("balanced");
  const { needsPlan } = classifyRequest(goal);
  const proposed = target === "rigorous" ? "full" : target === "balanced" && needsPlan ? "plan" : undefined;
  const recommendedStrategy = target === "quick" || proposed ? "quick" : goalStrategy(goal, checks);
  const recommendation = proposed ? assignHandoff(proposed, members, modelChoices) : members;
  const showRecommendation = !editing && !pair && !readOnly && (smart || solo) && members.length === 1 &&
    members[0]?.access !== "read" && !members[0]?.duty && !members[0]?.condition &&
    !["analysis", "plan"].includes(goalStrategy(goal, checks));
  const choices = modelChoices.filter(choice => !dev || choice.executorType === "local-cli");

  function addMember(choice: ModelChoice) {
    const tier = members.length === 1 ? "powerful" : members.length ? "fast" : "standard";
    setMembers([...members, { ...newMember(choice, members), tier }]);
  }

  function switchMode(next: TaskCollaborationMode) {
    if (next === mode) return;
    setRefine(false);
    setMembers(current => current.map(member => ({ ...member, duty: undefined, condition: undefined })));
    setMode(next);
    if (next === "single") setMembers(current => current.slice(0, 1));
    else if (next !== "smart") {
      const candidates = modelChoices.filter(choice => next !== "development" || choice.executorType === "local-cli");
      setMembers(current => {
        const team = ensurePair(current, candidates);
        if (next !== "development" || team.some(member => member.scope?.length)) return team;
        const scopes = inferParallelScopes(goal, team.length);
        return scopes ? team.map((member, i) => ({ ...member, scope: scopes[i] })) : team;
      });
    }
  }

  const normalized = members.map((member, index): TaskCollaborator => ({
    ...member, model: member.model?.trim() || undefined,
    role: pair || solo ? null : member.role?.trim() || null,
    scope: dev ? member.scope?.map(s => s.trim().replace(/\/+$/, "")).filter(Boolean) : undefined,
    tier: smart ? member.tier ?? "standard" : undefined,
    duty: smart || sequential ? member.duty : undefined,
    condition: smart ? member.condition : undefined,
    access: dev ? "write" : mode === "parallel" || pair && index === 1 ||
      (smart || sequential) && (member.duty === "review" || member.duty === "plan") ? undefined : member.access,
    objective: smart && index === 0 ? objective : undefined,
    maxUpgrades: smart && index === 0 ? upgrades : undefined,
    tokenBudget: index === 0 && budget ? Number(budget) : undefined
  }));
  const selection = { strategy, collaborationMode: mode, members: normalized };
  const paths = normalized.flatMap(item => item.scope ?? []);
  const error = !choices.length
      ? (dev && modelChoices.length > 0
          ? t("请先配置一个可用的本机 CLI。", "Configure an available Local CLI first.")
          : t("请先配置一个可用的模型。", "Configure an available model first."))
    : !members.length ? t("请选择一个可用的 Agent。", "Select an available agent.")
    : pair && members.length !== 2 ? t("配对评审需要两位 Agent", "Paired review requires two agents")
    : !solo && !smart && members.length < 2 ? t("请选择至少两位 Agent", "Select at least two agents")
    : members.some(item => !choices.some(choice => choice.id === choiceId(item) && choice.ready))
      ? t("有执行器不可用，请重新选择", "Replace unavailable agents")
    : sequential && !handoff && members.some(item => item.duty)
      ? t("接力顺序已改变，请重选预设或切换到自定义。", "Order changed. Select a preset again or choose Custom.")
    : !readOnly && (handoff && normalized.some(item => item.duty === "execute" && item.access === "read") ||
        sequential && normalized.every(item => item.access === "read"))
      ? t("实现成员只有读取权限，请调整权限或更换成员。", "The implementer is read-only. Change access or select another agent.")
    : normalized.some(item => item.effort && !supportsEffort(item, choices))
      ? t("当前工具不支持指定推理强度，请重新添加该成员。", "Effort is unavailable. Remove and add the agent again.")
    : normalized.some((item, index) => (readOnly || mode === "parallel" || pair && index === 1 ||
        item.access === "read" || item.duty === "plan" || item.duty === "review" ||
        strategy === "loop" && !smart && !normalized.some(m => m.duty === "review")) &&
        item.executorType === "local-cli" && !getLocalCliPreset(item.localCliPreset)?.readOnlyArgs)
      ? t("请选择支持只读的本机 CLI 或模型 API", "Select a Local CLI with read-only support or a Model API")
    : budget && (!Number.isSafeInteger(Number(budget)) || Number(budget) < 1)
      ? t("预算必须为正整数", "Enter a positive integer budget")
    : normalized.some(item => item.model && (!/^[^\s-]\S*$/.test(item.model) || item.model.length > 256))
      ? t("请填写有效的模型 ID", "Enter a valid model ID")
    : smart && !normalized.some(item => (!item.duty || item.duty === "execute") && !item.condition &&
        (readOnly || item.access !== "read"))
      ? t("在「分工与权限」中，将一位成员的职责和执行条件设为自动，并允许执行。", "Under Role and access, allow one agent to execute with automatic duty and condition.")
    : dev && (normalized.some(item => !item.scope?.length || item.scope.length > 64) ||
      paths.some((path, i) => !validScope(path) || paths.slice(0, i).some(other => scopesOverlap(path, other))))
      ? t("为每位成员指定互不重叠的相对路径，不支持通配符", "Assign distinct relative paths without overlap or wildcards")
    : null;
  const disabled = !!error || !members.length || busy;
  const hint = smart ? !routing ? views.smartSingleHint
    : members.every(member => (member.tier ?? "standard") === (members[0]?.tier ?? "standard"))
      ? t("成员档位相同。设置不同的能力档位，方便按任务难度选择模型。", "All agents share a tier. Choose different tiers to route by difficulty.")
    : objective === "quality" ? t("优先用强力模型执行，有合适的成员时再独立评审。", "Prefer a powerful model and an independent review when available.")
    : objective === "speed" ? t("跳过自动规划，普通任务优先轻量模型。开启动态执行策略后，可在验证通过率不降低时选择历史耗时更短的模型。", "Skip automatic planning and favor lightweight models for routine work. Dynamic strategy can use faster verified runs without lowering pass rates.")
    : objective === "cost" ? t("普通任务优先用轻量模型，复杂任务按需规划。", "Favor fast models for routine work and plan complex tasks as needed.")
    : views.smartTeamHint
    : dev ? views.parallelScopeHint
    : pair ? t("第一位执行，第二位只读评审。", "The first agent implements. The second reviews read-only.")
    : handoff ? handoffSummary(normalized, checks, strategy === "loop", isZh)
    : mode === "sequential" ? t("按顺序交接成果，最后一位负责交付。", "Hand off in order. The last agent delivers.")
    : mode === "parallel" ? t("各自只读提案，再由第一位汇总。", "Agents propose independently. The first synthesizes.")
    : t("只使用所选模型完成任务。", "Use the selected model for the entire task.");

  return createPortal(
    <ForgeDialog open title={editing ? t("切换执行模型", "Switch Task Models") : t("模型与协作", "Models and collaboration")}
      data-testid={editing ? "task-model-switcher-dialog" : undefined}
      closeLabel={t("关闭模型选择", "Close model selection")} onClose={onClose}
      footer={<div className="agent-footer">
        {error && <ForgeAlert className="agent-issue" tone="info">{error}</ForgeAlert>}
        <ForgeButton onClick={onClose}>{views.cancel}</ForgeButton>
        <ForgeButton variant="ember" disabled={disabled} onClick={() => onApply(selection)}>
          {editing ? t("保存模型配置", "Save Models") : views.apply}
        </ForgeButton>
      </div>}>
      <div className="codex-model-section">
        {!pair && <div className="codex-model-section-header">
          <SegmentedControl aria-label={t("Agent 协作方式", "Agent collaboration")}
            size="sm" tone="ember" options={[
              { label: views.smart, hint: hints.smart, value: "smart" as const },
              { label: views.solo, hint: hints.single, value: "single" as const },
              { label: t("接力", "Handoff"), hint: hints.sequential, value: "sequential" as const },
              { label: t("并行", "Parallel"), hint: dev ? hints.development : hints.parallel, value: "parallel" as const }
            ]}
            value={dev ? "parallel" : mode} onChange={switchMode} />
          {routing && <label className="agent-objective" data-forge-hint={hints.objective}>{t("优先考虑", "Objective")}
            <ForgeSelect value={objective} onChange={e => setObjective(e.target.value as typeof objective)}>
              <option value="cost">{t("节省用量", "Economy")}</option>
              <option value="balanced">{t("均衡", "Balanced")}</option>
              <option value="speed">{t("执行速度", "Speed")}</option>
              <option value="quality">{t("结果质量", "Quality")}</option>
            </ForgeSelect>
          </label>}
        </div>}
        {showRecommendation && <div className="team-recommendation">
          <strong>{t("推荐分工", "Suggested workflow")}</strong>
          <SegmentedControl size="sm" aria-label={t("交付目标", "Delivery goal")} value={target}
            onChange={setTarget} options={[
              { value: "quick", label: t("快速", "Fast") },
              { value: "balanced", label: t("均衡", "Balanced") },
              { value: "rigorous", label: t("严谨", "Thorough") }
            ]} />
          <p className="agent-summary" aria-live="polite">{proposed && <span>
            {target === "rigorous" ? t("由独立的只读评审检查实现结果。", "A separate read-only reviewer checks the result.")
              : t("先明确修改范围和验收标准，再按方案实现。", "Define scope and acceptance checks before editing.")}
          </span>}{proposed
            ? handoffSummary(recommendation, checks, false, isZh)
            : recommendedStrategy === "loop" ? t("单人实现并复核，最多重试两次。", "One agent implements and reviews, with up to two retries.")
            : checks.trim() ? t("直接实现并验证，最多重试一次。", "Implement and run checks, with one retry.")
            : t("单人直接完成，不增加规划和评审。", "One agent works directly without planning or review.")}</p>
          <ForgeButton size="sm" disabled={!recommendation.length} onClick={() => {
            setStrategy(recommendedStrategy);
            setMode(proposed ? "sequential" : "single");
            setMembers(recommendation);
          }}>{t("采用推荐方案", "Use recommendation")}</ForgeButton>
        </div>}
        {sequential && <label className="agent-focus">{t("接力预设", "Handoff preset")}
          <ForgeSelect value={handoff ?? (refine ? "refine" : "custom")} onChange={event => {
            const value = event.target.value;
            setRefine(value === "refine");
            if (value === "custom" || value === "refine") {
              setMembers(members.map(member => ({ ...member, duty: undefined,
                role: value === "refine" ? null : member.role })));
            } else {
              setMembers(assignHandoff(value as Handoff, members, choices));
            }
          }}>
            <option value="custom">{t("自定义分工", "Custom")}</option>
            <option value="plan">{hints.handoffPlan}</option>
            <option value="review">{hints.handoffReview}</option>
            <option value="full">{hints.handoffFull}</option>
            <option value="refine">{t("逐步完善（使用默认分工）", "Refine in order (default roles)")}</option>
          </ForgeSelect>
        </label>}
        {(mode === "parallel" || dev) && strategy === "quick" &&
          <ForgeSelect aria-label={t("并行方式", "Parallel method")} value={mode}
            onChange={event => switchMode(event.target.value === "development" ? "development" : "parallel")}>
            <option value="parallel">{t("并行探索 · 独立提案，首位汇总", "Explore · first agent synthesizes")}</option>
            <option value="development">{views.development} · {t("分目录修改，合并验证", "Git Worktree")}</option>
          </ForgeSelect>}
        <div className="agent-summary" aria-live="polite">{members.length > 0 && hint}</div>
        {handoff && normalized.some(item => !supportsEffort(item, choices)) &&
          <div className="agent-summary">{t("部分成员无法指定推理强度，将使用工具默认设置。", "Some agents use their tool’s default effort.")}</div>}
        {handoff && normalized.some(item => item.duty === "execute" && item.executorType === "model-api") &&
          <div className="agent-summary">{t("模型 API 只能返回文本。需要修改项目文件时，请选择本机 CLI 实现。", "Model APIs return text. Choose a Local CLI to edit files.")}</div>}
        {!readOnly && !checks.trim() && <div className="agent-summary">{hints.noChecks}</div>}
        {sequential && !handoff && members[0]?.effort === "high" &&
          <div className="agent-summary">{t("第一位将直接实现。如需先出方案，请选「先规划再实现」。", "The first agent implements. Choose Plan then implement for a read-only first step.")}</div>}
        {sequential && !handoff && members.length > 1 && inferParallelScopes(goal, members.length) &&
          <div className="agent-summary">{t("检测到独立路径。若无需交接，可用快速执行和并行开发。", "Separate paths detected. Consider Quick and parallel development for independent edits.")}</div>}
        <div className="codex-model-section-header agent-picker-heading">
          <strong>{solo ? t("选择 Agent", "Choose agent") : t("参与成员", "Agents")}</strong>
          <ForgeButton size="xs" variant="ghost" onClick={onOpenSettings}>{t("配置模型", "Configure models")}</ForgeButton>
          {!solo && choices.some(c => c.ready) && <ForgeSelect className="agent-add" aria-label={t("添加角色", "Add role")} value="" onChange={e => {
            const choice = choices.find(c => c.id === e.target.value);
            if (choice) addMember(choice);
          }}>
            <option value="">{t("＋ 添加角色", "+ Add role")}</option>
            {choices.filter(c => c.ready).map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
          </ForgeSelect>}
        </div>
        {choices.length > 0 ? (
          <div className="codex-model-pills" role="group" aria-label={t("选择参与模型", "Select Models")}>
            {choices.map(choice => {
              const index = members.findIndex(member => choiceId(member) === choice.id);
              return <ForgeButton variant="custom" aria-pressed={index >= 0}
                disabled={!choice.ready && index < 0}
                className={`codex-model-pill${index >= 0 ? " is-selected" : ""}${!choice.ready ? " is-unconfigured" : ""}`}
                key={choice.id} onClick={() => {
                  if (solo && index >= 0) return;
                  if (solo) setMembers([newMember(choice, [])]);
                  else if (index >= 0) setMembers(members.filter((_, i) => i !== index));
                  else addMember(choice);
                }} type="button">
                <TaskModelIcon choice={choice} order={members.length > 1 && index >= 0 ? index + 1 : undefined} />
                <span className="forge-model-option-card__name">{choice.label}</span>
              </ForgeButton>;
            })}
          </div>
        ) : (
          <p className="agent-summary">
            {dev && modelChoices.length > 0
              ? t("并行开发需要已配置的本机 CLI。点击「配置模型」添加。", "Parallel development requires a configured Local CLI. Select Configure models to add one.")
              : t("暂无已配置的模型。点击「配置模型」添加。", "No configured models yet. Select Configure models to add one.")}
          </p>
        )}
        <AgentTeam members={members} choices={choices} mode={mode} pair={pair} readOnly={readOnly} isZh={isZh}
          onChange={team => {
            if (team.some(member => member.role)) setRefine(false);
            setMembers(team);
          }} />
        <ForgeDetails className="agent-options team-options">
          <ForgeSummary>{pair ? t("Token 预算", "Token budget") : views.teamOptions}
            <span>{budget && Number(budget) > 0 ? Number(budget).toLocaleString() + " tokens" : ""}
              {routing && (budget ? " · " : "") + (upgrades ? t(`失败后最多切换成员 ${upgrades} 次`, `Up to ${upgrades} handovers`) : t("不切换", "No handovers"))}
            </span>
          </ForgeSummary>
          <div className="agent-fields">
            {routing && <label data-forge-hint={hints.upgrades}>{t("失败后切换成员次数", "Upgrade limit")}
              <ForgeSelect value={upgrades} onChange={e => setUpgrades(Number(e.target.value))}>
                {[0, 1, 2].map(n => <option key={n} value={n}>{n ? t(`${n} 次`, String(n)) : t("不切换", "Off")}</option>)}
              </ForgeSelect>
            </label>}
            <label data-forge-hint={hints.budget}>{t("每次运行的 Token 预算", "Token budget per run")}
              <ForgeInput type="number" min="1" placeholder={t("不限", "Unlimited")} value={budget}
                onChange={e => setBudget(e.target.value)} />
            </label>
          </div>
          <p className="agent-summary">{t("已上报用量达到预算后，停止发起新的模型调用。进行中的调用可能超出预算。", "Reported usage stops new calls at the limit. Calls in progress can exceed it.")}</p>
          {!pair && <div className="codex-model-section-header">
            <ForgeButton size="xs" data-forge-hint={hints.preset} disabled={disabled} onClick={() => {
              if (!saveLocal(presetKey, selection)) return setMessage(t("保存失败", "Could not save"));
              setPreset(selection);
              setMessage(t("已存到本机", "Saved locally"));
            }}>{preset ? t("更新个人预设", "Update personal preset") : t("保存个人预设", "Save personal preset")}</ForgeButton>
            <span role="status" className="agent-summary">{message}</span>
            {preset && <ForgeButton size="xs" disabled={preset.collaborationMode === "development" && strategy !== "quick"} onClick={() => {
              setMode(preset.collaborationMode);
              setMembers(preset.members);
              setObjective(preset.members[0]?.objective ?? "balanced");
              setUpgrades(preset.members[0]?.maxUpgrades ?? 1);
              setBudget(String(preset.members[0]?.tokenBudget ?? ""));
            }}>{t("载入预设", "Load preset")}</ForgeButton>}
          </div>}
        </ForgeDetails>
      </div>
    </ForgeDialog>, document.body
  );
}
