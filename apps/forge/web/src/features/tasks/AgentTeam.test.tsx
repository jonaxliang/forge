import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AgentTeam } from "./AgentTeam";
import { choiceId, newMember, type ModelChoice } from "./task-models";

const cli: ModelChoice = {
  id: "model-config:codex", label: "Codex", sublabel: "test", executorType: "local-cli",
  ready: true, localCliPreset: "codex", modelConfigId: "codex", supportsModel: true
};

describe("AgentTeam", () => {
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
