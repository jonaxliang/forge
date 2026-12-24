import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AgentTeam } from "./AgentTeam";
import { choiceId, newMember, type ModelChoice } from "./task-models";

const cli: ModelChoice = {
  id: "model-config:codex", label: "Codex", sublabel: "test", executorType: "local-cli",
  ready: true, localCliPreset: "codex", modelConfigId: "codex", supportsModel: true
};

describe("AgentTeam", () => {
  it("keeps the configured default visible alongside an override and names the CLI for unknown models", () => {
    const member = { ...newMember(cli, []), label: "页面性能", model: "override" };
    const render = (defaultModel?: string) => renderToStaticMarkup(
      <AgentTeam members={[member]} choices={[{ ...cli, defaultModel }]}
        mode="single" pair={false} isZh onChange={() => {}} />
    );
    expect(render("configured")).toContain("留空时使用 configured");
    expect(render("configured")).toContain("页面性能<small> · Codex CLI</small>");
    expect(render("configured")).toContain("CLI 默认");
    expect(render("configured")).toContain("按任务要求");
    expect(render("configured")).toContain('value="override"');
    expect(render()).toContain("留空时由 Codex CLI 决定");
  });

  it("shows the provider for API roles and hides conflicting write options for read-only tasks", () => {
    const api: ModelChoice = { id: "model-api", label: "Reviewer", sublabel: "", ready: true,
      executorType: "model-api", modelProvider: "openai", defaultModel: "example" };
    const html = renderToStaticMarkup(<AgentTeam members={[newMember(api, []), newMember(cli, [])]}
      choices={[cli, api]} mode="sequential" pair={false} readOnly isZh={false} onChange={() => {}} />);
    expect(html).toContain("OpenAI API");
    expect(html).toContain("API default");
    expect(html).toContain("Read only");
    expect(html).not.toContain('value="write"');
  });

  it("reuses the executor without overwriting the first model or its focus", () => {
    const first = { ...newMember(cli, []), model: "example-mini", role: "test" };
    const second = { ...newMember(cli, [first]), model: "example-full", role: "review" };
    expect(first.id).not.toBe(second.id);
    expect(choiceId(second)).toBe(cli.id);
    const html = renderToStaticMarkup(<AgentTeam members={[second, first]} choices={[cli]}
      mode="smart" pair={false} isZh={false} onChange={() => {}} />);
    expect(html.indexOf("example-full")).toBeLessThan(html.indexOf("example-mini"));
    expect(html).toContain("review");
    expect(html).toContain("Effort");
    expect(html).toContain("On failure");
  });

  it("shows scoped paths only for development and limits planner conditions", () => {
    const member = { ...newMember(cli, []), duty: "plan" as const, scope: ["src/web"] };
    const render = (mode: "smart" | "development") => renderToStaticMarkup(
      <AgentTeam members={[member]} choices={[cli]} mode={mode} pair={false} isZh onChange={() => {}} />
    );
    expect(render("development")).toContain("src/web");
    expect(render("smart")).not.toContain("src/web");
    expect(render("smart")).toContain("高风险");
    expect(render("smart")).not.toContain("失败时");
  });
});
