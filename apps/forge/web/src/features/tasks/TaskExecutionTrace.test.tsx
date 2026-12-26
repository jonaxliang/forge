import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Task } from "@forge/sdk";
import { TaskConversation } from "./TaskConversation";
import { ExecutionTraceSection, traceTitle } from "./TaskExecutionTrace";

describe("ExecutionTraceSection", () => {
  it("renders multi-line reasoning inline without hiding it behind an output disclosure", () => {
    const html = renderToStaticMarkup(
      <ExecutionTraceSection
        isRunning
        isZh
        trace={[
          {
            id: "r1",
            kind: "reasoning",
            title: "Inspecting workspace structure.",
            output: "Inspecting workspace structure.\nChecking parser and runner hot paths.",
            status: "running"
          },
          {
            id: "c1",
            kind: "command",
            title: "Shell: rg -n agy src",
            output: "src/index.ts:1:agy",
            status: "succeeded"
          }
        ]}
      />
    );

    expect(html).toContain("正在思考：Inspecting workspace structure.（第 2 步）");
    expect(html).toContain('data-testid="trace-reasoning-body"');
    expect(html).toContain("Checking parser and runner hot paths.");
    expect(html).toContain("查看输出");
  });

  it("summarizes reasoning step count and localizes agy thinking metrics in Chinese", () => {
    expect(
      traceTitle(
        { id: "thinking-1", kind: "reasoning", title: "Thinking · 514 tokens · 6.4s", status: "succeeded" },
        true
      )
    ).toBe("深度思考 · 514 tokens · 6.4s");

    const html = renderToStaticMarkup(
      <ExecutionTraceSection
        isRunning={false}
        isZh
        trace={[
          {
            id: "thinking-1",
            kind: "reasoning",
            title: "Thinking · 514 tokens · 6.4s",
            status: "succeeded"
          },
          {
            id: "tool-2",
            kind: "command",
            title: "run_command: pnpm test",
            status: "succeeded"
          }
        ]}
      />
    );

    expect(html).toContain("已执行 2 个步骤（含 1 段思考）");
    expect(html).toContain("深度思考 · 514 tokens · 6.4s");
    expect(html).not.toContain('data-testid="trace-reasoning-body"');
  });

  it("renders optimistic follow-up turns immediately while run startup is in flight", () => {
    const task: Task = {
      id: "tsk_1",
      projectId: "proj_1",
      requirementId: "direct:proj_1",
      title: "Demo",
      body: "Initial task",
      status: "pending_acceptance",
      mode: "direct",
      executorType: "local-cli",
      executorLabel: "Local CLI · Codex CLI",
      localCliPreset: "codex",
      dependsOn: [],
      sourceItemId: "direct",
      deletedAt: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z"
    };
    const html = renderToStaticMarkup(
      <TaskConversation
        isBusy
        locale="zh"
        onRetry={() => {}}
        optimisticTurn={{
          id: "optimistic-1",
          text: "再检查一下边界条件",
          createdAt: "2026-01-01T00:01:00.000Z",
          queued: false
        }}
        scope="test"
        selectedRuns={[]}
        selectedTask={task}
      >
        {null}
      </TaskConversation>
    );

    expect(html).toContain('data-testid="optimistic-chat-turn"');
    expect(html).toContain("再检查一下边界条件");
    expect(html).toContain("正在准备执行...");
  });
});
