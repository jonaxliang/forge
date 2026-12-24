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

  it("renders Chinese Plugin registration copy and empty state", () => {
    const t = getMessages("zh");
    const markup = renderToStaticMarkup(
      <SkillLibrary
        t={t}
        selectedProjectId=""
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

    expect(markup).toContain("扩展库");
    expect(markup).toContain("新增 Plugin");
    expect(markup).toContain("仅登记");
    expect(markup).toContain("请选择项目后再登记和管理 MCP 服务与 Plugin。");
  });
});
