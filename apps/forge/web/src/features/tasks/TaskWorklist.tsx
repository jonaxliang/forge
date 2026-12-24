import { useState } from "react";
import { ForgeButton, ForgeCheckbox, ForgeDetails, ForgeSelect, ForgeSummary, ForgeTextarea } from "@forge/ui";
import type { Task, RunDirectTaskRequest, TaskCollaborator } from "@forge/sdk";
import { choiceId, newMember, type ModelChoice } from "./task-models";

type Props = {
  task: Task;
  runId: string;
  busy: boolean;
  isZh: boolean;
  onSave?: (decisions: string[]) => void;
  request?: string;
  models: ModelChoice[];
  onRun: (phase: NonNullable<RunDirectTaskRequest["phase"]>, feedback: string, agent?: TaskCollaborator) => void;
};

export function TaskWorklist({ task, runId, busy, isZh, onSave, onRun, models, request }: Props) {
  const t = (zh: string, en: string) => isZh ? zh : en;
  const execution = task.execution;
  const findings = execution?.findings ?? [];
  const open = findings.filter(item => item.status === "open");
  const [ids, select] = useState<string[]>(() => {
    const priorities = request?.toUpperCase().match(/P[012]/g);
    return open.filter(item => priorities ? priorities.includes(item.priority) :
      /都|全部|\ball\b/i.test(request ?? "")).map(item => item.id);
  });
  const [agentId, setAgent] = useState("");
  const current = task.collaborators?.[0];
  const alternatives = current && task.collaborators?.length === 1 && !current.access && !current.scope &&
    !current.tokenBudget && !current.duty && !current.role
    ? models.filter(model => model.ready && model.id !== choiceId(current)) : [];
  const alternate = alternatives.find(model => model.id === agentId);
  const [notes, edit] = useState((execution?.decisions ?? []).join("\n"));
  if (!execution || task.mode !== "direct") return null;
  const read = ["analysis", "plan"].includes(execution.strategy);
  const ready = !busy && !execution.pending.length && !execution.workspace?.applied &&
    ["pending_acceptance", "completed"].includes(task.status);
  const canChange = ready && (read || execution.strategy === "quick");
  const dirty = notes !== (execution.decisions ?? []).join("\n");
  const lines = notes.split("\n").map(s => s.trim()).filter(Boolean);
  const checks = execution.implementation?.commands ?? task.verifyCommands ?? [];
  return <ForgeDetails className="task-worklist" open={read || findings.length > 0}>
    <ForgeSummary>{t("任务清单", "Task checklist")} · {open.length} {t("待处理", "open")} · {execution.decisions?.length ?? 0} {t("条约定", "decisions")}</ForgeSummary>
    {!!open.length && <div className="task-worklist-actions">
      <ForgeButton size="xs" disabled={!ready} onClick={() => select(ids.length === open.length ? [] : open.map(item => item.id))}>
        {ids.length === open.length ? t("取消全选", "Clear selection") : t("全选", "Select all")}
      </ForgeButton>
      {open.some(item => item.priority === "P0") && <ForgeButton size="xs" disabled={!ready}
        onClick={() => select(open.filter(item => item.priority === "P0").map(item => item.id))}>{t("仅选 P0", "Select P0")}</ForgeButton>}
    </div>}
    {findings.map(item => <label key={item.id}>
      {item.status === "open" && <ForgeCheckbox checked={ids.includes(item.id)} disabled={!ready}
        onChange={event => select(event.target.checked ? [...ids, item.id] : ids.filter(id => id !== item.id))} />}
      <span><strong>{item.id} · {item.priority}</strong> {item.title}
        {item.sourceRun === runId && <strong> · {t("新增", "New")}</strong>}
        {item.lastRun === runId && item.status === "open" && <strong> · {t("仍存在", "Still open")}</strong>}
        {item.status !== "open" && <strong> · {item.status === "reported" ? t("待复查", "Needs recheck") :
          item.lastRun === runId ? t("复查通过", "Rechecked") : t("此前已解决", "Previously resolved")}</strong>}
        {item.evidence && <small>{item.evidence}</small>}
      </span>
    </label>)}
    {canChange && alternatives.length > 0 && (open.length > 0 || (read && !findings.length)) &&
      <label>{t("本轮实施", "Implement with")}
        <ForgeSelect value={agentId} onChange={event => setAgent(event.target.value)}>
          <option value="">{current?.label}</option>
          {alternatives.map(model => <option key={model.id} value={model.id}>{model.label}</option>)}
        </ForgeSelect>
      </label>}
    {canChange && <div className="task-worklist-actions">
      {(open.length > 0 || (read && !findings.length)) && <ForgeButton size="sm" disabled={dirty || (!!findings.length && !ids.length)}
        onClick={() => onRun({ action: "implement", runId, ids }, ids.length
          ? t("仅实施所选项 ", "Implement only ") + ids.join(", ")
          : t("按上一轮方案实施并验证。", "Implement and verify the preceding plan."), alternate ? newMember(alternate, []) : undefined)}>
        {ids.length ? t("实施所选", "Implement selected") + " (" + ids.length + ")" : t("按方案实施", "Implement plan")}
      </ForgeButton>}
      {!request && <ForgeButton size="sm" disabled={dirty} onClick={() => onRun({ action: "inspect", runId },
        t("只读复查已有问题，检查同类问题和新增风险，给出证据。", "Recheck known issues and look for related or new risks. Report evidence without edits."))}>
        {t("只读复查", "Recheck")}
      </ForgeButton>}
    </div>}
    {canChange && (open.length > 0 || read) && <small>{t("实施将允许写入", "Implementation permits edits in ")}
      {(execution.implementation?.isolated ?? execution.isolated) ? t("隔离工作树", "an isolated worktree") : t("项目目录", "the project directory")}
      {execution.setupCommand && execution.implementation?.isolated && " · " + execution.setupCommand}
      {checks.length > 0 && " · " + checks.join(" · ")}</small>}
    {onSave && <ForgeDetails>
      <ForgeSummary>{t("跨轮保留的约定", "Pinned decisions")}</ForgeSummary>
      <ForgeTextarea aria-label={t("任务约定", "Task decisions")} rows={3} value={notes} disabled={!ready}
        placeholder={t("每行一条，后续执行会沿用。", "One per line. Included in future runs.")}
        onChange={event => edit(event.target.value)} />
      <ForgeButton size="xs" disabled={!ready || !dirty || lines.length > 20 || lines.some(line => line.length > 500)}
        onClick={() => onSave(lines)}>{t("保存约定", "Save decisions")}</ForgeButton>
      <small>{t("最多 20 条，每条 500 字", "Up to 20 decisions, 500 characters each")}</small>
    </ForgeDetails>}
  </ForgeDetails>;
}
