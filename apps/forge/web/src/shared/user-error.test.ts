import { describe, expect, it } from "vitest";
import { userError } from "./user-error";

describe("userError", () => {
  it.each([
    ['Workflow Node "step-1" timed out after 600s (exhausted 0 retries)', "自动重试 0 次", "600s time limit"],
    ['Local CLI "dsh" timed out after 600s', "检查已有改动", "Check existing changes"],
    ['Conflicting local changes: "src/界面.tsx"', "src/界面.tsx", "src/界面.tsx"],
    ["Run again to verify this version.", "验证后再应用", "before applying"],
    ["Image input requires Codex CLI, Claude Code or a vision-capable API model.", "图片已保存", "saved image"],
    ["Choose a Local CLI with read-only support and a project workspace", "支持只读的本地 CLI", "read-only support"],
    ["Select a Local CLI with read-only support or a Model API.", "支持只读的本地 CLI 或模型 API", "read-only support or a Model API"],
    ["Failed to fetch", "确认操作结果", "confirm the result"],
    ["Project already exists: TEST-测试项目", "换一个名称", "different Project name"],
    ["Task not found", "刷新任务列表", "Refresh the Task list"],
    ["Code changed since verification. Run again before acceptance.", "重新验证", "Run verification"],
    ["Project workspace directory is not a Git repository", "仓库根目录", "root of a Git repository"],
    ['Project directory in use by "部署任务". Wait or choose an isolated worktree.', "部署任务", 'in use by "部署任务"'],
    ["Project directory in use. Wait or choose an isolated worktree.", "另一个任务占用", "another task"],
    ["Wait for execution to finish.", "等待当前执行完成", "Wait for execution to finish"]
  ])("gives localized next steps for %s", (message, zh, en) => {
    expect(userError(new Error(message), "zh")).toContain(zh);
    expect(userError(message, "en")).toContain(en);
  });

  it("keeps specific diagnostics and uses the action fallback for empty or generic errors", () => {
    const fallback = "创建任务失败";
    const detail = "git: path not found: src/main.ts";
    expect(userError(new Error(detail), "zh", fallback)).toBe(detail);
    expect(userError({}, "zh", fallback)).toBe(fallback);
    expect(userError(new Error("Direct task creation failed"), "zh", fallback)).toBe(fallback);
  });
});
