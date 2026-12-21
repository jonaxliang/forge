import { userError } from "../../shared/user-error";
import { useEffect, useState, type FormEvent } from "react";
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
  workflowFiles: WorkflowFileMetadata[];
  onProjectUpdated: (project: Project) => void;
  onRefreshWorkspace: () => Promise<void>;
};

const allPublisherEvents: PublisherEvent[] = [
  "requirement.completed",
  "task.completed",
  "node.reviewing",
  "node.blocked",
  "run.failed"
];

export function ProjectIntegrationsPanel({
  locale,
  project,
  workflowFiles,
  onProjectUpdated,
  onRefreshWorkspace
}: ProjectIntegrationsPanelProps) {
  const isZh = locale === "zh";
  const [workspacePath, setWorkspacePath] = useState(project?.workspacePath ?? "");
  const [autonomyMode, setAutonomyMode] = useState<AutonomyMode>(
    project?.autonomyMode ?? "manual"
  );
  const [triggers, setTriggers] = useState<ProjectTrigger[]>([]);
  const [publishers, setPublishers] = useState<ProjectPublisher[]>([]);
  const [notice, setNotice] = useState<{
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
  const [triggerAutoLoop, setTriggerAutoLoop] = useState(true);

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
    if (!triggerWorkflowFileId && workflowFiles[0]?.id) {
      setTriggerWorkflowFileId(workflowFiles[0].id);
    }
  }, [workflowFiles, triggerWorkflowFileId]);

  useEffect(() => {
    if (!project?.id) {
      setTriggers([]);
      setPublishers([]);
      return;
    }

    let cancelled = false;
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
        // Ignore transient load error
      });

    return () => {
      cancelled = true;
    };
  }, [project?.id]);

  if (!project) {
    return (
      <section className="settings-section">
        <p className="form-helper">
          {isZh
            ? "请先创建或选择一个项目，再配置工作区、外部触发器与产物发布器。"
            : "Create or select a Project first to configure workspace, triggers, and publishers."}
        </p>
      </section>
    );
  }

  async function handleSaveProjectWorkspace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!project) return;
    try {
      const updated = await updateProject(project.id, {
        autonomyMode,
        workspacePath: workspacePath.trim() || null
      });
      onProjectUpdated(updated);
      setNotice({
        tone: "success",
        text: isZh ? "项目工作区与自治策略已保存。" : "Project workspace and autonomy settings saved."
      });
    } catch (error) {
      setNotice({
        tone: "danger",
        text: userError(error, locale, isZh ? "保存工作目录失败" : "Failed to save workspace")
      });
    }
  }

  async function handleCreateTrigger(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!project || !triggerName.trim() || !triggerWorkflowFileId) return;
    try {
      const created = await createProjectTrigger(project.id, {
        autoLoop: triggerAutoLoop,
        cronExpression: triggerKind === "cron" ? triggerCron.trim() : null,
        kind: triggerKind,
        name: triggerName.trim(),
        workflowFileId: triggerWorkflowFileId
      });
      setTriggers((prev) => [...prev, created]);
      setTriggerName("");
      setNotice({
        tone: "success",
        text: isZh
          ? `触发器「${created.name}」已创建。`
          : `Trigger "${created.name}" created.`
      });
    } catch (error) {
      setNotice({
        tone: "danger",
        text: userError(error, locale, isZh ? "创建触发器失败" : "Failed to create trigger")
      });
    }
  }

  async function handleFireTrigger(trigger: ProjectTrigger) {
    try {
      const result = await fireProjectTrigger(trigger.id, {
        body: isZh
          ? `由触发器「${trigger.name}」手动发起的测试需求。`
          : `Manual test requirement fired from trigger "${trigger.name}".`,
        title: `${trigger.name} · ${new Date().toLocaleTimeString()}`
      });
      setTriggers((prev) =>
        prev.map((item) => (item.id === trigger.id ? result.trigger : item))
      );
      await onRefreshWorkspace();
      setNotice({
        tone: "success",
        text: isZh
          ? `已触发并创建需求「${result.requirement.title}」。`
          : `Triggered and created Requirement "${result.requirement.title}".`
      });
    } catch (error) {
      setNotice({
        tone: "danger",
        text: userError(error, locale, isZh ? "运行触发器失败" : "Failed to fire trigger")
      });
    }
  }

  async function handleDeleteTrigger(triggerId: string) {
    try {
      await deleteProjectTrigger(triggerId);
      setTriggers((prev) => prev.filter((item) => item.id !== triggerId));
    } catch (error) {
      setNotice({
        tone: "danger",
        text: userError(error, locale, isZh ? "删除触发器失败" : "Failed to delete trigger")
      });
    }
  }

  async function handleCreatePublisher(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!project || !publisherName.trim() || publisherEvents.length === 0) return;
    try {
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
      setPublisherWebhookUrl("");
      setNotice({
        tone: "success",
        text: isZh
          ? `发布器「${created.name}」已创建。`
          : `Publisher "${created.name}" created.`
      });
    } catch (error) {
      setNotice({
        tone: "danger",
        text: userError(error, locale, isZh ? "创建发布器失败" : "Failed to create publisher")
      });
    }
  }

  async function handleTestPublisher(publisher: ProjectPublisher) {
    try {
      const response = await testProjectPublisher(publisher.id);
      setPublishers((prev) =>
        prev.map((item) => (item.id === publisher.id ? response.publisher : item))
      );
      setNotice({
        tone: "success",
        text: isZh
          ? `推送测试成功：${response.result}`
          : `Publisher test succeeded: ${response.result}`
      });
    } catch (error) {
      setNotice({
        tone: "danger",
        text: userError(error, locale, isZh ? "发布器测试失败" : "Publisher test failed")
      });
    }
  }

  async function handleDeletePublisher(publisherId: string) {
    try {
      await deleteProjectPublisher(publisherId);
      setPublishers((prev) => prev.filter((item) => item.id !== publisherId));
    } catch (error) {
      setNotice({
        tone: "danger",
        text: userError(error, locale, isZh ? "删除发布器失败" : "Failed to delete publisher")
      });
    }
  }

  function toggleEvent(ev: PublisherEvent) {
    setPublisherEvents((prev) =>
      prev.includes(ev) ? prev.filter((item) => item !== ev) : [...prev, ev]
    );
  }

  const origin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "http://localhost:3001";

  return (
    <div className="settings-form">
      {notice ? (
        <div className={`loop-inline-alert tone-${notice.tone}`}>
          {notice.text}
        </div>
      ) : null}

      <section className="settings-section">
        <div className="section-heading">
          <p className="studio-label">
            {isZh ? "项目工作区与自治策略" : "Workspace & Autonomy"}
          </p>
          <h3>{isZh ? "本地代码目录与自动 Loop 策略" : "Workspace Path & Autonomy Mode"}</h3>
          <p>
            {isZh
              ? "指定本机代码仓库绝对路径，本机 CLI、确定性验证命令（verifyCommands）与 GitHub PR 发布器将在此目录执行。"
              : "Local repository directory used by Local CLI execution, deterministic verify commands, and GitHub PR publisher."}
          </p>
        </div>
        <form onSubmit={handleSaveProjectWorkspace}>
          <div className="settings-grid">
            <label>
              {isZh ? "项目本地工作目录（workspacePath）" : "Project workspace directory"}
              <input
                onChange={(event) => setWorkspacePath(event.target.value)}
                placeholder="/Users/you/workspace/my-repo"
                type="text"
                value={workspacePath}
              />
            </label>
            <label>
              {isZh ? "默认自治模式" : "Default autonomy mode"}
              <select
                onChange={(event) =>
                  setAutonomyMode(event.target.value as AutonomyMode)
                }
                value={autonomyMode}
              >
                <option value="manual">
                  {isZh ? "人工逐步确认（Manual）" : "Manual"}
                </option>
                <option value="auto">
                  {isZh ? "全自动 Loop（Auto）" : "Full Auto Loop"}
                </option>
              </select>
            </label>
          </div>
          <div className="settings-actions settings-actions-end">
            <button type="submit">
              {isZh ? "保存工作区设置" : "Save Workspace"}
            </button>
          </div>
        </form>
      </section>

      <section className="settings-section">
        <div className="section-heading">
          <p className="studio-label">{isZh ? "外部触发器（Triggers）" : "Inbound Triggers"}</p>
          <h3>{isZh ? "Webhook / GitHub / 飞书 / Cron 定时触发" : "GitHub, Feishu, Webhook & Cron Triggers"}</h3>
          <p>
            {isZh
              ? "收到外部事件或到达定时计划时，自动创建需求并按配置启动全自动 Loop。"
              : "Automatically create Requirements and launch Auto-Loop from GitHub Issues, Feishu events, Webhooks, or Cron schedules."}
          </p>
        </div>

        <form className="integration-create-form" onSubmit={handleCreateTrigger}>
          <div className="settings-grid">
            <label>
              {isZh ? "触发器名称" : "Trigger name"}
              <input
                onChange={(event) => setTriggerName(event.target.value)}
                placeholder={isZh ? "例如：GitHub Issue 自动修复" : "e.g. GitHub Issue Auto-Fix"}
                required
                type="text"
                value={triggerName}
              />
            </label>
            <label>
              {isZh ? "触发器类型" : "Trigger type"}
              <select
                onChange={(event) =>
                  setTriggerKind(event.target.value as TriggerKind)
                }
                value={triggerKind}
              >
                <option value="github">GitHub Webhook (Issues / PR)</option>
                <option value="feishu">{isZh ? "飞书事件 Webhook" : "Feishu Event Webhook"}</option>
                <option value="webhook">{isZh ? "通用 JSON Webhook" : "Generic Webhook"}</option>
                <option value="cron">{isZh ? "Cron 定时巡检" : "Cron Schedule"}</option>
              </select>
            </label>
            <label>
              {isZh ? "绑定工作流模板" : "Workflow template"}
              <select
                onChange={(event) => setTriggerWorkflowFileId(event.target.value)}
                value={triggerWorkflowFileId}
              >
                {workflowFiles.map((wf) => (
                  <option key={wf.id} value={wf.id}>
                    {wf.name}
                  </option>
                ))}
              </select>
            </label>
            {triggerKind === "cron" ? (
              <label>
                {isZh ? "Cron 表达式（5位）" : "Cron expression (5 fields)"}
                <input
                  onChange={(event) => setTriggerCron(event.target.value)}
                  placeholder="0 9 * * 1-5"
                  required
                  type="text"
                  value={triggerCron}
                />
              </label>
            ) : null}
          </div>
          <label className="loop-checkbox-row">
            <input
              checked={triggerAutoLoop}
              onChange={(event) => setTriggerAutoLoop(event.target.checked)}
              type="checkbox"
            />
            <span>
              {isZh
                ? "触发后自动启动全自动 Loop（拆解 → 生成任务 → 执行 → 自动验收）"
                : "Automatically start full Auto-Loop when triggered"}
            </span>
          </label>
          <div className="settings-actions settings-actions-end">
            <button disabled={!triggerWorkflowFileId} type="submit">
              {isZh ? "添加触发器" : "Add Trigger"}
            </button>
          </div>
        </form>

        {triggers.length === 0 ? (
          <p className="form-helper">
            {isZh ? "当前项目尚未配置外部触发器。" : "No triggers configured for this Project yet."}
          </p>
        ) : (
          <div className="integration-list">
            {triggers.map((trigger) => (
              <div className="integration-card" key={trigger.id}>
                <div className="integration-card-main">
                  <div className="integration-card-title">
                    <strong>{trigger.name}</strong>
                    <span className="loop-pill tone-info">{trigger.kind}</span>
                    {trigger.autoLoop ? (
                      <span className="loop-pill tone-success">Auto-Loop</span>
                    ) : null}
                  </div>
                  {trigger.kind === "cron" ? (
                    <code className="integration-meta">
                      cron: {trigger.cronExpression}
                    </code>
                  ) : (
                    <div className="integration-webhook-info">
                      <code>
                        POST {origin}/api/triggers/{trigger.id}/webhook
                      </code>
                      <code>X-Forge-Trigger-Secret: {trigger.secret}</code>
                    </div>
                  )}
                  {trigger.lastTriggeredAt ? (
                    <span className="local-cli-version">
                      {isZh ? "最近触发：" : "Last fired: "}
                      {new Date(trigger.lastTriggeredAt).toLocaleString()}
                    </span>
                  ) : null}
                </div>
                <div className="integration-card-actions">
                  <button
                    className="button-secondary"
                    onClick={() => void handleFireTrigger(trigger)}
                    type="button"
                  >
                    {isZh ? "测试触发" : "Test Fire"}
                  </button>
                  <button
                    className="button-secondary"
                    onClick={() => void handleDeleteTrigger(trigger.id)}
                    type="button"
                  >
                    {isZh ? "删除" : "Delete"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="settings-section">
        <div className="section-heading">
          <p className="studio-label">{isZh ? "产物发布与通知（Publishers）" : "Artifact Publishers"}</p>
          <h3>{isZh ? "飞书卡片通知 / Webhook / 自动创建 GitHub PR" : "Feishu Bot, Webhook & GitHub PR Publishers"}</h3>
          <p>
            {isZh
              ? "在需求完成、任务完成、节点待人工评审或阻塞熔断时，自动推送通知或创建 PR。"
              : "Deliver notifications or open GitHub PRs on completion, human review gates, or blocked runs."}
          </p>
        </div>

        <form className="integration-create-form" onSubmit={handleCreatePublisher}>
          <div className="settings-grid">
            <label>
              {isZh ? "发布器名称" : "Publisher name"}
              <input
                onChange={(event) => setPublisherName(event.target.value)}
                placeholder={isZh ? "例如：研发群飞书通知" : "e.g. Team Feishu Alerts"}
                required
                type="text"
                value={publisherName}
              />
            </label>
            <label>
              {isZh ? "发布器类型" : "Publisher type"}
              <select
                onChange={(event) =>
                  setPublisherKind(event.target.value as PublisherKind)
                }
                value={publisherKind}
              >
                <option value="feishu-webhook">
                  {isZh ? "飞书机器人 Webhook 卡片" : "Feishu Bot Webhook Card"}
                </option>
                <option value="webhook">
                  {isZh ? "通用 HTTP Webhook" : "Generic HTTP Webhook"}
                </option>
                <option value="github-pr">
                  {isZh ? "GitHub PR（基于本机 gh CLI）" : "GitHub PR (via gh CLI)"}
                </option>
              </select>
            </label>
            {publisherKind === "github-pr" ? (
              <>
                <label>
                  {isZh ? "目标分支（baseBranch）" : "Base branch"}
                  <input
                    onChange={(event) => setPublisherBaseBranch(event.target.value)}
                    placeholder="main"
                    type="text"
                    value={publisherBaseBranch}
                  />
                </label>
                <label>
                  {isZh ? "GitHub 仓库（可选 owner/repo）" : "GitHub repo (optional)"}
                  <input
                    onChange={(event) => setPublisherGithubRepo(event.target.value)}
                    placeholder="owner/repo"
                    type="text"
                    value={publisherGithubRepo}
                  />
                </label>
              </>
            ) : (
              <label>
                Webhook URL
                <input
                  onChange={(event) => setPublisherWebhookUrl(event.target.value)}
                  placeholder="https://open.feishu.cn/open-apis/bot/v2/hook/..."
                  required
                  type="url"
                  value={publisherWebhookUrl}
                />
              </label>
            )}
          </div>

          <div className="publisher-events-picker">
            <span className="studio-label">
              {isZh ? "订阅事件" : "Subscribed events"}
            </span>
            <div className="publisher-events-grid">
              {allPublisherEvents.map((ev) => (
                <label className="loop-checkbox-row" key={ev}>
                  <input
                    checked={publisherEvents.includes(ev)}
                    onChange={() => toggleEvent(ev)}
                    type="checkbox"
                  />
                  <code>{ev}</code>
                </label>
              ))}
            </div>
          </div>

          <div className="settings-actions settings-actions-end">
            <button disabled={publisherEvents.length === 0} type="submit">
              {isZh ? "添加发布器" : "Add Publisher"}
            </button>
          </div>
        </form>

        {publishers.length === 0 ? (
          <p className="form-helper">
            {isZh ? "当前项目尚未配置产物发布器。" : "No publishers configured yet."}
          </p>
        ) : (
          <div className="integration-list">
            {publishers.map((publisher) => (
              <div className="integration-card" key={publisher.id}>
                <div className="integration-card-main">
                  <div className="integration-card-title">
                    <strong>{publisher.name}</strong>
                    <span className="loop-pill tone-info">{publisher.kind}</span>
                  </div>
                  <div className="integration-events-row">
                    {publisher.events.map((ev) => (
                      <code key={ev}>{ev}</code>
                    ))}
                  </div>
                  {publisher.lastResult ? (
                    <span className="local-cli-version">
                      {isZh ? "最近推送成功：" : "Last delivered: "}
                      {publisher.lastResult}
                    </span>
                  ) : null}
                  {publisher.lastError ? (
                    <span className="loop-error-text">
                      {isZh ? "最近失败：" : "Last error: "}
                      {publisher.lastError}
                    </span>
                  ) : null}
                </div>
                <div className="integration-card-actions">
                  <button
                    className="button-secondary"
                    onClick={() => void handleTestPublisher(publisher)}
                    type="button"
                  >
                    {isZh ? "测试推送" : "Test"}
                  </button>
                  <button
                    className="button-secondary"
                    onClick={() => void handleDeletePublisher(publisher.id)}
                    type="button"
                  >
                    {isZh ? "删除" : "Delete"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
