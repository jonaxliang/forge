import type { Task, WorkflowRunWithNodes } from "@forge/sdk";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { parseDecisionPrompt } from "./decision-cards";
import { TaskDecisionCard } from "./TaskDecisionCard";
import { TaskConversation } from "./TaskConversation";

const SAMPLE_OUTPUT = [
  "请确认以下 2 个方案：",
  "1. 是否启用周期榜？",
  "   - **A（推荐，启用）**：每周重置近期榜。",
  "   - **B（不启用）**：只保留历史总榜。",
  "2. 是否保留下线案件分数？",
  "   - **A（推荐）**：移出总分并给纪念标。",
  "   - **B**：保留 80 分。"
].join("\n");

function makeTask(status: Task["status"] = "pending_acceptance"): Task {
  return {
    id: "task-1",
    projectId: "proj-1",
    requirementId: "req-1",
    sourceItemId: "src-1",
    title: "Leaderboard design",
    body: "Optimize leaderboard logic",
    dependsOn: [],
    executorType: "local-cli",
    executorLabel: "Local CLI · Antigravity CLI",
    mode: "direct",
    status,
    deletedAt: null,
    createdAt: "2026-12-26T00:00:00.000Z",
    updatedAt: "2026-12-26T00:01:00.000Z"
  };
}

function makeRun(id: string, output: string, status: "succeeded" | "running" = "succeeded"): WorkflowRunWithNodes {
  return {
    workflowRun: {
      id,
      taskId: "task-1",
      workflowFileId: "wf-direct",
      executorAssignments: {},
      status,
      createdAt: "2026-12-26T00:00:00.000Z",
      updatedAt: "2026-12-26T00:01:00.000Z"
    },
    nodeRuns: [
      {
        id: `node-${id}`,
        workflowRunId: id,
        nodeId: "execute",
        dependsOn: [],
        sortOrder: 0,
        status,
        output,
        errorMessage: null,
        startedAt: "2026-12-26T00:00:00.000Z",
        finishedAt: status === "succeeded" ? "2026-12-26T00:01:00.000Z" : null,
        createdAt: "2026-12-26T00:00:00.000Z",
        updatedAt: "2026-12-26T00:01:00.000Z"
      }
    ]
  };
}

describe("TaskDecisionCard", () => {
  it("renders Chinese and English decision cards with recommended badges and actions", () => {
    const prompt = parseDecisionPrompt(SAMPLE_OUTPUT)!;

    const zhHtml = renderToStaticMarkup(
      <TaskDecisionCard
        locale="zh"
        onFillComposer={vi.fn()}
        onSubmit={vi.fn()}
        prompt={prompt}
      />
    );
    expect(zhHtml).toContain('data-testid="task-decision-card"');
    expect(zhHtml).toContain("快速拍板");
    expect(zhHtml).toContain("0/2 已选");
    expect(zhHtml).toContain("全选推荐");
    expect(zhHtml).toContain("推荐");
    expect(zhHtml).toContain("填入输入框");
    expect(zhHtml).toContain("提交选择并继续");

    const enHtml = renderToStaticMarkup(
      <TaskDecisionCard
        locale="en"
        onSubmit={vi.fn()}
        prompt={prompt}
      />
    );
    expect(enHtml).toContain("Quick decisions");
    expect(enHtml).toContain("0/2 selected");
    expect(enHtml).toContain("Select recommended");
    expect(enHtml).toContain("Submit &amp; continue");
  });

  it("mounts decision card only on the latest succeeded turn in TaskConversation", () => {
    const task = makeTask("pending_acceptance");
    const runs = [
      makeRun("run-1", SAMPLE_OUTPUT, "succeeded"),
      makeRun("run-2", SAMPLE_OUTPUT, "succeeded")
    ];

    const html = renderToStaticMarkup(
      <TaskConversation
        isBusy={false}
        locale="zh"
        onFillDecision={vi.fn()}
        onRetry={vi.fn()}
        onSubmitDecision={vi.fn()}
        scope="test"
        selectedRuns={runs}
        selectedTask={task}
      >
        {null}
      </TaskConversation>
    );

    const matches = html.match(/data-testid="task-decision-card"/g) ?? [];
    expect(matches).toHaveLength(1);

    const runningHtml = renderToStaticMarkup(
      <TaskConversation
        isBusy={false}
        locale="zh"
        onRetry={vi.fn()}
        onSubmitDecision={vi.fn()}
        scope="test"
        selectedRuns={[makeRun("run-3", SAMPLE_OUTPUT, "running")]}
        selectedTask={makeTask("running")}
      >
        {null}
      </TaskConversation>
    );
    expect(runningHtml).not.toContain('data-testid="task-decision-card"');
  });
});
