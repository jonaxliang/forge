import { getLocalCliPreset } from "@forge/core";
import { useState } from "react";
import { createPortal } from "react-dom";
import type { TaskCollaborationMode, TaskCollaborator, TaskStrategy } from "@forge/sdk";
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
  initial, locale, modelChoices, onApply, onClose, onOpenSettings, editing, busy
}: {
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
  const readOnly = initial.strategy === "analysis" || initial.strategy === "plan";
  const choices = modelChoices.filter(choice => !dev || choice.executorType === "local-cli");

  function addMember(choice: ModelChoice) {
    const tier = members.length === 1 ? "powerful" : members.length ? "fast" : "standard";
    setMembers([...members, { ...newMember(choice, members), tier }]);
  }

  function switchMode(next: TaskCollaborationMode) {
    setMode(next);
    if (next === "single") setMembers(current => current.slice(0, 1));
    else if (next !== "smart") {
      const candidates = modelChoices.filter(choice => next !== "development" || choice.executorType === "local-cli");
      setMembers(current => ensurePair(current, candidates));
    }
  }

  const normalized = members.map((member, index): TaskCollaborator => ({
    ...member, model: member.model?.trim() || undefined,
    role: pair || solo ? null : member.role?.trim() || null,
    scope: dev ? member.scope?.map(s => s.trim().replace(/\/+$/, "")).filter(Boolean) : undefined,
    tier: smart ? member.tier ?? "standard" : undefined,
    duty: smart ? member.duty : undefined,
    condition: smart ? member.condition : undefined,
    access: dev ? "write" : mode === "parallel" || pair && index === 1 ||
      smart && (member.duty === "review" || member.duty === "plan") ? undefined : member.access,
    objective: smart && index === 0 ? objective : undefined,
    maxUpgrades: smart && index === 0 ? upgrades : undefined,
    tokenBudget: index === 0 && budget ? Number(budget) : undefined
  }));
  const selection = { strategy: initial.strategy, collaborationMode: mode, members: normalized };
  const paths = normalized.flatMap(item => item.scope ?? []);
  const error = !members.length ? t("请选择一个可用的 Agent。", "Select an available agent.")
    : pair && members.length !== 2 ? t("配对评审需要两位 Agent", "Paired review requires two agents")
    : !solo && !smart && members.length < 2 ? t("请选择至少两位 Agent", "Select at least two agents")
    : members.some(item => !choices.some(choice => choice.id === choiceId(item) && choice.ready))
      ? t("有执行器不可用，请重新选择", "Replace unavailable agents")
    : normalized.some((item, index) => (readOnly || mode === "parallel" || pair && index === 1 ||
        item.access === "read" || item.duty === "plan" || item.duty === "review" ||
        initial.strategy === "loop" && !smart) &&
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
      paths.some((path, i) => /(^|\/)\.{1,2}(\/|$)|^\/|[*?]/.test(path) ||
        paths.some((other, j) => i !== j && (path === other || path.startsWith(other + "/")))))
      ? t("为每位成员指定互不重叠的相对路径，不支持通配符", "Assign distinct relative paths without overlap or wildcards")
    : null;
  const disabled = !!error || !members.length || busy;
  const hint = smart ? !routing ? views.smartSingleHint
    : members.every(member => (member.tier ?? "standard") === (members[0]?.tier ?? "standard"))
      ? t("成员档位相同。设置不同的能力档位，方便按任务难度选择模型。", "All agents share a tier. Choose different tiers to route by difficulty.")
    : objective === "quality" ? t("优先用强力模型执行，有合适的成员时再独立评审。", "Prefer a powerful model and an independent review when available.")
    : objective === "speed" ? t("普通任务优先用轻量模型，跳过自动规划。", "Favor fast models for routine work and skip automatic planning.")
    : objective === "cost" ? t("普通任务优先用轻量模型，复杂任务按需规划。", "Favor fast models for routine work and plan complex tasks as needed.")
    : views.smartTeamHint
    : dev ? t("每位成员在独立工作树中修改指定路径，合并后统一验证。", "Each agent edits its own paths in a separate worktree. Checks run after merge.")
    : pair ? t("第一位执行，第二位只读评审。", "The first agent implements. The second reviews read-only.")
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
        {(mode === "parallel" || dev) && initial.strategy === "quick" &&
          <ForgeSelect aria-label={t("并行方式", "Parallel method")} value={mode}
            onChange={event => switchMode(event.target.value === "development" ? "development" : "parallel")}>
            <option value="parallel">{t("并行探索 · 独立提案，首位汇总", "Explore · first agent synthesizes")}</option>
            <option value="development">{views.development} · {t("分目录修改，合并验证", "Git Worktree")}</option>
          </ForgeSelect>}
        <div className="agent-summary" aria-live="polite">{members.length > 0 && hint}</div>
        <div className="codex-model-section-header agent-picker-heading">
          <strong>{solo ? t("选择 Agent", "Choose agent") : t("参与成员", "Agents")}</strong>
          <ForgeButton size="xs" variant="ghost" onClick={onOpenSettings}>{t("配置模型", "Configure models")}</ForgeButton>
          {!solo && <ForgeSelect className="agent-add" aria-label={t("添加角色", "Add role")} value="" onChange={e => {
            const choice = choices.find(c => c.id === e.target.value);
            if (choice) addMember(choice);
          }}>
            <option value="">{t("＋ 添加角色", "+ Add role")}</option>
            {choices.filter(c => c.ready).map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
          </ForgeSelect>}
        </div>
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
        <AgentTeam members={members} choices={choices} mode={mode} pair={pair} isZh={isZh} onChange={setMembers} />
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
            {preset && <ForgeButton size="xs" disabled={preset.collaborationMode === "development" && initial.strategy !== "quick"} onClick={() => {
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
