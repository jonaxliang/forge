import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { DetectedLocalCli, ExecutionSettings, Project, ProjectGitStatus } from "@forge/sdk";
import { TaskComposer, useTaskComposerDraft } from "./TaskComposer";
import { useTaskModels } from "./task-models";

const codexCli: DetectedLocalCli = {
  binary: "codex",
  description: "OpenAI Codex CLI",
  docsHint: "codex exec",
  id: "codex",
  installed: true,
  name: "Codex CLI",
  resolvedPath: "/mock/codex",
  supportsAutoApprove: true,
  supportsModelFlag: true,
  version: "1.0"
};

const agyCli: DetectedLocalCli = {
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
};

function makeProject(preset: "codex" | "agy", strategy: "quick" | "analysis"): Project {
  return {
    artifactStorageMode: "local-only",
    autonomyMode: "auto",
    createdAt: "2026-12-26T00:00:00.000Z",
    dbStrategy: "sqlite",
    defaultExecutorType: "local-cli",
    defaultLocalCliPreset: preset,
    id: `proj_${preset}_${strategy}`,
    name: "Demo",
    taskDefaults: {
      strategy,
      isolated: true,
      commands: "",
      models: [`local-cli:${preset}`],
      mode: "single"
    },
    updatedAt: "2026-12-26T00:00:00.000Z",
    workspacePath: "/tmp/demo"
  };
}

const configuredSettings: ExecutionSettings = {
  defaultExecutorType: "local-cli",
  defaultLocalCliPreset: "codex",
  defaultModelConfigId: "mc_codex",
  dynamicStrategy: false,
  localCliCommandOverride: "",
  localCliConfigured: true,
  localCliExtraArgs: "",
  localCliModel: "",
  localCliPermissionMode: "auto-approve",
  maxWorkflowDurationSeconds: 3600,
  modelBaseUrl: "https://api.openai.com/v1",
  modelConfigs: [
    {
      apiKeyConfigured: false,
      configured: true,
      createdAt: "2026-12-26T00:00:00.000Z",
      id: "mc_codex",
      kind: "local-cli",
      localCliPreset: "codex",
      name: "Codex CLI",
      updatedAt: "2026-12-26T00:00:00.000Z"
    },
    {
      apiKeyConfigured: false,
      configured: true,
      createdAt: "2026-12-26T00:00:00.000Z",
      id: "mc_agy",
      kind: "local-cli",
      localCliPreset: "agy",
      name: "Antigravity CLI",
      updatedAt: "2026-12-26T00:00:00.000Z"
    }
  ],
  modelConfigured: false,
  modelName: "gpt-4.1-mini",
  modelProvider: "openai-compatible",
  nodeTimeoutSeconds: 600,
  updatedAt: "2026-12-26T00:00:00.000Z"
};

function Harness({
  project,
  gitStatus
}: {
  project: Project;
  gitStatus: ProjectGitStatus | null;
}) {
  const localClis = [codexCli, agyCli];
  const models = useTaskModels(configuredSettings, localClis, true);
  const draft = useTaskComposerDraft(project, `test:${project.id}`, models.modelChoices, configuredSettings, localClis.length);
  return (
    <TaskComposer
      baselines={[]}
      draft={draft}
      gitStatus={gitStatus}
      locale="zh"
      models={models}
      notice={null}
      onCreated={vi.fn()}
      onEditWorkspacePath={vi.fn()}
      onOpenSettings={vi.fn()}
      onStarted={vi.fn()}
      project={project}
      setNotice={vi.fn()}
      setTaskBusy={vi.fn()}
    />
  );
}

describe("TaskComposer", () => {
  it("explains the uncommitted file count on hover for the review-changes quick starter", () => {
    const changedFiles = Array.from({ length: 36 }, (_, index) => ({
      additions: 1,
      deletions: 0,
      path: `src/file-${index}.ts`,
      staged: false,
      status: "modified" as const
    }));
    const html = renderToStaticMarkup(
      <Harness
        project={makeProject("codex", "quick")}
        gitStatus={{
          branch: "main",
          branches: ["main"],
          changedFiles,
          exists: true,
          headSha: "abc1234",
          isGitRepo: true,
          suggestedVerifyCommands: [],
          totalAdditions: 36,
          totalDeletions: 0,
          workspacePath: "/tmp/demo"
        }}
      />
    );

    expect(html).toContain("审查变更 (36)");
    expect(html).toContain(
      'data-forge-hint="当前 Git 工作区有 36 个未提交变更文件（含暂存、未暂存与未跟踪文件），点击生成只读审查任务"'
    );
  });

  it("shows a single concise read-only note when valid and avoids duplicate guidance when blocked", () => {
    const validHtml = renderToStaticMarkup(
      <Harness project={makeProject("codex", "analysis")} gitStatus={null} />
    );
    expect(validHtml).toContain("只读模式不运行验证命令。");
    expect(validHtml).not.toContain("请选择支持只读的本地工具或模型 API");
    expect(validHtml).not.toContain("agent-warning");

    const blockedHtml = renderToStaticMarkup(
      <Harness project={makeProject("agy", "analysis")} gitStatus={null} />
    );
    expect(blockedHtml).toContain("agent-warning");
    expect(blockedHtml).toContain("请选择支持只读的执行器（当前可用：Codex CLI）。实施前可切换模型。");
    expect(blockedHtml).not.toContain("只读模式不运行验证命令");
  });

  it("exposes worktree vs direct-directory toggle on the composer toolbar with explicit labels", () => {
    const gitStatus: ProjectGitStatus = {
      branch: "main",
      branches: ["main"],
      changedFiles: [],
      exists: true,
      headSha: "abc1234",
      isGitRepo: true,
      suggestedVerifyCommands: [],
      totalAdditions: 0,
      totalDeletions: 0,
      workspacePath: "/tmp/demo"
    };
    const isolatedHtml = renderToStaticMarkup(
      <Harness project={makeProject("codex", "quick")} gitStatus={gitStatus} />
    );
    expect(isolatedHtml).toContain('data-testid="workspace-mode-picker"');
    expect(isolatedHtml).toContain("独立目录 (Worktree)");

    const directProject: Project = {
      ...makeProject("codex", "quick"),
      id: "proj_codex_direct",
      taskDefaults: {
        strategy: "quick",
        isolated: false,
        commands: "",
        models: ["local-cli:codex"],
        mode: "single"
      }
    };
    const directHtml = renderToStaticMarkup(
      <Harness project={directProject} gitStatus={gitStatus} />
    );
    expect(directHtml).toContain('data-testid="workspace-mode-picker"');
    expect(directHtml).toContain("当前目录 (非 Worktree)");

    const readOnlyHtml = renderToStaticMarkup(
      <Harness project={makeProject("codex", "analysis")} gitStatus={gitStatus} />
    );
    expect(readOnlyHtml).not.toContain('data-testid="workspace-mode-picker"');
  });
});
