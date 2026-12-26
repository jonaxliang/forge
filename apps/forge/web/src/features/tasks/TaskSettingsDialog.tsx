import type { ProjectGitStatus } from "@forge/sdk";
import {
  ForgeAlert, ForgeButton, ForgeCheckbox, ForgeDetails, ForgeDialog,
  ForgeForm, ForgeInput, ForgeSelect, ForgeSummary, ForgeTextarea
} from "@forge/ui";
import { useId, useState } from "react";
import { createPortal } from "react-dom";
import { getMessages } from "../../i18n";
import { userError } from "../../shared/user-error";

type Settings = {
  customTitle: string;
  isolated: boolean;
  snapshot: boolean;
  setupCommand: string;
  commands: string;
  previewUrl: string;
  previewSelector: string;
};

function isLocalPreview(value: string) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
      !url.username && !url.password;
  } catch {
    return false;
  }
}

export function TaskSettingsDialog({
  locale, initial, gitStatus, usesCli, readOnly, invalidPair, onApply, onClose
}: {
  locale: "zh" | "en";
  initial: Settings;
  gitStatus: ProjectGitStatus | null;
  usesCli: boolean;
  readOnly: boolean;
  invalidPair: boolean;
  onApply: (settings: Settings, saveDefaults: boolean) => Promise<void>;
  onClose: () => void;
}) {
  const zh = locale === "zh";
  const { taskViews: copy, taskHints: hints } = getMessages(locale);
  const formId = useId();
  const [draft, setDraft] = useState(initial);
  const [saveDefaults, setSaveDefaults] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const commands = draft.commands.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const showWorkspace = !readOnly && gitStatus?.isGitRepo && (usesCli || commands.length > 0);
  const previewUrl = draft.previewUrl.trim();

  function change(values: Partial<Settings>) {
    if (saving) return;
    setDraft(current => ({ ...current, ...values }));
    setError("");
  }

  async function apply() {
    if (saving) return;
    if (previewUrl && !isLocalPreview(previewUrl)) {
      setError(copy.invalidPreview);
      return;
    }
    setSaving(true);
    try {
      await onApply({ ...draft, previewUrl, previewSelector: previewUrl ? draft.previewSelector.trim() : "" }, saveDefaults);
    } catch (cause) {
      setError(userError(cause, locale));
      setSaving(false);
    }
  }

  return createPortal(
    <ForgeDialog open title={copy.taskSettings} onClose={() => { if (!saving) onClose(); }}
      closeLabel={zh ? "关闭任务设置" : "Close task settings"}
      footer={<>
        <ForgeButton disabled={saving} onClick={onClose}>{copy.cancel}</ForgeButton>
        <ForgeButton variant="ember" type="submit" form={formId} disabled={saving}>
          {saving ? (zh ? "保存中…" : "Saving…") : copy.apply}
        </ForgeButton>
      </>}>
      <ForgeForm id={formId} className="forge-dialog-form task-settings-form" aria-busy={saving}
        onSubmit={event => { event.preventDefault(); void apply(); }}
        onKeyDown={event => {
          if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.currentTarget.requestSubmit();
          }
        }}>
        <div className="forge-form-primary">
          <label className="forge-form-primary-field">
            {zh ? "任务标题" : "Task title"}
            <ForgeInput value={draft.customTitle} onChange={e => change({ customTitle: e.target.value })}
              placeholder={zh ? "留空则使用任务描述首行" : "Use first prompt line"} />
          </label>
          {!readOnly && <div>
            <label className="forge-form-primary-field" data-forge-hint={hints.verify}>
              {zh ? "自动验证命令" : "Verify command"}
              <ForgeTextarea rows={2} value={draft.commands} onChange={e => change({ commands: e.target.value })}
                placeholder={zh ? "执行后自动运行，每行一条命令" : "Run after execution, one command per line"} />
            </label>
            {!!gitStatus?.suggestedVerifyCommands?.length && (
              <div className="detected-verify-pills" data-testid="detected-verify-chips">
                {gitStatus.suggestedVerifyCommands.map(cmd => {
                  const active = commands.includes(cmd);
                  return <ForgeButton key={cmd} type="button" size="xs" active={active} aria-pressed={active}
                    onClick={() => change({ commands: (active ? commands.filter(line => line !== cmd) : [...commands, cmd]).join("\n") })}>
                    <code>{cmd}</code>
                  </ForgeButton>;
                })}
              </div>
            )}
          </div>}
        </div>

        {showWorkspace && (
          <div className="forge-form-secondary">
            <div className="forge-form-section-head">
              <span className="forge-form-section-title">
                {zh ? "执行目录" : "Execution workspace"}
              </span>
              <span className="forge-form-section-tag">
                {!draft.isolated ? (zh ? "当前目录 · 非 Worktree" : "Current · No Worktree") : draft.snapshot ? (zh ? "Worktree · 含未提交" : "Worktree · Snapshot") : (zh ? "Worktree · 仅 HEAD" : "Worktree · HEAD")}
              </span>
            </div>
            <label data-forge-hint={!draft.isolated ? hints.current : draft.snapshot ? hints.snapshot : hints.head}>
              {zh ? "任务在哪个目录执行" : "Workspace"}
              <ForgeSelect value={!draft.isolated ? "current" : draft.snapshot ? "snapshot" : "head"}
                onChange={e => change({ isolated: e.target.value !== "current", snapshot: e.target.value === "snapshot" })}>
                <option value="snapshot">{zh ? "独立目录（Worktree · 包含未提交修改）" : "Isolated (Worktree · include uncommitted changes)"}</option>
                <option value="head">{zh ? "独立目录（Worktree · 从最新提交开始）" : "Isolated (Worktree · latest commit only)"}</option>
                <option value="current">{zh ? "直接修改当前目录（非 Worktree）" : "Edit current directory (No Worktree)"}</option>
              </ForgeSelect>
            </label>
            {draft.isolated && <label data-forge-hint={hints.setup}>
              {zh ? "独立目录初始化命令（仅首次）" : "Worktree setup command (once)"}
              <ForgeInput value={draft.setupCommand} onChange={e => change({ setupCommand: e.target.value })}
                placeholder="pnpm install --frozen-lockfile" />
            </label>}
          </div>
        )}

        <div className="forge-form-secondary">
          <ForgeDetails open={Boolean(initial.previewUrl)}>
            <ForgeSummary>{copy.preview}</ForgeSummary>
            <small>{zh ? "请先在任务目录启动服务。执行前后会截取桌面和手机画面。" : "Start the server in the task directory for desktop and mobile captures before and after execution."}</small>
            <label>
              {zh ? "本地预览地址" : "Local preview URL"}
              <ForgeInput type="url" value={draft.previewUrl} placeholder="http://localhost:8666/tasks"
                onChange={e => change({ previewUrl: e.target.value })} />
            </label>
            {previewUrl && <label data-forge-hint={hints.selector}>
              {zh ? "验证时应可见的元素（CSS）" : "Required visible element (CSS)"}
              <ForgeInput value={draft.previewSelector} onChange={e => change({ previewSelector: e.target.value })}
                placeholder='[data-testid="task-list"]' />
            </label>}
          </ForgeDetails>
        </div>

        <div className="task-settings-defaults">
          <label>
            <ForgeCheckbox disabled={invalidPair || saving} checked={saveDefaults} onChange={e => setSaveDefaults(e.target.checked)} />
            {zh ? "保存为项目默认" : "Save project defaults"}
          </label>
          <small>{copy.defaultsHint}</small>
        </div>
      </ForgeForm>
      {error && <ForgeAlert tone="danger">{error}</ForgeAlert>}
    </ForgeDialog>, document.body
  );
}
