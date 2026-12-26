import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { getLocalCliPreset } from "@forge/core";
import {
  changeAutomation, listAutomations, type AutomationCommand, type AutomationConfig,
  type AutomationEntry, type Project
} from "@forge/sdk";
import type { ModelChoice } from "./task-models";
import { ForgeAlert, ForgeButton, ForgeCheckbox, ForgeDialog, ForgeForm, ForgeInput, ForgeSelect, ForgeTextarea } from "@forge/ui";
import { getMessages, type Locale } from "../../i18n";
import { userError } from "../../shared/user-error";

const defaults: AutomationConfig = {
  name: "", goal: "", intervalMinutes: 360, mode: "review", modelConfigId: null, notify: "changes"
};

type Props = {
  project: Project;
  locale: Locale;
  models: ModelChoice[];
  templates: { id: string; name: string }[];
  version: number;
};

export function Automations({ project, locale, models, templates, version }: Props) {
  const zh = locale === "zh";
  const copy = getMessages(locale).taskViews;
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AutomationEntry[]>([]);
  const [selected, select] = useState("");
  const [draft, edit] = useState<AutomationConfig | null>(null);
  const [authorized, authorize] = useState(false);
  const [template, setTemplate] = useState("");
  const [removing, remove] = useState(false);
  const [pendingOnly, setPendingOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [revision, refresh] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const current = items.find(a => a.id === selected);
  const unread = items.reduce((n, a) => n + a.unread, 0);
  const running = current?.runs.some(r => r.status === "running");
  const pending = current?.runs.filter(r => r.result.mode === "review" && r.result.findings.some(f => !f.decision)) ?? [];
  const time = (iso: string) => new Date(iso).toLocaleString(zh ? "zh-CN" : "en-US");
  const frequency = (minutes: number) => minutes % 60 === 0
    ? (zh ? `每 ${minutes / 60} 小时` : `Every ${minutes / 60} h`)
    : (zh ? `每 ${minutes} 分钟` : `Every ${minutes} min`);

  useEffect(() => {
    let active = true;
    listAutomations(project.id, open).then(data => {
      if (active && Array.isArray(data)) {
        setItems(data);
        setLoaded(true);
      }
    }).catch(cause => { if (active && open) setError(userError(cause, locale)); });
    return () => { active = false; };
  }, [project.id, open, revision, version, locale]);

  function reset() {
    remove(false);
    setPendingOnly(false);
    edit(null);
    authorize(false);
    setError("");
  }

  async function submit(command: AutomationCommand) {
    setBusy(true);
    setError("");
    try {
      const result = await changeAutomation(project.id, command);
      if (command.op === "save") select(result.id);
      if (command.op === "delete") select("");
      reset();
      refresh(n => n + 1);
    } catch (cause) {
      setError(userError(cause, locale));
    } finally {
      setBusy(false);
    }
  }

  const selectedModel = models.find(m => draft?.modelConfigId ? m.modelConfigId === draft.modelConfigId :
    !m.modelConfigId && m.executorType === draft?.executorType && m.localCliPreset == draft.localCliPreset);
  const cli = (selectedModel?.executorType ?? project.defaultExecutorType) === "local-cli";
  const save = draft && draft.name.trim() && draft.goal.trim() &&
    (draft.mode !== "execute" || (authorized && selectedModel?.executorType === "local-cli" && project.workspacePath));

  return <>
    <ForgeButton size="sm" onClick={() => { reset(); select(""); setOpen(true); }}>
      {copy.automations}
      <span aria-live="polite">{unread > 0 && (zh ? ` · ${unread} 条新提醒` : ` · ${unread} new`)}</span>
    </ForgeButton>
    {open && createPortal(<ForgeDialog open size="lg" eyebrow={project.name}
      title={draft ? (selected ? (zh ? "编辑自动化任务" : "Edit automation") : copy.newAutomation)
        : current?.config.name ?? copy.automations}
      closeLabel={zh ? "关闭" : "Close"} onClose={() => { if (!busy) setOpen(false); }}
      footer={draft ? <>
        <ForgeButton disabled={busy} onClick={reset}>{copy.cancel}</ForgeButton>
        <ForgeButton variant="ember" type="submit" form="automation-form" disabled={busy || !save}>
          {zh ? "保存" : "Save"}
        </ForgeButton>
      </> : current ? <ForgeButton disabled={busy} onClick={() => { reset(); select(""); }}>
        {zh ? "返回列表" : "Back to list"}
      </ForgeButton> : <ForgeButton variant="ember" onClick={() => { reset(); edit(defaults); }}>
        {copy.newAutomation}
      </ForgeButton>}>
      <div className="automation-content" aria-busy={busy}>
        {error && <ForgeAlert tone="danger">{error}</ForgeAlert>}
        {draft ? <ForgeForm id="automation-form" className="forge-dialog-form task-settings-form" onSubmit={event => {
          event.preventDefault();
          if (save && !busy) void submit({ op: "save", id: selected || undefined, config: draft,
            authorize: draft.mode === "execute" ? project.workspacePath ?? undefined : undefined });
        }}>
          <div className="forge-form-primary">
            <label className="forge-form-primary-field">{zh ? "名称" : "Name"}
              <ForgeInput autoFocus required maxLength={120} value={draft.name} onChange={e => edit({ ...draft, name: e.target.value })} />
            </label>
            <label className="forge-form-primary-field">{zh ? "持续目标" : "Recurring goal"}
              <ForgeTextarea required rows={4} maxLength={12000} value={draft.goal}
                placeholder={zh ? "要检查什么？哪些变化值得提醒？允许采取哪些行动？" : "What should be checked, reported or acted on?"}
                onChange={e => { authorize(false); edit({ ...draft, goal: e.target.value }); }} />
            </label>
          </div>

          <div className="forge-form-secondary">
            <div className="forge-form-section-head">
              <span className="forge-form-section-title">{zh ? "调度与执行" : "Schedule & executor"}</span>
              <span className="forge-form-section-tag">{frequency(draft.intervalMinutes)}</span>
            </div>
            <div className="forge-form-grid">
              <label>{zh ? "执行间隔（分钟，至少 5 分钟）" : "Interval in minutes (minimum 5)"}
                <ForgeInput required type="number" min={5} max={525600} value={draft.intervalMinutes || ""}
                  onChange={e => edit({ ...draft, intervalMinutes: Number(e.target.value) })} />
              </label>
              <label>{zh ? "执行模型" : "Executor"}
                <ForgeSelect value={selectedModel?.id ?? ""} onChange={e => {
                  const model = models.find(m => m.id === e.target.value);
                  authorize(false); edit({ ...draft, modelConfigId: model?.modelConfigId ?? null,
                    executorType: model?.executorType, localCliPreset: model?.localCliPreset });
                }}>
                  <option value="">{zh ? "项目默认" : "Project default"}</option>
                  {models
                    .filter(
                      (m) =>
                        (m.ready || m.id === selectedModel?.id) &&
                        (m.executorType === "model-api" ||
                          Boolean(getLocalCliPreset(m.localCliPreset)?.readOnlyArgs))
                    )
                    .map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
                </ForgeSelect>
              </label>
            </div>
            <small>{zh ? "需保持 Forge 服务运行，恢复后最多补跑一次。" : "Keep Forge running. Missed runs are combined into one."}{" "}
              {cli ? (zh ? "支持具备只读能力的本地 CLI，工具和联网能力取决于本机配置。" : "Supports read-only capable Local CLIs; available tools and network access depend on your local setup.")
                : (zh ? "模型 API 仅处理文本，无法读取工作区或实时检索。" : "Model API is text-only, without workspace or live search.")}</small>
          </div>

          <div className="forge-form-secondary">
            <div className="forge-form-section-head">
              <span className="forge-form-section-title">{zh ? "权限与提醒" : "Permissions & notifications"}</span>
            </div>
            <div className="forge-form-grid">
              <label>{zh ? "决策权限" : "Permissions"}
                <ForgeSelect value={draft.mode} onChange={e => {
                  authorize(false); edit({ ...draft, mode: e.target.value as AutomationConfig["mode"] });
                }}>
                  <option value="report">{zh ? "只读 · 仅汇报" : "Read only · Report"}</option>
                  <option value="review">{zh ? "只读 · 提出建议，等我确认" : "Read only · Ask me to decide"}</option>
                  <option value="execute">{zh ? "授权自动执行" : "Act automatically"}</option>
                </ForgeSelect>
              </label>
              <label>{zh ? "提醒策略" : "Notify me"}
                <ForgeSelect value={draft.notify} onChange={e => edit({ ...draft, notify: e.target.value as AutomationConfig["notify"] })}>
                  <option value="changes">{zh ? "有新发现或执行失败时" : "New findings or failures"}</option>
                  <option value="always">{zh ? "每次执行后" : "After every run"}</option>
                  <option value="never">{zh ? "不提醒" : "Never"}</option>
                </ForgeSelect>
              </label>
            </div>
            {draft.mode === "execute" && <ForgeAlert tone="warning">
              {selectedModel?.executorType !== "local-cli" || !project.workspacePath
                ? (zh ? "请指定本地 CLI 模型并绑定项目目录。" : "Select a local CLI and bind a workspace.")
                : <label><ForgeCheckbox checked={authorized} onChange={e => authorize(e.target.checked)} />
                  {selectedModel.localCliPreset === "claude"
                    ? (zh ? "允许定时修改项目文件" : "Allow scheduled file edits")
                    : (zh ? "允许定时修改项目文件并在工作区运行命令" : "Allow scheduled file edits and workspace commands")} · {project.workspacePath}</label>}
            </ForgeAlert>}
            <small>{zh ? "提醒显示在侧栏。可在设置 → 项目自动化中订阅飞书通知。" : "Sidebar alerts. Subscribe in Settings → Project automation for Feishu."}</small>
          </div>
        </ForgeForm> : !current ? <>
          {loaded && !items.length && <p>{zh ? "暂无自动化任务。创建后可随时试运行或暂停。" : "No automations yet. Create one to run it now or on a schedule."}</p>}
          {items.map(item => <div className="automation-card" key={item.id}>
            <strong>{item.config.name}</strong>
            <small>{frequency(item.config.intervalMinutes)} · {item.enabled ? (zh ? "下次 " : "Next ") + time(item.nextAt) : (zh ? "已暂停" : "Paused")}</small>
            <div><ForgeButton size="sm" onClick={() => { reset(); select(item.id); }}>
              {copy.runHistory} · {item.runs.length}{item.unread ? (zh ? `（${item.unread} 条新提醒）` : ` (${item.unread} new)`) : ""}
            </ForgeButton></div>
          </div>)}
        </> : <>
          <p>{current.config.goal}</p>
          <small>{frequency(current.config.intervalMinutes)} · {current.enabled ? (zh ? "下次 " : "Next ") + time(current.nextAt) : (zh ? "已暂停" : "Paused")}</small>
          <div className="automation-actions">
            <ForgeButton size="sm" variant="ember" disabled={busy || running} onClick={() => submit({ op: "run", id: selected })}>
              {running ? copy.running : zh ? "立即执行" : "Run now"}
            </ForgeButton>
            <ForgeButton size="sm" disabled={busy} onClick={() => submit({ op: "enable", id: selected, enabled: !current.enabled })}>
              {current.enabled ? zh ? "暂停" : "Pause" : zh ? "恢复" : "Resume"}
            </ForgeButton>
            <ForgeButton size="sm" disabled={busy || running} onClick={() => edit(current.config)}>{zh ? "编辑" : "Edit"}</ForgeButton>
            <ForgeButton size="sm" variant="danger" disabled={busy || running} onClick={() => remove(true)}>{zh ? "删除" : "Delete"}</ForgeButton>
          </div>
          {removing && <ForgeAlert tone="warning">
            {zh ? "永久删除此任务和全部执行历史？" : "Delete this automation and all its runs permanently?"}
            <div className="automation-actions">
              <ForgeButton disabled={busy} onClick={() => remove(false)}>{copy.cancel}</ForgeButton>
              <ForgeButton variant="danger-confirm" disabled={busy || running} onClick={() => submit({ op: "delete", id: selected })}>{zh ? "确认删除" : "Confirm delete"}</ForgeButton>
            </div>
          </ForgeAlert>}
          <div className="automation-actions"><strong>{copy.runHistory} · {current.runs.length}</strong>
            {!!pending.length && <ForgeButton size="xs" active={pendingOnly} aria-pressed={pendingOnly}
              onClick={() => setPendingOnly(!pendingOnly)}>
              {copy.attention} · {pending.length}
            </ForgeButton>}
            {!!current.unread && <ForgeButton size="xs" disabled={busy} onClick={() => submit({ op: "read", id: selected })}>
              {zh ? "全部标为已读" : "Mark all read"}
            </ForgeButton>}
          </div>
          {(pendingOnly && pending.length ? pending : current.runs).map(run => <article key={run.id} className="automation-card">
            <strong>{run.unread && (zh ? "未读 · " : "New · ")}{time(run.startedAt)} · {run.status === "running" ? copy.running
              : run.status === "failed" ? zh ? "失败" : "Failed" : zh ? "成功" : "Succeeded"}</strong>
            <small>{run.result.executor} {run.finishedAt && ` · ${Math.max(0, Math.round((Date.parse(run.finishedAt) - Date.parse(run.startedAt)) / 1000))}s`}</small>
            <p>{run.status === "failed" ? userError(run.result.summary, locale) : run.result.summary}</p>
            {run.status === "failed" && run.result.mode === "execute" &&
              <small>{zh ? "重试前请检查工作区是否已有变更。" : "Check for changes before retrying."}</small>}
            {run.result.findings.map(f => {
              const decide = (decision: "task" | "requirement" | "dismiss") => submit({
                op: "decide", id: selected, runId: run.id, key: f.key, decision, workflowFileId: template || undefined
              });
              return <section key={f.key}>
                <strong>{f.title}</strong><p>{f.action}</p>
                {run.result.mode === "review" && (f.decision ? <small>
                  {f.decision === "task" ? zh ? "已创建任务" : "Task created" : f.decision === "requirement" ? zh ? "已创建需求" : "Requirement created" : zh ? "已忽略" : "Dismissed"}
                </small> : <div className="automation-actions">
                  <ForgeButton size="sm" disabled={busy} onClick={() => decide("task")}>{zh ? "创建任务" : "Create task"}</ForgeButton>
                  <ForgeButton size="sm" disabled={busy} onClick={() => decide("dismiss")}>{zh ? "忽略" : "Dismiss"}</ForgeButton>
                  <label>{zh ? "工作流模板" : "Workflow template"}
                    <ForgeSelect value={template} onChange={e => setTemplate(e.target.value)}>
                      <option value="">{zh ? "选择模板" : "Choose template"}</option>
                      {templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </ForgeSelect>
                  </label>
                  <ForgeButton size="sm" disabled={busy || !template} onClick={() => decide("requirement")}>{zh ? "创建需求" : "Create requirement"}</ForgeButton>
                </div>)}
              </section>;
            })}
          </article>)}
        </>}
      </div>
    </ForgeDialog>, document.body)}
  </>;
}
