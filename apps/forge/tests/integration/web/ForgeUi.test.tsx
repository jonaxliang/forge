import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  ExecutorBadge,
  ForgeAlert,
  ForgeButton,
  ForgeCheckbox,
  ForgeDialog,
  ForgeField,
  ForgeFileInput,
  ForgeList,
  ForgeListItem,
  ForgeNumberInput,
  ForgeSelect,
  IconButton,
  MoreHorizontalIcon,
  SegmentedControl
} from "@forge/ui";
import { TaskModeWorkspace } from "../../../web/src/features/tasks/TaskModeWorkspace";
import { TaskReview } from "../../../web/src/features/tasks/TaskReview";

describe("@forge/ui signature components & Task Mode integration", () => {
  it("preserves form semantics and local layout classes on Forge controls", () => {
    const html = renderToStaticMarkup(
      <>
        <ForgeSelect multiple defaultValue={["b"]}>
          <option value="a">Alpha</option>
          <option value="b">Beta</option>
        </ForgeSelect>
        <ForgeCheckbox className="git-file-checkbox" defaultChecked />
        <ForgeNumberInput min={10} max={60} />
        <ForgeFileInput accept=".wf" />
      </>
    );
    expect(html).toContain('class="forge-select"');
    expect(html).toContain('multiple=""');
    expect(html).toContain('value="b" selected=""');
    expect(html).toContain('class="forge-checkbox git-file-checkbox"');
    expect(html).toContain('checked=""');
    expect(html).toContain('min="10" max="60"');
    expect(html).toContain('type="number"');
    expect(html).toContain('accept=".wf"');
    expect(html).toContain('type="file"');
  });

  it("renders square IconButton with non-shrinking MoreHorizontalIcon", () => {
    const html = renderToStaticMarkup(
      <IconButton active aria-label="更多操作" size="sm">
        <MoreHorizontalIcon />
      </IconButton>
    );

    expect(html).toContain("forge-icon-btn");
    expect(html).toContain("forge-icon-btn--sm");
    expect(html).toContain("is-active");
    expect(html).toContain("forge-icon-svg");
    expect(html).toContain('cx="3.25"');
    expect(html).toContain('cx="12.75"');
  });

  it("renders ForgeButton, SegmentedControl, and ExecutorBadge primitives", () => {
    const html = renderToStaticMarkup(
      <div>
        <ForgeButton active size="sm" variant="ember">
          验收通过
        </ForgeButton>
        <SegmentedControl
          aria-label="工作模式切换"
          onChange={vi.fn()}
          options={[
            { label: "任务模式", value: "tasks" },
            { label: "工作流模式", value: "control-room" }
          ]}
          selectionAttr="aria-current"
          tone="ember"
          value="tasks"
        />
        <ExecutorBadge
          kind="local-cli"
          label="Codex CLI"
          onClick={vi.fn()}
          ready
          running
          showChevron
        />
      </div>
    );

    expect(html).toContain("forge-btn--ember");
    expect(html).toContain("forge-segmented--ember");
    expect(html).toContain('aria-current="page"');
    expect(html).toContain("forge-executor-badge");
    expect(html).toContain("CLI");
    expect(html).toContain("is-pulsing");
  });

  function renderThread(scenario: "failed" | "quick" | "plan" | "queued") {
    const errorMsg =
      "Local CLI \"Codex CLI\" failed (exit 2): error: unexpected argument '--full-auto' found";
    const task = {
      body: "hi",
      collaborationMode: "single" as const,
      collaborators: [
        {
          executorType: "local-cli" as const,
          id: "local-cli:codex",
          label: "Codex CLI",
          localCliPreset: "codex"
        }
      ],
      createdAt: "2026-12-21T11:03:00.000Z",
      deletedAt: null,
      dependsOn: [],
      execution: {
        isolated: false,
        pending: [],
        strategy: "quick" as const
      },
      executorLabel: "Local CLI · Codex CLI",
      executorType: "local-cli" as const,
      id: "tsk_fail",
      localCliPreset: "codex",
      mode: "direct" as const,
      projectId: "proj_1",
      requirementId: "direct:proj_1",
      sourceItemId: "tsk_fail",
      status: "failed" as const,
      title: "hi",
      updatedAt: "2026-12-21T11:03:01.000Z",
      verifyCommands: []
    };
    const run = {
      nodeRuns: [
        {
          attemptCount: 1,
          createdAt: "2026-12-21T11:03:00.000Z",
          dependsOn: [],
          errorMessage: errorMsg,
          finishedAt: "2026-12-21T11:03:00.100Z",
          id: "ndr_fail",
          trace: [{
            id: "routing:1", kind: "status" as const, status: "failed" as const,
            title: "Execute task with Codex CLI · standard / balanced · Local CLI · Codex CLI · powerful"
          }],
          nodeId: "execute",
          output: null,
          reviewFeedback: null,
          sortOrder: 0,
          startedAt: "2026-12-21T11:03:00.000Z",
          status: "failed" as const,
          updatedAt: "2026-12-21T11:03:00.100Z",
          verificationOutput: null,
          workflowRunId: "wfr_fail"
        }
      ],
      workflowRun: {
        createdAt: "2026-12-21T11:03:00.000Z",
        executorAssignments: {
          execute: {
            executorLabel: "Local CLI · Codex CLI",
            executorType: "local-cli" as const,
            localCliPreset: "codex"
          }
        },
        id: "wfr_fail",
        status: "failed" as const,
        taskId: "tsk_fail",
        updatedAt: "2026-12-21T11:03:00.100Z",
        workflowFileId: "direct-task"
      }
    };

    const success = scenario !== "failed";
    const selectedTask = success ? {
      ...task, status: "pending_acceptance" as const,
      execution: {
        ...task.execution,
        strategy: scenario === "plan" ? "plan" as const : "quick" as const,
        pending: scenario === "queued" ? ["next"] : []
      }
    } : task;
    const completed = {
      workflowRun: { ...run.workflowRun, id: "latest", status: "succeeded" as const },
      nodeRuns: run.nodeRuns.map(node => ({
        ...node, id: "reply", workflowRunId: "latest", errorMessage: null,
        output: "Latest answer", status: "succeeded" as const, trace: []
      }))
    };
    return renderToStaticMarkup(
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
            version: "0.178"
          }
        ]}
        locale={scenario === "plan" ? "en" : "zh"}
        onCreateProject={vi.fn()}
        onOpenSettings={vi.fn()}
        onTaskCreated={vi.fn()}
        onTaskDeleted={vi.fn()}
        onTaskUpdated={vi.fn()}
        onWorkflowRunsUpdated={vi.fn()}
        project={{
          artifactStorageMode: "local-only",
          autonomyMode: "auto",
          createdAt: "2026-12-21T00:00:00.000Z",
          dbStrategy: "sqlite",
          defaultExecutorType: "local-cli",
          defaultLocalCliPreset: "codex",
          id: "proj_1",
          name: "Demo",
          updatedAt: "2026-12-21T00:00:00.000Z"
        }}
        tasks={[selectedTask]}
        workflowRunsByTaskId={{ tsk_fail: success ? [run, completed] : [run] }}
      />
    );
  }

  it("attaches only one collapsed quick disclosure to the latest reply", () => {
    const html = renderThread("quick");
    expect(html.match(/class="task-run-details"/g)).toHaveLength(1);
    expect(html).toMatch(/Latest answer<\/p>\s*<\/div><\/div><details class="task-run-details"/);
    expect(html).toContain("执行详情");
    expect(html).not.toContain("不含首次执行");
    expect(html).not.toContain("forge-receipt");
  });

  it("keeps other strategies separate and queued actions visible", () => {
    const html = renderThread("plan");
    expect(html).toContain("Run details");
    expect(html).toContain('class="task-run-details"');
    const queued = renderThread("queued");
    expect(queued).toContain("继续执行");
    expect(queued).not.toContain("task-run-details");
  });

  it("deduplicates CLI errorMessage between chat diagnostic and ExecutionReceipt in failed Task Mode threads", () => {
    const html = renderThread("failed");
    // Uses IconButton (not .button-secondary padding) for More actions
    expect(html).toContain('data-testid="task-more-actions"');
    expect(html).toContain("forge-icon-btn");
    expect(html).not.toContain("button-secondary codex-more-btn");

    // Uses DiagnosticCallout + ExecutionReceipt without repeating error text twice
    expect(html).toContain("forge-diagnostic");
    expect(html).toContain("forge-receipt");
    expect(html).toContain("执行摘要");
    expect(html).toContain("根据日志修复");
    expect(html).toContain("将失败原因和验证日志发给模型");
    expect(html).toContain("Codex CLI · 常规任务 · 均衡 · 强力档");
    expect(html.split("--full-auto").length - 1).toBe(1);
  });

  it("surfaces distinct reviewFeedback inside ExecutionReceipt when review gate fails without errorMessage", () => {
    const html = renderToStaticMarkup(
      <TaskReview
        isZh
        onComplete={vi.fn()}
        busy={false}
        setBusy={vi.fn()}
        onConsume={vi.fn()}
        onContinue={vi.fn()}
        onFork={vi.fn()}
        onUpdate={vi.fn()}
        run={{
          nodeRuns: [
            {
              attemptCount: 2,
              createdAt: "2026-12-21T11:03:00.000Z",
              dependsOn: [],
              errorMessage: null,
              finishedAt: "2026-12-21T11:03:05.000Z",
              id: "ndr_rev",
              nodeId: "review",
              trace: [
                { id: "usage", kind: "status", status: "succeeded", title: "Tokens · ↑ 42 · ↓ 9" },
                { id: "resumed", kind: "status", status: "succeeded", title: "Session resumed" }
              ],
              output: "Needs test",
              reviewFeedback: "缺少边界单元测试",
              sortOrder: 1,
              startedAt: "2026-12-21T11:03:01.000Z",
              status: "blocked",
              updatedAt: "2026-12-21T11:03:05.000Z",
              verificationOutput: null,
              workflowRunId: "wfr_rev"
            }
          ],
          workflowRun: {
            createdAt: "2026-12-21T11:03:00.000Z",
            executorAssignments: {},
            id: "wfr_rev",
            status: "failed",
            taskId: "tsk_rev",
            updatedAt: "2026-12-21T11:03:05.000Z",
            workflowFileId: "direct-task"
          }
        }}
        task={{
          body: "implement feature",
          createdAt: "2026-12-21T11:03:00.000Z",
          deletedAt: null,
          dependsOn: [],
          execution: { isolated: false, pending: [], strategy: "loop" },
          executorLabel: "Local CLI · Claude Code",
          executorType: "local-cli",
          id: "tsk_rev",
          mode: "direct",
          projectId: "proj_1",
          requirementId: "direct:proj_1",
          sourceItemId: "tsk_rev",
          status: "failed",
          title: "implement feature",
          updatedAt: "2026-12-21T11:03:05.000Z"
        }}
      />
    );

    expect(html).toContain("执行并验证");
    expect(html.match(/role="tooltip"/g)).toHaveLength(6);
    expect(html).toContain("不含首次执行");
    expect(html).toContain("输入 Token");
    expect(html).toContain("输出 Token");
    expect(html).not.toContain("美元费用");
    expect(html).toContain("复用了之前的原生会话");
    expect(html).toContain("缺少边界单元测试");
    expect(html).toContain("评审与阻塞反馈");
  });

  it("renders ForgeDialog, ForgeField, ForgeAlert, and ForgeList global primitives", () => {
    const html = renderToStaticMarkup(
      <ForgeDialog
        closeLabel="关闭"
        data-testid="task-model-switcher-dialog"
        description="hi"
        eyebrow="HARNESS · 执行器编排"
        footer={<ForgeButton variant="ember">保存模型配置</ForgeButton>}
        onClose={vi.fn()}
        open
        title="切换执行模型"
      >
        <ForgeAlert tone="warning">请至少选择 2 个模型</ForgeAlert>
        <ForgeField helperText="按顺序交接给下一个模型" label="协作方式">
          <ForgeList variant="nav">
            <ForgeListItem
              onSelect={vi.fn()}
              selected
              subtitle="CLI · 0.178"
              title="Codex CLI"
            />
          </ForgeList>
        </ForgeField>
      </ForgeDialog>
    );

    expect(html).toContain('role="dialog"');
    expect(html).toContain('data-testid="task-model-switcher-dialog"');
    expect(html).toContain("切换执行模型");
    expect(html).toContain("forge-alert--warning");
    expect(html).toContain("forge-field");
    expect(html).toContain("forge-list-item is-interactive is-selected");
  });
});
