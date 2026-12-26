import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AppNavigation } from "../../../web/src/app/AppNavigation";
import { getMessages } from "../../../web/src/i18n";
import {
  AttentionInboxPanel, createInboxActionRunner, getInboxRunAction
} from "../../../web/src/features/workflows/AttentionInboxPanel";
import {
  GitChangesPanel,
  buildSuggestedBranchName,
  buildSuggestedCommitMessage
} from "../../../web/src/features/workspace/GitChangesPanel";
import { LocalCliSettingsPanel } from "../../../web/src/features/settings/LocalCliSettingsPanel";
import { ModelConfigSettingsPanel } from "../../../web/src/features/settings/ModelConfigSettingsPanel";
import { ProjectIntegrationsPanel } from "../../../web/src/features/integrations/ProjectIntegrationsPanel";
import { ProjectManagerModal } from "../../../web/src/features/projects/ProjectManagerModal";
import { TaskModeWorkspace } from "../../../web/src/features/tasks/TaskModeWorkspace";
import {
  WorkspaceDirectoryPicker,
  isPathLikeWorkspaceQuery
} from "../../../web/src/features/workspace/WorkspaceDirectoryPicker";

describe("P0 & P2 Web UI components", () => {
  it("shows the default model logo and short name while keeping the full configuration accessible", () => {
    const html = renderToStaticMarkup(
      <AppNavigation
        t={getMessages("zh")} projects={[]} selectedProjectId="" activePage="tasks"
        executor={{
          defaultExecutorType: "local-cli", defaultLocalCliPreset: "claude", localClis: [],
          executionSettings: {
            defaultExecutorType: "model-api", defaultModelConfigId: "api",
            modelConfigured: true, modelProvider: "deepseek", modelName: "deepseek-chat",
            modelBaseUrl: "", updatedAt: "",
            modelConfigs: [{
              id: "api", kind: "model-api", name: "DeepSeek · deepseek-chat",
              modelProvider: "deepseek", modelName: "deepseek-chat", configured: true,
              apiKeyConfigured: true, createdAt: "", updatedAt: ""
            }]
          }
        }}
        onNavigate={vi.fn()} onProjectAction={vi.fn()} onSelectProject={vi.fn()} onModelSettings={vi.fn()}
      />
    );
    expect(html).toContain('/brand/models/deepseek.svg');
    expect(html).toContain('aria-label="DeepSeek · deepseek-chat"');
    expect(html).toContain('class="forge-executor-badge__label">deepseek-chat</span>');
  });

  it("renders detected Local CLI presets with installed badges and guardrail inputs", () => {
    const html = renderToStaticMarkup(
      <LocalCliSettingsPanel
        cliModel=""
        commandOverride=""
        detecting={false}
        extraArgs=""
        isDefaultLocalCli={true}
        localClis={[
          {
            binary: "claude",
            description: "Anthropic Claude Code CLI",
            docsHint: "claude -p --output-format text",
            id: "claude",
            installed: true,
            name: "Claude Code",
            resolvedPath: "/Users/me/.claude/local/claude",
            supportsAutoApprove: true,
            supportsModelFlag: true,
            version: "2.1.0"
          },
          {
            binary: "gemini",
            description: "Google Gemini CLI",
            docsHint: "gemini -p <prompt>",
            id: "gemini",
            installed: false,
            name: "Gemini CLI",
            resolvedPath: null,
            supportsAutoApprove: true,
            supportsModelFlag: true,
            version: null
          }
        ]}
        locale="zh"
        maxWorkflowDurationSeconds={3600}
        nodeTimeoutSeconds={600}
        onChangeCliModel={vi.fn()}
        onChangeCommandOverride={vi.fn()}
        onChangeExtraArgs={vi.fn()}
        onChangeMaxWorkflowDurationSeconds={vi.fn()}
        onChangeNodeTimeoutSeconds={vi.fn()}
        onChangePermissionMode={vi.fn()}
        onRefreshLocalClis={vi.fn()}
        onSaveLocalCliSettings={vi.fn()}
        onSelectPreset={vi.fn()}
        permissionMode="auto-approve"
        selectedPreset="claude"
      />
    );

    expect(html).toContain("Claude Code");
    expect(html).toContain("已安装");
    expect(html).toContain("/Users/me/.claude/local/claude");
    expect(html).toContain("未检测到");
    expect(html).toContain("测试本机 CLI");
  });

  it("renders unified ModelConfigSettingsPanel with CLI and API Key configs plus quick-add strip", () => {
    const html = renderToStaticMarkup(
      <ModelConfigSettingsPanel
        detectingLocalClis={false}
        executionSettings={{
          defaultExecutorType: "model-api",
          defaultModelConfigId: "mc_api_1",
          modelBaseUrl: "https://api.deepseek.com",
          modelConfigs: [
            {
              apiKeyConfigured: true,
              configured: true,
              createdAt: "2026-12-17T00:00:00.000Z",
              id: "mc_api_1",
              kind: "model-api",
              modelBaseUrl: "https://api.deepseek.com",
              modelName: "deepseek-chat",
              modelProvider: "deepseek",
              name: "DeepSeek Chat",
              updatedAt: "2026-12-17T00:00:00.000Z"
            },
            {
              apiKeyConfigured: false,
              configured: true,
              createdAt: "2026-12-17T00:00:00.000Z",
              id: "mc_cli_1",
              kind: "local-cli",
              localCliPermissionMode: "auto-approve",
              localCliPreset: "claude",
              name: "Claude Code",
              updatedAt: "2026-12-17T00:00:00.000Z"
            }
          ],
          modelConfigured: true,
          modelName: "deepseek-chat",
          modelProvider: "deepseek",
          updatedAt: "2026-12-17T00:00:00.000Z"
        }}
        localClis={[
          {
            binary: "claude",
            description: "Anthropic Claude Code CLI",
            docsHint: "claude -p --output-format text",
            id: "claude",
            installed: true,
            name: "Claude Code",
            resolvedPath: "/usr/local/bin/claude",
            supportsAutoApprove: true,
            supportsModelFlag: true,
            version: "2.1.0"
          },
          {
            binary: "codex",
            description: "OpenAI Codex CLI",
            docsHint: "codex exec",
            id: "codex",
            installed: true,
            name: "Codex CLI",
            resolvedPath: "/usr/local/bin/codex",
            supportsAutoApprove: true,
            supportsModelFlag: true,
            version: "1.0.0"
          }
        ]}
        locale="zh"
        onExecutionSettingsUpdated={vi.fn()}
        onRefreshLocalClis={vi.fn()}
        selectedProject={null}
      />
    );

    expect(html).toContain("模型配置");
    expect(html).toContain("已配置的模型");
    expect(html).toContain("+ 新增模型配置");
    expect(html).toContain("DeepSeek Chat");
    expect(html).toContain("Claude Code");
    expect(html).toContain("当前默认");
    expect(html).toContain("本机 CLI");
    expect(html).toContain("模型 API");
    expect(html).toContain("本机已检测到以下本地 CLI");
    expect(html).toContain("+ Codex CLI");
  });

  const inboxRun = (id: string, status: "failed" | "succeeded" = "failed", updatedAt = "") => ({
    workflowRun: {
      id, taskId: "tsk_1", workflowFileId: "wf", status,
      executorAssignments: {}, createdAt: "", updatedAt
    },
    nodeRuns: []
  });
  const runs = { tsk_1: [inboxRun("latest"), inboxRun("wfr_1")] };

  it("opens only the matching node run and never substitutes another run", () => {
    const item = {
      id: "a", kind: "node_failed" as const, projectId: "p", requirementId: "r",
      requirementTitle: "Release", summary: "Failed", detail: "", updatedAt: "",
      taskId: "tsk_1", workflowRunId: "wfr_1"
    };
    const open = vi.fn();
    getInboxRunAction(item, runs, open)?.();
    expect(open).toHaveBeenCalledExactlyOnceWith({ taskId: "tsk_1", workflowRunId: "wfr_1" });
    for (const change of [
      { taskId: undefined }, { workflowRunId: undefined }, { taskId: "tsk_2" },
      { workflowRunId: "missing" }, { kind: "requirement_clarification" }
    ] as const) {
      expect(getInboxRunAction({ ...item, ...change }, runs, open)).toBeUndefined();
    }
  });

  it("offers only the latest run for task acceptance when it succeeded", () => {
    const item = {
      id: "a", kind: "task_acceptance" as const, projectId: "p", requirementId: "r",
      requirementTitle: "Release", summary: "", detail: "", updatedAt: "", taskId: "tsk_1"
    };
    const older = inboxRun("old", "succeeded", "2026-12-01");
    const latest = inboxRun("new", "succeeded", "2026-12-02");
    const history = { tsk_1: [older, latest] };
    const open = vi.fn();
    getInboxRunAction(item, history, open)?.();
    expect(open).toHaveBeenCalledExactlyOnceWith({ taskId: "tsk_1", workflowRunId: "new" });
    expect(getInboxRunAction(item, {}, open)).toBeUndefined();
    expect(getInboxRunAction({ ...item, taskId: undefined }, history, open)).toBeUndefined();
    expect(getInboxRunAction({ ...item, taskId: "tsk_2" }, { tsk_2: [latest] }, open)).toBeUndefined();
    expect(getInboxRunAction(item, {
      tsk_1: [older, inboxRun("failed", "failed", "2026-12-03")]
    }, open)).toBeUndefined();
  });

  it("keeps concurrent inbox actions locked independently through out-of-order failure", async () => {
    let pending = new Set<string>();
    const run = createInboxActionRunner(ids => { pending = ids; });
    let finish!: () => void;
    const first = run("review", () => new Promise<void>(resolve => { finish = resolve; }));
    const second = run("retry", async () => { throw new Error("retry failed"); });
    expect([...pending]).toEqual(["review", "retry"]);
    const duplicate = vi.fn(async () => {});
    await run("review", duplicate);
    await expect(second).rejects.toThrow("retry failed");
    expect([...pending]).toEqual(["review"]);
    await run("review", duplicate);
    expect(duplicate).not.toHaveBeenCalled();
    await run("retry", duplicate);
    expect(duplicate).toHaveBeenCalledOnce();
    finish();
    await first;
    expect(pending.size).toBe(0);
  });

  it.each(["zh", "en"] as const)("preserves acceptance, clarification and empty inbox in %s", locale => {
    const props = {
      locale, workflowRunsByTaskId: runs, onOpenRun: vi.fn(), onAcceptTask: vi.fn(),
      onApproveNode: vi.fn(), onOpenClarification: vi.fn(), onRequestChangesNode: vi.fn(), onRetryNode: vi.fn()
    };
    const base = { projectId: "p", requirementId: "r", requirementTitle: "Release", summary: "", detail: "", updatedAt: "" };
    expect(renderToStaticMarkup(<AttentionInboxPanel {...props} items={[]} />)).toBe("");
    const html = renderToStaticMarkup(<AttentionInboxPanel {...props} items={[
      { ...base, id: "a", kind: "task_acceptance" },
      { ...base, id: "b", kind: "requirement_clarification" },
      { ...base, id: "c", kind: "node_failed", taskId: "tsk_1", workflowRunId: "wfr_1" }
    ]} />);
    const copy = getMessages(locale).workspace;
    expect(html).toContain(copy.acceptRequirement);
    expect(html).toContain(copy.answerClarification);
    expect(html).toContain(locale === "zh" ? "查看运行" : "View run");
    expect(html.match(/aria-haspopup="dialog"/g)).toHaveLength(1);
    const acceptance = renderToStaticMarkup(<AttentionInboxPanel {...props}
      workflowRunsByTaskId={{ tsk_1: [inboxRun("ready", "succeeded")] }}
      items={[{ ...base, id: "d", kind: "task_acceptance", taskId: "tsk_1" }]}
    />);
    expect(acceptance).toContain('aria-haspopup="dialog"');
    expect(acceptance).toContain(copy.viewRun);
    expect(acceptance.indexOf(copy.viewRun)).toBeLessThan(acceptance.indexOf(getMessages(locale).taskViews.complete));
  });

  it("renders Attention Inbox with approve, request changes, and retry controls", () => {
    const html = renderToStaticMarkup(
      <AttentionInboxPanel
        workflowRunsByTaskId={runs}
        onOpenRun={vi.fn()}
        items={[
          {
            attemptCount: 1,
            detail: "Draft ready for review",
            id: "inbox_review_1",
            kind: "node_review",
            nodeId: "review",
            nodeRunId: "ndr_1",
            projectId: "proj_1",
            requirementId: "req_1",
            requirementTitle: "Launch Loop",
            summary: 'Node "review" on "Task A" awaits human review',
            taskId: "tsk_1",
            taskTitle: "Task A",
            updatedAt: "2026-12-16T00:00:00.000Z",
            workflowRunId: "wfr_1"
          },
          {
            attemptCount: 3,
            detail: "Tests failed after 2 retries",
            id: "inbox_blocked_1",
            kind: "node_blocked",
            nodeId: "implement",
            nodeRunId: "ndr_2",
            projectId: "proj_1",
            requirementId: "req_1",
            requirementTitle: "Launch Loop",
            summary: 'Node "implement" on "Task B" is blocked',
            taskId: "tsk_2",
            taskTitle: "Task B",
            updatedAt: "2026-12-16T00:00:00.000Z",
            workflowRunId: "wfr_2"
          }
        ]}
        locale="zh"
        onAcceptTask={vi.fn()}
        onApproveNode={vi.fn()}
        onOpenClarification={vi.fn()}
        onRequestChangesNode={vi.fn()}
        onRetryNode={vi.fn()}
      />
    );

    expect(html).toContain("当前有 2 项需要你处理");
    expect(html.match(/查看运行/g)).toHaveLength(1);
    expect(html).toContain("通过");
    expect(html).toContain("打回重跑");
    expect(html).toContain("重试节点");
  });

  it("renders Project Workspace, Triggers, and Publishers panel", () => {
    const html = renderToStaticMarkup(
      <ProjectIntegrationsPanel
        locale="zh"
        onProjectUpdated={vi.fn()}
        onRefreshWorkspace={vi.fn()}
        project={{
          artifactStorageMode: "local-only",
          autonomyMode: "auto",
          createdAt: "2026-12-16T00:00:00.000Z",
          dbStrategy: "sqlite",
          defaultExecutorType: "local-cli",
          defaultLocalCliPreset: "claude",
          id: "proj_1",
          name: "Demo",
          updatedAt: "2026-12-16T00:00:00.000Z",
          workspacePath: "/tmp/demo"
        }}
        workflowFiles={[
          {
            createdAt: "2026-12-16T00:00:00.000Z",
            definition: "{}",
            id: "wff_1",
            name: "代码编写模板",
            nodeCount: 2
          }
        ]}
      />
    );

    expect(html).toContain("/tmp/demo");
    expect(html).toContain("添加来源");
    expect(html).toContain("添加规则");
    expect(html).toContain("配置环境");
    expect(html).not.toContain("integration-create-form");
  });

  it("renders Codex-style Task Mode workspace with New Task composer and multi-model collaboration controls", () => {
    const makeCliSettings = (items: Array<[string, string]>) => ({
      defaultExecutorType: "local-cli" as const,
      defaultLocalCliPreset: items[0]?.[0] ?? "",
      defaultModelConfigId: items[0] ? `mc_${items[0][0]}` : "",
      dynamicStrategy: false,
      localCliCommandOverride: "",
      localCliConfigured: items.length > 0,
      localCliExtraArgs: "",
      localCliModel: "",
      localCliPermissionMode: "auto-approve" as const,
      maxWorkflowDurationSeconds: 3600,
      modelBaseUrl: "https://api.openai.com/v1",
      modelConfigs: items.map(([preset, name]) => ({
        apiKeyConfigured: false,
        configured: true,
        createdAt: "2026-12-16T00:00:00.000Z",
        id: `mc_${preset}`,
        kind: "local-cli" as const,
        localCliPreset: preset,
        name,
        updatedAt: "2026-12-16T00:00:00.000Z"
      })),
      modelConfigured: false,
      modelName: "gpt-4.1-mini",
      modelProvider: "openai-compatible" as const,
      nodeTimeoutSeconds: 600,
      updatedAt: "2026-12-16T00:00:00.000Z"
    });
    const emptyHtml = renderToStaticMarkup(
      <TaskModeWorkspace
        executionSettings={makeCliSettings([["claude", "Claude Code"]])}
        localClis={[
          {
            binary: "claude",
            description: "Claude Code CLI",
            docsHint: "claude -p",
            id: "claude",
            installed: true,
            name: "Claude Code",
            resolvedPath: "/mock/claude",
            supportsAutoApprove: true,
            supportsModelFlag: true,
            version: "2.1"
          },
          {
            binary: "codex",
            description: "Codex CLI",
            docsHint: "codex exec",
            id: "codex",
            installed: true,
            name: "Codex CLI",
            resolvedPath: "/mock/codex",
            supportsAutoApprove: true,
            supportsModelFlag: true,
            version: "0.17"
          }
        ]}
        locale="zh"
        onCreateProject={vi.fn()}
        onOpenSettings={vi.fn()}
        onTaskCreated={vi.fn()}
        onTaskDeleted={vi.fn()}
        onTaskUpdated={vi.fn()}
        onWorkflowRunsUpdated={vi.fn()}
        project={{
          artifactStorageMode: "local-only",
          autonomyMode: "auto",
          createdAt: "2026-12-16T00:00:00.000Z",
          dbStrategy: "sqlite",
          defaultExecutorType: "local-cli",
          defaultLocalCliPreset: "claude",
          id: "proj_1",
          name: "Demo",
          taskDefaults: {
            strategy: "quick", isolated: true, commands: "",
            models: ["local-cli:claude"], mode: "single"
          },
          updatedAt: "2026-12-16T00:00:00.000Z",
          workspacePath: "/tmp/demo"
        }}
        tasks={[]}
        workflowRunsByTaskId={{}}
      />
    );

    expect(emptyHtml).toContain("新建任务");
    expect(emptyHtml).toContain("这次想完成什么？");
    expect(emptyHtml).toContain('data-forge-hint="只读巡检项目的功能、代码质量、体验与测试缺口，不修改文件"');
    expect(emptyHtml).toContain('data-forge-hint="只读审查核心模块代码，排查高影响 Bug、可维护性隐患与性能瓶颈"');
    expect(emptyHtml).toContain('data-forge-hint="先阅读代码并拆解实现方案、涉及文件与验证步骤，不修改文件"');
    expect(emptyHtml).toContain('data-forge-hint="只读梳理项目目录结构、核心数据流、入口文件与常用开发测试命令"');
    expect(emptyHtml).toContain("forge-cat-companion");
    expect(emptyHtml).toContain("执行策略，快速执行");
    expect(emptyHtml).toContain("Claude Code");
    expect(emptyHtml).toContain("更多设置");
    expect(emptyHtml).not.toContain("执行并验证");
    expect(emptyHtml).toContain("添加图片");
    expect(emptyHtml).toContain("进行中");
    expect(emptyHtml).toContain('data-testid="agent-picker"');
    expect(emptyHtml).not.toContain("Agent 协作方式");
    expect(emptyHtml).not.toContain("codex-model-pills");
    expect(emptyHtml).not.toContain("Codex CLI");

    const readOnlyWithInstalledHtml = renderToStaticMarkup(
      <TaskModeWorkspace
        executionSettings={makeCliSettings([["agy", "Antigravity CLI"], ["claude", "Claude Code"], ["trae", "TRAE CLI"]])}
        localClis={[
          {
            binary: "agy",
            description: "Antigravity CLI",
            docsHint: "agy -p",
            id: "agy",
            installed: true,
            name: "Antigravity CLI",
            resolvedPath: "/mock/agy",
            supportsAutoApprove: true,
            supportsModelFlag: true,
            version: "1.0"
          },
          {
            binary: "claude",
            description: "Claude Code CLI",
            docsHint: "claude -p",
            id: "claude",
            installed: true,
            name: "Claude Code",
            resolvedPath: "/mock/claude",
            supportsAutoApprove: true,
            supportsModelFlag: true,
            version: "2.1"
          },
          {
            binary: "traecli",
            description: "TRAE CLI",
            docsHint: "traecli exec",
            id: "trae",
            installed: true,
            name: "TRAE CLI",
            resolvedPath: "/mock/traecli",
            supportsAutoApprove: true,
            supportsModelFlag: true,
            version: "1.0"
          }
        ]}
        locale="zh"
        onCreateProject={vi.fn()}
        onOpenSettings={vi.fn()}
        onTaskCreated={vi.fn()}
        onTaskDeleted={vi.fn()}
        onTaskUpdated={vi.fn()}
        onWorkflowRunsUpdated={vi.fn()}
        project={{
          artifactStorageMode: "local-only",
          autonomyMode: "auto",
          createdAt: "2026-12-16T00:00:00.000Z",
          dbStrategy: "sqlite",
          defaultExecutorType: "local-cli",
          defaultLocalCliPreset: "agy",
          id: "proj_ro_1",
          name: "Demo",
          taskDefaults: {
            strategy: "analysis", isolated: true, commands: "",
            models: ["local-cli:agy"], mode: "single"
          },
          updatedAt: "2026-12-16T00:00:00.000Z",
          workspacePath: "/tmp/demo"
        }}
        tasks={[]}
        workflowRunsByTaskId={{}}
      />
    );
    expect(readOnlyWithInstalledHtml).toContain("请选择支持只读的执行器（当前可用：Claude Code、TRAE CLI）。实施前可切换模型。");
    expect(readOnlyWithInstalledHtml).not.toContain("只读模式不运行验证命令");
    expect(readOnlyWithInstalledHtml).not.toContain("Codex");

    const readOnlyWithoutInstalledHtml = renderToStaticMarkup(
      <TaskModeWorkspace
        executionSettings={makeCliSettings([["agy", "Antigravity CLI"]])}
        localClis={[
          {
            binary: "agy",
            description: "Antigravity CLI",
            docsHint: "agy -p",
            id: "agy",
            installed: true,
            name: "Antigravity CLI",
            resolvedPath: "/mock/agy",
            supportsAutoApprove: true,
            supportsModelFlag: true,
            version: "1.0"
          }
        ]}
        locale="zh"
        onCreateProject={vi.fn()}
        onOpenSettings={vi.fn()}
        onTaskCreated={vi.fn()}
        onTaskDeleted={vi.fn()}
        onTaskUpdated={vi.fn()}
        onWorkflowRunsUpdated={vi.fn()}
        project={{
          artifactStorageMode: "local-only",
          autonomyMode: "auto",
          createdAt: "2026-12-16T00:00:00.000Z",
          dbStrategy: "sqlite",
          defaultExecutorType: "local-cli",
          defaultLocalCliPreset: "agy",
          id: "proj_ro_2",
          name: "Demo",
          taskDefaults: {
            strategy: "analysis", isolated: true, commands: "",
            models: ["local-cli:agy"], mode: "single"
          },
          updatedAt: "2026-12-16T00:00:00.000Z",
          workspacePath: "/tmp/demo"
        }}
        tasks={[]}
        workflowRunsByTaskId={{}}
      />
    );
    expect(readOnlyWithoutInstalledHtml).toContain("请选择支持只读的本机 CLI 或模型 API。实施前可切换模型。");
    expect(readOnlyWithoutInstalledHtml).not.toContain("Codex");

    const threadHtml = renderToStaticMarkup(
      <TaskModeWorkspace
        executionSettings={null}
        localClis={[
          {
            binary: "claude",
            description: "Claude Code CLI",
            docsHint: "claude -p",
            id: "claude",
            installed: true,
            name: "Claude Code",
            resolvedPath: "/mock/claude",
            supportsAutoApprove: true,
            supportsModelFlag: true,
            version: "2.1"
          },
          {
            binary: "codex",
            description: "Codex CLI",
            docsHint: "codex exec",
            id: "codex",
            installed: true,
            name: "Codex CLI",
            resolvedPath: "/mock/codex",
            supportsAutoApprove: true,
            supportsModelFlag: true,
            version: "0.17"
          }
        ]}
        locale="zh"
        onCreateProject={vi.fn()}
        onOpenSettings={vi.fn()}
        onTaskCreated={vi.fn()}
        onTaskDeleted={vi.fn()}
        onTaskUpdated={vi.fn()}
        onWorkflowRunsUpdated={vi.fn()}
        project={{
          artifactStorageMode: "local-only",
          autonomyMode: "auto",
          createdAt: "2026-12-16T00:00:00.000Z",
          dbStrategy: "sqlite",
          defaultExecutorType: "local-cli",
          defaultLocalCliPreset: "claude",
          id: "proj_1",
          name: "Demo",
          updatedAt: "2026-12-16T00:00:00.000Z",
          workspacePath: "/tmp/demo"
        }}
        tasks={[
          {
            body: "Refactor core parser",
            collaborationMode: "sequential",
            collaborators: [
              {
                executorType: "local-cli",
                id: "local-cli:claude",
                label: "Claude Code",
                localCliPreset: "claude"
              },
              {
                executorType: "local-cli",
                id: "local-cli:codex",
                label: "Codex CLI",
                localCliPreset: "codex"
              }
            ],
            createdAt: "2026-12-16T00:00:00.000Z",
            deletedAt: null,
            dependsOn: [],
            executorLabel: "Claude Code + Codex CLI",
            executorType: "local-cli",
            id: "tsk_1",
            localCliPreset: "claude",
            mode: "direct",
            projectId: "proj_1",
            requirementId: "direct:proj_1",
            sourceItemId: "tsk_1",
            status: "pending_acceptance",
            title: "Speed up parser",
            updatedAt: "2026-12-16T00:00:00.000Z",
            verifyCommands: ["pnpm test"]
          }
        ]}
        workflowRunsByTaskId={{}}
      />
    );

    expect(threadHtml).toContain("Speed up parser");
    expect(threadHtml).toContain("Claude Code → Codex CLI");
    expect(threadHtml).toContain("task-chat-stream");
    expect(threadHtml).toContain("task-chat-composer");
  });

  it("renders multi-turn chat bubbles for direct tasks with multiple runs", () => {
    const chatHtml = renderToStaticMarkup(
      <TaskModeWorkspace
        executionSettings={null}
        localClis={[
          {
            binary: "codex",
            description: "Codex CLI",
            docsHint: "codex exec",
            id: "codex",
            installed: true,
            name: "Codex CLI",
            resolvedPath: "/mock/codex",
            supportsAutoApprove: true,
            supportsModelFlag: true,
            version: "0.178.0"
          }
        ]}
        locale="zh"
        onCreateProject={vi.fn()}
        onOpenSettings={vi.fn()}
        onTaskCreated={vi.fn()}
        onTaskDeleted={vi.fn()}
        onTaskUpdated={vi.fn()}
        onWorkflowRunsUpdated={vi.fn()}
        project={{
          artifactStorageMode: "local-only",
          autonomyMode: "auto",
          createdAt: "2026-12-16T00:00:00.000Z",
          dbStrategy: "sqlite",
          defaultExecutorType: "local-cli",
          defaultLocalCliPreset: "codex",
          id: "proj_1",
          name: "Demo",
          updatedAt: "2026-12-16T00:00:00.000Z",
          workspacePath: "/tmp/demo"
        }}
        tasks={[
          {
            body: "hi",
            collaborationMode: "single",
            collaborators: [
              {
                executorType: "local-cli",
                id: "local-cli:codex",
                label: "Codex CLI",
                localCliPreset: "codex"
              }
            ],
            createdAt: "2026-12-16T00:00:00.000Z",
            deletedAt: null,
            dependsOn: [],
            executorLabel: "Local CLI · Codex CLI",
            executorType: "local-cli",
            id: "tsk_chat",
            localCliPreset: "codex",
            mode: "direct",
            projectId: "proj_1",
            requirementId: "direct:proj_1",
            sourceItemId: "tsk_chat",
            status: "completed",
            title: "hi",
            updatedAt: "2026-12-16T00:05:00.000Z",
            verifyCommands: []
          }
        ]}
        workflowRunsByTaskId={{
          tsk_chat: [
            {
              nodeRuns: [
                {
                  attemptCount: 1,
                  createdAt: "2026-12-16T00:00:00.000Z",
                  dependsOn: [],
                  errorMessage: null,
                  finishedAt: "2026-12-16T00:00:05.000Z",
                  id: "ndr_1",
                  nodeId: "execute",
                  output: "Hello! How can I help?",
                  reviewFeedback: null,
                  sortOrder: 0,
                  startedAt: "2026-12-16T00:00:01.000Z",
                  status: "succeeded",
                  updatedAt: "2026-12-16T00:00:05.000Z",
                  verificationOutput: null,
                  workflowRunId: "wfr_1"
                }
              ],
              workflowRun: {
                createdAt: "2026-12-16T00:00:00.000Z",
                executorAssignments: {
                  execute: {
                    executorLabel: "Local CLI · Codex CLI",
                    executorType: "local-cli",
                    localCliPreset: "codex"
                  }
                },
                id: "wfr_1",
                status: "succeeded",
                taskId: "tsk_chat",
                updatedAt: "2026-12-16T00:00:05.000Z",
                workflowFileId: "direct-task"
              }
            },
            {
              nodeRuns: [
                {
                  attemptCount: 1,
                  createdAt: "2026-12-16T00:01:00.000Z",
                  dependsOn: [],
                  errorMessage: null,
                  finishedAt: "2026-12-16T00:01:05.000Z",
                  id: "ndr_2",
                  nodeId: "execute",
                  output: "Here is a quicksort example:\n```ts\nconst sort = (a: number[]) => a;\n```",
                  reviewFeedback: "写一个快排",
                  sortOrder: 0,
                  startedAt: "2026-12-16T00:01:01.000Z",
                  status: "succeeded",
                  updatedAt: "2026-12-16T00:01:05.000Z",
                  verificationOutput: null,
                  workflowRunId: "wfr_2"
                }
              ],
              workflowRun: {
                createdAt: "2026-12-16T00:01:00.000Z",
                executorAssignments: {
                  execute: {
                    executorLabel: "Local CLI · Codex CLI",
                    executorType: "local-cli",
                    localCliPreset: "codex"
                  }
                },
                id: "wfr_2",
                status: "succeeded",
                taskId: "tsk_chat",
                updatedAt: "2026-12-16T00:01:05.000Z",
                workflowFileId: "direct-task"
              }
            }
          ]
        }}
      />
    );

    expect(chatHtml).toContain("Hello! How can I help?");
    expect(chatHtml).toContain("写一个快排");
    expect(chatHtml).toContain("codex-chat-code-block");
    expect(chatHtml).toContain("const sort = (a: number[]) =&gt; a;");
    expect(chatHtml).toContain('data-testid="task-workspace-bar"');
    expect(chatHtml).toContain("/tmp/demo");
    expect(chatHtml).toContain('data-testid="workspace-files-toggle"');
    expect(chatHtml).toContain('data-testid="git-changes-toggle"');
    expect(chatHtml).toContain('data-testid="node-duration-ndr_2"');
    expect(chatHtml).toContain("4.0s");
  });

  it("renders rich Markdown, collapsible execution trace, and native session pill", () => {
    const richHtml = renderToStaticMarkup(
      <TaskModeWorkspace
        executionSettings={null}
        localClis={[]}
        locale="zh"
        onCreateProject={vi.fn()}
        onOpenSettings={vi.fn()}
        onTaskCreated={vi.fn()}
        onTaskDeleted={vi.fn()}
        onTaskUpdated={vi.fn()}
        onWorkflowRunsUpdated={vi.fn()}
        project={{
          artifactStorageMode: "local-only",
          autonomyMode: "auto",
          createdAt: "2026-12-16T00:00:00.000Z",
          dbStrategy: "sqlite",
          defaultExecutorType: "local-cli",
          defaultLocalCliPreset: "claude",
          id: "proj_rich",
          name: "RichDemo",
          updatedAt: "2026-12-16T00:00:00.000Z",
          workspacePath: "/tmp/rich-repo"
        }}
        tasks={[
          {
            body: "检查构建",
            collaborationMode: "single",
            collaborators: [],
            createdAt: "2026-12-16T00:00:00.000Z",
            deletedAt: null,
            dependsOn: [],
            executorLabel: "Local CLI · Claude Code",
            executorType: "local-cli",
            id: "tsk_rich",
            localCliPreset: "claude",
            mode: "direct",
            projectId: "proj_rich",
            requirementId: "direct:proj_rich",
            sourceItemId: "tsk_rich",
            status: "completed",
            title: "检查构建",
            updatedAt: "2026-12-16T00:00:12.000Z",
            verifyCommands: []
          }
        ]}
        workflowRunsByTaskId={{
          tsk_rich: [
            {
              nodeRuns: [
                {
                  attemptCount: 1,
                  createdAt: "2026-12-16T00:00:00.000Z",
                  dependsOn: [],
                  errorMessage: null,
                  finishedAt: "2026-12-16T00:00:12.000Z",
                  id: "ndr_rich",
                  nodeId: "execute",
                  output:
                    "## 构建结论\n\n| 项 | 状态 |\n| --- | --- |\n| test | **通过** |\n\n- 已修复 `app.ts`",
                  reviewFeedback: null,
                  sessionId: "sess_abc",
                  sortOrder: 0,
                  startedAt: "2026-12-16T00:00:00.000Z",
                  status: "succeeded",
                  trace: [
                    {
                      id: "t1",
                      kind: "command",
                      output: "PASS",
                      status: "succeeded",
                      title: "Bash: pnpm test"
                    }
                  ],
                  updatedAt: "2026-12-16T00:00:12.000Z",
                  verificationOutput: null,
                  workflowRunId: "wfr_rich"
                }
              ],
              workflowRun: {
                createdAt: "2026-12-16T00:00:00.000Z",
                executorAssignments: {
                  execute: {
                    executorLabel: "Local CLI · Claude Code",
                    executorType: "local-cli",
                    localCliPreset: "claude"
                  }
                },
                id: "wfr_rich",
                status: "succeeded",
                taskId: "tsk_rich",
                updatedAt: "2026-12-16T00:00:12.000Z",
                workflowFileId: "direct-task"
              }
            }
          ]
        }}
      />
    );

    expect(richHtml).toContain("原生会话");
    expect(richHtml).toContain('data-testid="node-execution-trace"');
    expect(richHtml).toContain("Bash: pnpm test");
    expect(richHtml).toContain("md-table");
    expect(richHtml).toContain("构建结论");
    expect(richHtml).toContain("md-inline-code");
    expect(richHtml).toContain("12.0s");
  });

  it("renders GitChangesPanel commit composer, branch trigger, and WorkspaceDirectoryPicker", () => {
    const files = [
      {
        additions: 14,
        deletions: 2,
        path: "apps/forge/src/git-workspace.ts",
        staged: false,
        status: "modified" as const
      },
      {
        additions: 8,
        deletions: 0,
        path: "apps/forge/src/git-workspace.test.ts",
        staged: false,
        status: "untracked" as const
      }
    ];
    expect(buildSuggestedCommitMessage(files, "修复 Git 分支切换异常")).toBe(
      "fix(forge): 修复 Git 分支切换异常"
    );
    expect(buildSuggestedBranchName("Fix branch switch bug")).toBe(
      "fix/fix-branch-switch-bug"
    );

    const gitHtml = renderToStaticMarkup(
      <GitChangesPanel
        activeTaskTitle="支持一键提交代码"
        gitStatus={{
          branch: "master",
          branches: ["master", "feat/loop"],
          changedFiles: files,
          exists: true,
          headSha: "1d74c66",
          isGitRepo: true,
          suggestedVerifyCommands: ["pnpm typecheck", "pnpm test"],
          totalAdditions: 22,
          totalDeletions: 2,
          workspacePath: "/tmp/repo"
        }}
        isLoading={false}
        locale="zh"
        onClose={vi.fn()}
        onEditWorkspacePath={vi.fn()}
        onRefresh={vi.fn()}
        onStatusUpdated={vi.fn()}
        projectId="proj_1"
      />
    );

    expect(gitHtml).toContain('data-testid="git-branch-trigger"');
    expect(gitHtml).toContain('data-testid="git-commit-composer"');
    expect(gitHtml).toContain("自动拟定");
    expect(gitHtml).toContain("提交变更 (2)");

    const pickerHtml = renderToStaticMarkup(
      <WorkspaceDirectoryPicker
        locale="zh"
        onSelect={vi.fn()}
        value="/tmp/repo"
      />
    );
    expect(pickerHtml).toContain('data-testid="workspace-directory-picker"');
    expect(pickerHtml).toContain("本地 Git 仓库");
    expect(pickerHtml).toContain("浏览文件夹");
    expect(isPathLikeWorkspaceQuery("~/tmp")).toBe(true);
    expect(isPathLikeWorkspaceQuery("/tmp")).toBe(true);
    expect(isPathLikeWorkspaceQuery("./local")).toBe(true);
    expect(isPathLikeWorkspaceQuery("Codes/extend")).toBe(true);
    expect(isPathLikeWorkspaceQuery("forge")).toBe(false);

    const createDialogHtml = renderToStaticMarkup(
      <ProjectManagerModal
        initialCreateOpen={true}
        locale="zh"
        onClose={vi.fn()}
        onCreateProject={vi.fn()}
        onDeleteProject={vi.fn()}
        onRenameProject={vi.fn()}
        onSelectProject={vi.fn()}
        projects={[]}
        requirements={[]}
        selectedProjectId=""
        tasks={[]}
      />
    );
    expect(createDialogHtml).toContain('data-testid="project-manager-open-create"');
    expect(createDialogHtml).toContain('data-testid="project-create-dialog"');
    expect(createDialogHtml).toContain('id="project-create-dialog-heading"');
  });
});
