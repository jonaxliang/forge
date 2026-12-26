import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SkillLibrary } from "../../../web/src/features/settings/SkillLibrary";
import { getMessages } from "../../../web/src/i18n";

const noop = () => {};

describe("Extension library", () => {
  it("renders registered MCP entries with edit and delete actions", () => {
    const t = getMessages("en");
    const markup = renderToStaticMarkup(
      <SkillLibrary
        t={t}
        selectedProjectId="proj_test"
        skills={[]}
        setSkills={noop}
        settingsStatus={{ kind: "status", key: "settingsIdle" }}
        setSettingsStatus={noop}
        initialSelectedSkillId=""
        initialSkillContentDialogOpen={false}
        initialSkillUploadDialogOpen={false}
        initialSkillUploadMode="zip"
        initialExtensionTab="mcp"
        initialExtensions={[
          {
            id: "ext_1",
            projectId: "proj_test",
            kind: "mcp",
            name: "Docs MCP",
            url: "https://mcp.example.com/server",
            description: "Search docs",
            createdAt: "2026-06-14T00:00:00.000Z",
            updatedAt: "2026-06-14T00:00:00.000Z"
          }
        ]}
      />
    );

    expect(markup).toContain("Extension library");
    expect(markup).toContain("MCP");
    expect(markup).toContain("Registered MCP servers");
    expect(markup).toContain("Registration only");
    expect(markup).toContain("Add MCP");
    expect(markup).toContain("Docs MCP");
    expect(markup).toContain("https://mcp.example.com/server");
    expect(markup).toContain("Search docs");
    expect(markup).toContain("Edit");
    expect(markup).toContain("Delete");
  });

  it("renders Chinese Plugin registration copy and actionable no-project empty state", () => {
    const t = getMessages("zh");
    const noProjectsMarkup = renderToStaticMarkup(
      <SkillLibrary
        t={t}
        selectedProjectId=""
        hasProjects={false}
        onProjectAction={noop}
        skills={[]}
        setSkills={noop}
        settingsStatus={{ kind: "status", key: "settingsIdle" }}
        setSettingsStatus={noop}
        initialSelectedSkillId=""
        initialSkillContentDialogOpen={false}
        initialSkillUploadDialogOpen={false}
        initialSkillUploadMode="zip"
        initialExtensionTab="plugin"
        initialExtensions={[]}
      />
    );
    const selectProjectMarkup = renderToStaticMarkup(
      <SkillLibrary
        t={t}
        selectedProjectId=""
        hasProjects
        onProjectAction={noop}
        skills={[]}
        setSkills={noop}
        settingsStatus={{ kind: "status", key: "settingsIdle" }}
        setSettingsStatus={noop}
        initialSelectedSkillId=""
        initialSkillContentDialogOpen={false}
        initialSkillUploadDialogOpen={false}
        initialSkillUploadMode="zip"
        initialExtensionTab="plugin"
        initialExtensions={[]}
      />
    );

    expect(noProjectsMarkup).toContain("扩展库");
    expect(noProjectsMarkup).toContain("仅登记");
    expect(noProjectsMarkup).toContain("还没有项目。先创建一个项目，再登记和管理 MCP 服务与 Plugin。");
    expect(noProjectsMarkup).toContain("新建项目");
    expect(noProjectsMarkup).not.toContain("新增 Plugin");
    expect(selectProjectMarkup).toContain("请先选择一个项目，再登记和管理 MCP 服务与 Plugin。");
    expect(selectProjectMarkup).toContain("管理所有项目");
  });

  it("renders workspace-discovered Skills as read-only entries with distinct project markers", () => {
    const t = getMessages("zh");
    const markup = renderToStaticMarkup(
      <SkillLibrary
        t={t}
        selectedProjectId="proj_test"
        skills={[
          {
            id: "skl_ws_1",
            projectId: "proj_test",
            name: "code-review",
            ref: "skill:code-review",
            description: "Review diffs against standards.",
            body: "# Code Review",
            files: [{ path: "SKILL.md", content: "# Code Review" }],
            origin: "workspace",
            sourcePath: ".agents/skills/code-review",
            sourceConfigured: false,
            sourceUrl: null,
            createdAt: "2026-06-14T00:00:00.000Z",
            updatedAt: "2026-06-14T00:00:00.000Z"
          }
        ]}
        setSkills={noop}
        settingsStatus={{ kind: "status", key: "settingsIdle" }}
        setSettingsStatus={noop}
        initialSelectedSkillId=""
        initialSkillContentDialogOpen={false}
        initialSkillUploadDialogOpen={false}
        initialSkillUploadMode="zip"
        initialExtensionTab="skill"
      />
    );

    expect(markup).toContain("可用 Skills");
    expect(markup).not.toContain("已上传 Skills");
    expect(markup).toContain("当前项目已有");
    expect(markup).toContain("is-workspace");
    expect(markup).toContain("code-review");
    expect(markup).toContain("工作区目录");
    expect(markup).toContain(".agents/skills/code-review");
    expect(markup).toContain("项目已有");
    expect(markup).toContain("查看");
    expect(markup).not.toContain("删除");
    expect(markup).not.toContain("从链接更新");
  });

  it("groups workspace and imported Skills separately when both are present", () => {
    const t = getMessages("zh");
    const markup = renderToStaticMarkup(
      <SkillLibrary
        t={t}
        selectedProjectId="proj_test"
        skills={[
          {
            id: "skl_ws_1",
            projectId: "proj_test",
            name: "repo-guide",
            ref: "skill:repo-guide",
            description: "From workspace.",
            body: "# Repo Guide",
            files: [{ path: "SKILL.md", content: "# Repo Guide" }],
            origin: "workspace",
            sourcePath: ".agents/skills/repo-guide",
            sourceConfigured: false,
            sourceUrl: null,
            createdAt: "2026-06-14T00:00:00.000Z",
            updatedAt: "2026-06-14T00:00:00.000Z"
          },
          {
            id: "skl_up_1",
            projectId: "proj_test",
            name: "custom-lint",
            ref: "skill:custom-lint",
            description: "Uploaded zip.",
            body: "# Custom Lint",
            files: [{ path: "SKILL.md", content: "# Custom Lint" }],
            origin: "uploaded",
            sourcePath: null,
            sourceConfigured: false,
            sourceUrl: null,
            createdAt: "2026-06-14T00:00:00.000Z",
            updatedAt: "2026-06-14T00:00:00.000Z"
          }
        ]}
        setSkills={noop}
        settingsStatus={{ kind: "status", key: "settingsIdle" }}
        setSettingsStatus={noop}
        initialSelectedSkillId=""
        initialSkillContentDialogOpen={false}
        initialSkillUploadDialogOpen={false}
        initialSkillUploadMode="zip"
        initialExtensionTab="skill"
      />
    );

    expect(markup).toContain("当前项目已有");
    expect(markup).toContain("已导入 Skills");
    expect(markup).toContain("2 项");
    expect(markup).toContain("repo-guide");
    expect(markup).toContain("custom-lint");
    expect(markup).toContain("ZIP 上传");
    expect(markup).toContain("删除");
  });
});
