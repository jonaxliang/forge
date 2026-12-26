import {
  ForgeAlert, ForgeButton, ForgeCheckbox, ForgeDetails, ForgeDialog, ForgeForm,
  ForgeInput, ForgeSelect, ForgeSummary, ForgeTextarea
} from "@forge/ui";
import { createPortal } from "react-dom";
import { WorkspaceIcon } from "../../shared/components/WorkspaceIcon";
import { userError } from "../../shared/user-error";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  createProjectPublisher,
  createProjectTrigger,
  deleteProjectPublisher,
  deleteProjectTrigger,
  fireProjectTrigger,
  listProjectPublishers,
  listProjectTriggers,
  testProjectPublisher,
  updateProject,
  type AutonomyMode,
  type Project,
  type ProjectPublisher,
  type ProjectTrigger,
  type PublisherEvent,
  type PublisherKind,
  type TriggerKind,
  type WorkflowFileMetadata
} from "@forge/sdk";

type ProjectIntegrationsPanelProps = {
  locale: "zh" | "en";
  project: Project | null;
  hasProjects?: boolean;
  onProjectAction?: (action: "project" | "projects") => void;
  workflowFiles: WorkflowFileMetadata[];
  onProjectUpdated: (project: Project) => void;
  onRefreshWorkspace: () => Promise<void>;
};

type Section = "incoming" | "outgoing" | "workspace";

type Confirmation = {
  title: string;
  message: string;
  label: string;
  danger?: boolean;
  run: () => Promise<void>;
};

export function ProjectIntegrationsPanel({
  locale,
  project,
  hasProjects = false,
  onProjectAction,
  workflowFiles,
  onProjectUpdated,
  onRefreshWorkspace
}: ProjectIntegrationsPanelProps) {
  const isZh = locale === "zh";
  const eventNames: Record<PublisherEvent, string> = {
    "automation.notification": isZh ? "自动化任务提醒" : "Automation notification",
    "requirement.completed": isZh ? "自动执行的需求完成" : "Automated Requirement completed",
    "task.completed": isZh ? "任务工作流运行成功" : "Task workflow succeeded",
    "task.accepted": isZh ? "直接任务已完成" : "Direct task completed",
    "node.reviewing": isZh ? "节点待评审" : "Node awaiting review",
    "node.blocked": isZh ? "节点受阻" : "Node blocked",
    "run.failed": isZh ? "工作流运行失败" : "Workflow Run failed"
  };
  const sourceNames: Record<TriggerKind, string> = {
    github: "GitHub Issues / PR",
    feishu: isZh ? "飞书事件" : "Feishu events",
    webhook: "JSON Webhook",
    cron: isZh ? "定时计划" : "Schedule"
  };
  const destinations: Record<PublisherKind, string> = {
    "feishu-webhook": isZh ? "飞书机器人 Webhook 卡片" : "Feishu bot",
    webhook: "HTTP Webhook",
    "github-pr": "GitHub PR"
  };
  const [editor, setEditor] = useState<Section | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [workspacePath, setWorkspacePath] = useState(project?.workspacePath ?? "");
  const [autonomyMode, setAutonomyMode] = useState<AutonomyMode>(
    project?.autonomyMode ?? "manual"
  );
  const [triggers, setTriggers] = useState<ProjectTrigger[]>([]);
  const [publishers, setPublishers] = useState<ProjectPublisher[]>([]);
  const [notice, setNotice] = useState<{
    section: Section;
    tone: "info" | "success" | "danger";
    text: string;
  } | null>(null);

  // Trigger form
  const [triggerName, setTriggerName] = useState("");
  const [triggerKind, setTriggerKind] = useState<TriggerKind>("github");
  const [triggerCron, setTriggerCron] = useState("0 9 * * 1-5");
  const [triggerWorkflowFileId, setTriggerWorkflowFileId] = useState(
    workflowFiles[0]?.id ?? ""
  );
  const [triggerAutoLoop, setTriggerAutoLoop] = useState(false);
  const [instructions, setInstructions] = useState("");

  // Publisher form
  const [publisherName, setPublisherName] = useState("");
  const [publisherKind, setPublisherKind] =
    useState<PublisherKind>("feishu-webhook");
  const [publisherWebhookUrl, setPublisherWebhookUrl] = useState("");
  const [publisherBaseBranch, setPublisherBaseBranch] = useState("main");
  const [publisherGithubRepo, setPublisherGithubRepo] = useState("");
  const [publisherEvents, setPublisherEvents] = useState<PublisherEvent[]>([
    "requirement.completed",
    "node.reviewing",
    "node.blocked"
  ]);

  useEffect(() => {
    setWorkspacePath(project?.workspacePath ?? "");
    setAutonomyMode(project?.autonomyMode ?? "manual");
  }, [project?.id, project?.workspacePath, project?.autonomyMode]);

  useEffect(() => {
    if (!workflowFiles.some(file => file.id === triggerWorkflowFileId)) {
      setTriggerWorkflowFileId(workflowFiles[0]?.id ?? "");
    }
  }, [workflowFiles, triggerWorkflowFileId]);

  useEffect(() => {
    if (!project?.id) {
      setTriggers([]);
      setPublishers([]);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setLoadFailed(false);
    void Promise.all([
      listProjectTriggers(project.id),
      listProjectPublishers(project.id)
    ])
      .then(([nextTriggers, nextPublishers]) => {
        if (!cancelled) {
          setTriggers(nextTriggers);
          setPublishers(nextPublishers);
        }
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [project?.id, attempt]);

  if (!project) {
    return (
      <section className="settings-section settings-empty-state">
        <p className="form-helper">
          {hasProjects
            ? isZh
              ? "请先选择一个项目，再设置自动化规则。"
              : "Select a Project to configure automation rules."
            : isZh
              ? "还没有项目。先创建一个项目，再设置自动化规则。"
              : "No Projects yet. Create a Project to configure automation rules."}
        </p>
        {onProjectAction ? (
          <ForgeButton
            variant={hasProjects ? "secondary" : "ember"}
            onClick={() => onProjectAction(hasProjects ? "projects" : "project")}
            type="button"
          >
            {hasProjects
              ? isZh ? "管理所有项目" : "Manage all Projects"
              : isZh ? "新建项目" : "New Project"}
          </ForgeButton>
        ) : null}
      </section>
    );
  }

  async function perform(section: Section, fallback: string, action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      await action();
    } catch (error) {
      setNotice({ section, tone: "danger", text: userError(error, locale, fallback) });
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveProjectWorkspace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!project) return;
    return perform("workspace", isZh ? "保存工作目录失败" : "Failed to save workspace", async () => {
      const updated = await updateProject(project.id, {
        autonomyMode,
        workspacePath: workspacePath.trim() || null
      });
      onProjectUpdated(updated);
      setEditor(null);
      setNotice({
        section: "workspace",
        tone: "success",
        text: isZh ? "项目工作区与自治策略已保存。" : "Project workspace and autonomy settings saved."
      });
    });
  }

  async function handleCreateTrigger(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!project || !triggerName.trim() || !triggerWorkflowFileId) return;
    return perform("incoming", isZh ? "创建触发器失败" : "Failed to create trigger", async () => {
      const created = await createProjectTrigger(project.id, {
        autoLoop: triggerAutoLoop,
        cronExpression: triggerKind === "cron" ? triggerCron.trim() : null,
        kind: triggerKind,
        requirementBodyTemplate: triggerKind === "cron" ? instructions.trim() : undefined,
        name: triggerName.trim(),
        workflowFileId: triggerWorkflowFileId
      });
      setTriggers((prev) => [...prev, created]);
      setTriggerName("");
      setInstructions("");
      setTriggerAutoLoop(false);
      setEditor(null);
      setNotice({
        section: "incoming",
        tone: "success",
        text: created.kind === "cron"
          ? (isZh ? "定时计划已保存。" : "Schedule saved.")
          : (isZh ? "来源已保存。展开「查看接入方式」完成连接。" : "Source saved. Open Connection details to finish setup.")
      });
    });
  }

  async function handleFireTrigger(trigger: ProjectTrigger) {
    return perform("incoming", isZh ? "运行触发器失败" : "Failed to fire trigger", async () => {
      const result = await fireProjectTrigger(trigger.id, {
        body: isZh
          ? `由触发器「${trigger.name}」手动发起的测试需求。`
          : `Manual test requirement fired from trigger "${trigger.name}".`,
        title: `${trigger.name} · ${new Date().toLocaleTimeString()}`
      });
      setTriggers((prev) =>
        prev.map((item) => (item.id === trigger.id ? result.trigger : item))
      );
      try {
        await onRefreshWorkspace();
      } catch {
        setNotice({
          section: "incoming",
          tone: "info",
          text: isZh ? "需求已创建，请刷新页面查看。无需重复触发。" : "Requirement created. Refresh the page to see it."
        });
        return;
      }
      setNotice({
        section: "incoming",
        tone: "success",
        text: isZh
          ? `已触发并创建需求「${result.requirement.title}」。`
          : `Triggered and created Requirement "${result.requirement.title}".`
      });
    });
  }

  async function handleDeleteTrigger(triggerId: string) {
    return perform("incoming", isZh ? "删除触发器失败" : "Failed to delete trigger", async () => {
      await deleteProjectTrigger(triggerId);
      setTriggers((prev) => prev.filter((item) => item.id !== triggerId));
    });
  }

  async function handleCreatePublisher(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!project || !publisherName.trim() || publisherEvents.length === 0) return;
    const save = () => perform("outgoing", isZh ? "保存规则失败" : "Failed to save rule", async () => {
      const created = await createProjectPublisher(project.id, {
        config:
          publisherKind === "github-pr"
            ? {
                baseBranch: publisherBaseBranch.trim() || "main",
                draftPr: false,
                githubRepo: publisherGithubRepo.trim() || undefined
              }
            : {
                webhookUrl: publisherWebhookUrl.trim()
              },
        events: publisherEvents,
        kind: publisherKind,
        name: publisherName.trim()
      });
      setPublishers((prev) => [...prev, created]);
      setPublisherName("");
      setEditor(null);
      setPublisherWebhookUrl("");
      setPublisherGithubRepo("");
      setPublisherBaseBranch("main");
      setNotice({
        section: "outgoing",
        tone: "success",
        text: isZh
          ? `规则「${created.name}」已保存。`
          : `Rule "${created.name}" saved.`
      });
    });
    if (publisherKind === "github-pr") {
      setConfirmation({
        title: isZh ? "启用自动创建 PR？" : "Enable automatic PRs?",
        message: prWarning,
        label: isZh ? "启用规则" : "Enable rule",
        run: save
      });
    } else {
      await save();
    }
  }

  async function handleTestPublisher(publisher: ProjectPublisher) {
    return perform("outgoing", isZh ? "发布器测试失败" : "Publisher test failed", async () => {
      const response = await testProjectPublisher(publisher.id);
      setPublishers((prev) =>
        prev.map((item) => (item.id === publisher.id ? response.publisher : item))
      );
      setNotice({
        section: "outgoing",
        tone: "success",
        text: isZh
          ? `已发送：${response.result}`
          : `Sent: ${response.result}`
      });
    });
  }

  async function handleDeletePublisher(publisherId: string) {
    return perform("outgoing", isZh ? "删除发布器失败" : "Failed to delete publisher", async () => {
      await deleteProjectPublisher(publisherId);
      setPublishers((prev) => prev.filter((item) => item.id !== publisherId));
    });
  }

  function toggleEvent(ev: PublisherEvent) {
    setPublisherEvents((prev) =>
      prev.includes(ev) ? prev.filter((item) => item !== ev) : [...prev, ev]
    );
  }

  const origin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "http://localhost:8666";


  const prWarning = isZh
    ? "直接任务标记为已完成后，仅推送隔离工作树中已验证的版本并创建 PR。请从 origin 目标分支开始，不要包含本地快照，并先登录 gh。"
    : "When a direct task is marked complete, publish only the verified isolated Task tree. Start from the origin target branch without a local snapshot and sign in to gh.";
  const cancel = isZh ? "取消" : "Cancel";
  const remove = isZh ? "删除" : "Delete";
  const run = isZh ? "手动触发" : "Run now";

  function sectionHeader(section: Section, icon: "fork" | "plug" | "tasks", title: string, help: string, action: string) {
    return (
      <>
        <div className="automation-heading">
          <WorkspaceIcon name={icon} />
          <div>
            <h4>{title}</h4>
            <p>{help}</p>
          </div>
          <ForgeButton aria-haspopup="dialog"
            disabled={busy || (section !== "workspace" && (loading || loadFailed))}
            leadingIcon={section !== "workspace" ? <WorkspaceIcon name="plus" /> : undefined}
            onClick={() => {
              setNotice(null);
              setEditor(section);
            }}>
            {action}
          </ForgeButton>
        </div>
        {editor !== section && notice?.section === section && (
          <ForgeAlert tone={notice.tone} onDismiss={() => setNotice(null)} dismissLabel={isZh ? "关闭" : "Close"}>
            {notice.text}
          </ForgeAlert>
        )}
      </>
    );
  }

  function closeEditor() {
    if (busy || confirmation) return;
    setEditor(null);
    setNotice(null);
    setWorkspacePath(project?.workspacePath ?? "");
    setAutonomyMode(project?.autonomyMode ?? "manual");
    setTriggerName("");
    setTriggerKind("github");
    setTriggerCron("0 9 * * 1-5");
    setTriggerWorkflowFileId(workflowFiles[0]?.id ?? "");
    setTriggerAutoLoop(false);
    setInstructions("");
    setPublisherName("");
    setPublisherKind("feishu-webhook");
    setPublisherWebhookUrl("");
    setPublisherBaseBranch("main");
    setPublisherGithubRepo("");
    setPublisherEvents(["requirement.completed", "node.reviewing", "node.blocked"]);
  }

  function renderEditor(section: Section, title: string, submit: string, disabled: boolean, fields: ReactNode) {
    if (editor !== section) return null;
    const id = `editor-${section}`;
    return createPortal(
      <ForgeDialog open title={title} closeLabel={isZh ? "关闭" : "Close"} onClose={closeEditor}
        footer={<>
          <ForgeButton disabled={busy} onClick={closeEditor}>{cancel}</ForgeButton>
          {(section !== "incoming" || workflowFiles.length > 0) && (
            <ForgeButton variant="ember" type="submit" form={id + "-form"} disabled={busy || disabled}>
              {busy ? (isZh ? "保存中…" : "Saving…") : submit}
            </ForgeButton>
          )}
        </>}>
        <div className="automation settings-form">
          <div id={id}>{fields}</div>
          {notice?.section === section && <ForgeAlert tone={notice.tone}>{notice.text}</ForgeAlert>}
        </div>
      </ForgeDialog>, document.body
    );
  }

  function confirmDelete(name: string, action: () => Promise<void>) {
    setConfirmation({
      title: isZh ? `删除「${name}」？` : `Delete “${name}”?`,
      label: remove,
      danger: true,
      message: isZh ? "删除后这条规则将停止生效，已有需求和任务会保留。" : "This rule will stop running. Existing Requirements and Tasks will remain.",
      run: action
    });
  }

  return (
    <div className="settings-form automation">
      <p className="automation-intro">
        {isZh ? <>以下规则仅用于「{project.name}」。接收需求和发送通知可以单独使用。</>
          : <>Rules apply only to {project.name}. Sources and notifications work independently.</>}
      </p>
      {loading && <p role="status">{isZh ? "正在加载规则…" : "Loading rules…"}</p>}
      {loadFailed && (
        <ForgeAlert tone="danger" action={<ForgeButton onClick={() => setAttempt(n => n + 1)}>{isZh ? "重试" : "Retry"}</ForgeButton>}>
          {isZh ? "无法加载项目规则，请重试。" : "Could not load project rules."}
        </ForgeAlert>
      )}
      <section className="settings-section">
        {sectionHeader("incoming", "fork",
          isZh ? "自动创建需求" : "Create Requirements automatically",
          isZh ? "从 GitHub、飞书或 Webhook 接收事件，或按计划定时创建需求。例如，把新 Issue 交给修复工作流。"
            : "Turn GitHub issues, Feishu messages, webhooks or a recurring schedule into Requirements.",
          isZh ? "添加来源" : "Add source")}
        {renderEditor("incoming", isZh ? "添加来源" : "Add source", isZh ? "保存来源" : "Save source",
          !triggerWorkflowFileId || !triggerName.trim() || (triggerKind === "cron" && !instructions.trim()), <>
          {!workflowFiles.length ? (
            <ForgeAlert tone="info">
              {isZh ? "需要先导入或创建工作流模板，才能指定新需求使用的工作流。" : "Create or import a workflow template for new Requirements first."}
              {" "}<a href="/workflow-templates">{isZh ? "管理工作流模板" : "Manage templates"}</a>
            </ForgeAlert>
          ) : (
            <ForgeForm id="editor-incoming-form" className="forge-dialog-form integration-create-form" onSubmit={handleCreateTrigger}>
              <div className="forge-form-primary">
                <label className="forge-form-primary-field">
                  {isZh ? "规则名称" : "Rule name"}
                  <ForgeInput
                    autoFocus
                    onChange={(event) => setTriggerName(event.target.value)}
                    placeholder={isZh ? "例如：GitHub Issue 自动修复" : "e.g. GitHub Issue Auto-Fix"}
                    required
                    type="text"
                    value={triggerName}
                  />
                </label>
                {triggerKind === "cron" ? (
                  <label className="forge-form-primary-field">
                    {isZh ? "每次创建的需求内容" : "Requirement instructions for each scheduled run"}
                    <ForgeTextarea rows={3} required value={instructions}
                      placeholder={isZh ? "例如，检查本周合并的改动并整理发布说明" : "Review this week’s merged changes and draft release notes"}
                      onChange={event => setInstructions(event.target.value)} />
                  </label>
                ) : null}
              </div>

              <div className="forge-form-secondary">
                <div className="forge-form-section-head">
                  <span className="forge-form-section-title">
                    {isZh ? "触发来源与工作流" : "Source & workflow"}
                  </span>
                </div>
                <div className="forge-form-grid">
                  <label>
                    {isZh ? "需求来源" : "Source"}
                    <ForgeSelect
                      onChange={(event) =>
                        setTriggerKind(event.target.value as TriggerKind)
                      }
                      value={triggerKind}
                    >
                      {Object.entries(sourceNames).map(([id, name]) => (
                        <option value={id} key={id}>{name}</option>
                      ))}
                    </ForgeSelect>
                  </label>
                  <label>
                    {isZh ? "绑定工作流模板" : "Workflow template"}
                    <ForgeSelect
                      onChange={(event) => setTriggerWorkflowFileId(event.target.value)}
                      value={triggerWorkflowFileId}
                    >
                      {workflowFiles.map((wf) => (
                        <option key={wf.id} value={wf.id}>
                          {wf.name}
                        </option>
                      ))}
                    </ForgeSelect>
                  </label>
                  {triggerKind === "cron" ? (
                    <label>
                      {isZh ? "Cron 表达式（5 段，服务器时间）" : "Cron expression (5 fields, server time)"}
                      <ForgeInput
                        onChange={(event) => setTriggerCron(event.target.value)}
                        placeholder="0 9 * * 1-5"
                        required
                        type="text"
                        value={triggerCron}
                      />
                    </label>
                  ) : null}
                </div>
                {triggerKind !== "cron" ? (
                  <p className="form-helper">
                    {isZh ? "保存后，将生成的回调地址和密钥配置到事件来源。每次收到有效请求都会创建一条需求。"
                      : "After saving, configure the source with the callback URL and secret. Each valid request creates a Requirement."}
                  </p>
                ) : null}
              </div>

              <div className="forge-form-secondary">
                <div className="forge-form-section-head">
                  <span className="forge-form-section-title">
                    {isZh ? "触发后动作" : "After creation"}
                  </span>
                  <span className="forge-form-section-tag">
                    {triggerAutoLoop ? (isZh ? "自动执行" : "Auto-run") : (isZh ? "仅创建需求" : "Create only")}
                  </span>
                </div>
                <label className="loop-checkbox-row">
                  <ForgeCheckbox
                    checked={triggerAutoLoop}
                    onChange={(event) => setTriggerAutoLoop(event.target.checked)}
                  />
                  <span>
                    {isZh
                      ? "创建后自动拆解需求并启动任务执行"
                      : "Automatically decompose the Requirement and start executing Tasks"}
                  </span>
                </label>
                <p className="form-helper">
                  {triggerAutoLoop
                    ? (isZh ? "仅接入可信来源。触发后可能调用模型、运行本机命令并修改文件。" : "Use trusted sources only. This may call models, run local commands and change files.")
                    : (isZh ? "只创建需求。你可以在工作流模式的「需求」页查看并手动启动。" : "Only create a Requirement. Start it manually under Requirements in Workflow Mode.")}
                </p>
              </div>
            </ForgeForm>
          )}
        </>)}
        {triggers.map(trigger => (
          <article className="integration-card" key={trigger.id}>
            <div className="integration-card-main">
              <strong>{trigger.name}</strong>
              <p>
                {!trigger.enabled && (isZh ? "已停用 · " : "Disabled · ")}
                {sourceNames[trigger.kind]} {trigger.cronExpression} → {workflowFiles.find(file => file.id === trigger.workflowFileId)?.name ?? (isZh ? "模板不可用" : "Missing template")}
                {" · "}{trigger.autoLoop ? (isZh ? "自动执行" : "Auto-run") : (isZh ? "仅创建需求" : "Create only")}
              </p>
              {trigger.kind === "cron" ? <p>{trigger.requirementBodyTemplate}</p> : (
                <ForgeDetails>
                  <ForgeSummary>{isZh ? "查看接入方式" : "Connection details"}</ForgeSummary>
                  <WebhookConnection trigger={trigger} origin={origin} isZh={isZh} />
                </ForgeDetails>
              )}
              {trigger.lastTriggeredAt && <small>{isZh ? "上次触发 " : "Last run "}{new Date(trigger.lastTriggeredAt).toLocaleString()}</small>}
            </div>
            <div className="integration-card-actions">
              <ForgeButton size="sm" disabled={busy || !trigger.enabled} onClick={() => setConfirmation({
                title: trigger.name, label: run,
                message: trigger.autoLoop
                  ? (isZh ? "将创建真实需求并尝试自动执行，可能产生模型费用或修改文件。" : "Create a real Requirement and attempt to run it. This may incur costs or modify files.")
                  : (isZh ? "将在当前项目创建一条真实需求，等待手动启动。" : "Create a real Requirement in this Project for manual execution."),
                run: () => handleFireTrigger(trigger)
              })}>{run}</ForgeButton>
              <ForgeButton size="sm" variant="danger" disabled={busy}
                onClick={() => confirmDelete(trigger.name, () => handleDeleteTrigger(trigger.id))}>{remove}</ForgeButton>
            </div>
          </article>
        ))}
      </section>

      <section className="settings-section">
        {sectionHeader("outgoing", "plug",
          isZh ? "发送通知或创建 PR" : "Send notifications or open PRs",
          isZh ? "例如，节点需要人工评审时通知飞书群，或在需求自动执行完成后创建 GitHub PR。"
            : "Notify a Feishu group or webhook when a node needs review, or open a GitHub PR after an automated Requirement finishes.",
          isZh ? "添加规则" : "Add rule")}
        {renderEditor("outgoing", isZh ? "添加规则" : "Add rule", isZh ? "保存规则" : "Save rule",
          !publisherName.trim() || !publisherEvents.length || (publisherKind === "github-pr" && !project.workspacePath), <>
          <ForgeForm id="editor-outgoing-form" className="forge-dialog-form integration-create-form" onSubmit={handleCreatePublisher}>
            <div className="forge-form-primary">
              <label className="forge-form-primary-field">
                {isZh ? "规则名称" : "Rule name"}
                <ForgeInput
                  autoFocus
                  onChange={(event) => setPublisherName(event.target.value)}
                  placeholder={isZh ? "例如：研发群飞书通知" : "e.g. Team Feishu Alerts"}
                  required
                  type="text"
                  value={publisherName}
                />
              </label>
              {publisherKind !== "github-pr" ? (
                <label className="forge-form-primary-field">
                  Webhook URL
                  <ForgeInput
                    onChange={(event) => setPublisherWebhookUrl(event.target.value)}
                    placeholder={publisherKind === "webhook" ? "https://example.com/events" : "https://open.feishu.cn/open-apis/bot/v2/hook/..."}
                    required
                    type="url"
                    value={publisherWebhookUrl}
                  />
                  <span className="forge-form-primary-help">
                    {isZh ? "通知可能包含任务输出或错误详情。请确认接收方有权查看项目内容。"
                      : "Notifications may include task output or error details. Choose a destination authorized to receive project data."}
                  </span>
                </label>
              ) : null}
            </div>

            <div className="forge-form-secondary">
              <div className="forge-form-section-head">
                <span className="forge-form-section-title">
                  {isZh ? "动作与目标" : "Action & target"}
                </span>
              </div>
              <div className="forge-form-grid">
                <label>
                  {isZh ? "执行动作" : "Action"}
                  <ForgeSelect
                    onChange={event => {
                      const kind = event.target.value as PublisherKind;
                      setPublisherKind(kind);
                      if (kind === "github-pr") setPublisherEvents(["task.accepted"]);
                    }}
                    value={publisherKind}
                  >
                    {Object.entries(destinations).map(([id, name]) => (
                      <option value={id} key={id}>{name}</option>
                    ))}
                  </ForgeSelect>
                </label>
                {publisherKind === "github-pr" ? (
                  <>
                    <label>
                      {isZh ? "目标分支（baseBranch）" : "Base branch"}
                      <ForgeInput
                        onChange={(event) => setPublisherBaseBranch(event.target.value)}
                        placeholder="main"
                        type="text"
                        value={publisherBaseBranch}
                      />
                    </label>
                    <label>
                      {isZh ? "GitHub 仓库（可选 owner/repo）" : "GitHub repo (optional)"}
                      <ForgeInput
                        onChange={(event) => setPublisherGithubRepo(event.target.value)}
                        placeholder="owner/repo"
                        type="text"
                        value={publisherGithubRepo}
                      />
                    </label>
                  </>
                ) : null}
              </div>
              {publisherKind === "github-pr" ? (
                <ForgeAlert tone="warning">
                  {project.workspacePath ? prWarning : (isZh ? "请先在下方「执行环境」保存 Git 仓库目录。" : "Save a Git workspace under Execution environment below first.")}
                </ForgeAlert>
              ) : null}
            </div>

            <div className="forge-form-secondary publisher-events-picker">
              <div className="forge-form-section-head">
                <span className="forge-form-section-title">
                  {isZh ? "发生以下任一事件时" : "When any of these events occur"}
                </span>
                <span className="forge-form-section-tag">
                  {isZh ? `已选 ${publisherEvents.length} 项` : `${publisherEvents.length} selected`}
                </span>
              </div>
              <div className="publisher-events-grid">
                {(Object.keys(eventNames) as PublisherEvent[]).filter(ev => publisherKind !== "github-pr" || ev === "task.accepted").map((ev) => (
                  <label className="loop-checkbox-row" key={ev}>
                    <ForgeCheckbox
                      checked={publisherEvents.includes(ev)}
                      onChange={() => toggleEvent(ev)}
                    />
                    <span>{eventNames[ev]}</span>
                  </label>
                ))}
              </div>
            </div>

          </ForgeForm>
        </>)}
        {publishers.map(publisher => {
          const pr = publisher.kind === "github-pr";
          const label = isZh ? "发送测试通知" : "Send test";
          return (
            <article className="integration-card" key={publisher.id}>
              <div className="integration-card-main">
                <strong>{publisher.name}</strong>
                <p>
                  {!publisher.enabled && (isZh ? "已停用 · " : "Disabled · ")}
                  {publisher.events.map(event => eventNames[event]).join(isZh ? "、" : ", ")} → {destinations[publisher.kind]}
                  {pr && ` · ${publisher.config.githubRepo ?? "origin"} / ${publisher.config.baseBranch || "main"}`}
                </p>
                {pr && !publisher.events.includes("task.accepted") && <ForgeAlert tone="warning">
                  {isZh ? "旧规则已暂停。请按直接任务完成事件重新创建。" : "Legacy rule paused. Recreate it for direct task completion."}
                </ForgeAlert>}
                {publisher.lastResult && <small>{isZh ? "上次成功 " : "Last success "}{publisher.lastResult}</small>}
                {publisher.lastError && <ForgeAlert tone="danger">{publisher.lastError}</ForgeAlert>}
              </div>
              <div className="integration-card-actions">
                {!pr && <ForgeButton size="sm" disabled={busy || !publisher.enabled}
                  onClick={() => setConfirmation({
                    title: publisher.name, label, danger: false,
                    message: isZh ? "将向此规则的接收方发送一条真实测试通知。" : "This sends a real test message to this destination.",
                    run: () => handleTestPublisher(publisher)
                  })}>{label}</ForgeButton>}
                <ForgeButton size="sm" variant="danger" disabled={busy}
                  onClick={() => confirmDelete(publisher.name, () => handleDeletePublisher(publisher.id))}>{remove}</ForgeButton>
              </div>
            </article>
          );
        })}
      </section>

      <section className="settings-section">
        {sectionHeader("workspace", "tasks",
          isZh ? "执行环境" : "Execution environment",
          isZh ? "本机 CLI、验证命令和 GitHub PR 使用项目工作目录。只收发消息无需配置目录。"
            : "Local CLIs, verification commands and GitHub PRs use the project directory. Messaging alone needs no directory.",
          isZh ? "配置环境" : "Configure")}
        {project.workspacePath && <code>{project.workspacePath}</code>}
        {renderEditor("workspace", isZh ? "执行环境" : "Execution environment", isZh ? "保存工作区设置" : "Save Workspace",
          false, <>
          <p className="form-helper">{isZh ? "是否自动执行由每条来源规则单独决定。" : "Each source controls whether its Requirements run automatically."}</p>
          <ForgeForm id="editor-workspace-form" className="forge-dialog-form" onSubmit={handleSaveProjectWorkspace}>
            <div className="forge-form-primary">
              <label className="forge-form-primary-field">
                {isZh ? "本机 Git 仓库目录" : "Project workspace directory"}
                <ForgeInput
                  autoFocus
                  onChange={(event) => setWorkspacePath(event.target.value)}
                  placeholder="/Users/you/workspace/my-repo"
                  type="text"
                  value={workspacePath}
                />
              </label>
            </div>
            <div className="forge-form-secondary">
              <div className="forge-form-section-head">
                <span className="forge-form-section-title">
                  {isZh ? "执行策略" : "Execution strategy"}
                </span>
              </div>
              <label>
                {isZh ? "项目默认执行方式" : "Default autonomy mode"}
                <ForgeSelect
                  onChange={(event) =>
                    setAutonomyMode(event.target.value as AutonomyMode)
                  }
                  value={autonomyMode}
                >
                  <option value="manual">
                    {isZh ? "手动" : "Manual"}
                  </option>
                  <option value="auto">
                    {isZh ? "自动" : "Full Auto Loop"}
                  </option>
                </ForgeSelect>
              </label>
            </div>
          </ForgeForm>
        </>)}
      </section>
      {confirmation && createPortal(
        <ForgeDialog open title={confirmation.title} closeLabel={isZh ? "关闭" : "Close"}
          onClose={() => setConfirmation(null)}
          footer={<>
            <ForgeButton onClick={() => setConfirmation(null)}>{cancel}</ForgeButton>
            <ForgeButton variant={confirmation.danger ? "danger-confirm" : "ember"} onClick={() => {
              setConfirmation(null);
              void confirmation.run();
            }}>{confirmation.label}</ForgeButton>
          </>}>
          {confirmation.message}
        </ForgeDialog>, document.body
      )}
    </div>
  );
}

function WebhookConnection({ trigger, origin, isZh }: { trigger: ProjectTrigger; origin: string; isZh: boolean }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  return (
    <div className="integration-webhook-info">
      <code>POST {origin}/api/triggers/{trigger.id}/webhook</code>
      <p>{trigger.kind === "github"
        ? (isZh ? "将密钥填入 GitHub Webhook 的 Secret，选择 JSON 格式。" : "Use JSON and set the GitHub webhook Secret.")
        : (isZh ? "使用 JSON 请求，并在 X-Forge-Trigger-Secret 请求头中传入密钥。" : "Send JSON with the secret in the X-Forge-Trigger-Secret header.")}</p>
      <ForgeButton size="sm" onClick={async () => {
        try {
          await navigator.clipboard.writeText(trigger.secret);
          setCopied(true);
        } catch {
          setCopied(false);
        }
      }}>{isZh ? "复制密钥" : "Copy secret"}</ForgeButton>
      {copied !== null && <small role="status">{copied
        ? (isZh ? "密钥已复制" : "Secret copied")
        : (isZh ? "复制失败，请检查剪贴板权限。" : "Check clipboard permissions and retry.")}</small>}
    </div>
  );
}
