import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { TaskQuotaDock } from "./TaskQuotaDock";
import { resolveQuickSelectStrategy } from "./TaskModeWorkspace";
import type { ModelChoice } from "./task-models";

const codexChoice: ModelChoice = {
  id: "model-config:mc_codex",
  modelConfigId: "mc_codex",
  label: "Codex CLI",
  sublabel: "Local CLI",
  executorType: "local-cli",
  localCliPreset: "codex",
  ready: true
};

const agyChoice: ModelChoice = {
  id: "model-config:mc_agy",
  modelConfigId: "mc_agy",
  label: "Antigravity CLI",
  sublabel: "Local CLI",
  executorType: "local-cli",
  localCliPreset: "agy",
  ready: true
};

describe("TaskQuotaDock", () => {
  it("renders nothing when fewer than two configured CLIs exist and no quota data is present", () => {
    const html = renderToStaticMarkup(
      <TaskQuotaDock
        isZh
        modelChoices={[codexChoice]}
        selectedModelIds={[codexChoice.id]}
        onQuickSelect={vi.fn()}
      />
    );
    expect(html).toBe("");
  });

  it("renders configured local CLIs with quota meters and active state", () => {
    const html = renderToStaticMarkup(
      <TaskQuotaDock
        isZh
        modelChoices={[codexChoice, agyChoice]}
        selectedModelIds={[codexChoice.id]}
        quotas={{
          codex: {
            presetId: "codex",
            planType: "pro",
            windows: [{ windowDurationMins: 10080, usedPercent: 2, remainingPercent: 98, resetsAt: null }],
            credits: null,
            fetchedAt: "2026-12-26T00:00:00.000Z"
          },
          agy: {
            presetId: "agy",
            planType: null,
            windows: [
              { group: "Gemini Models", windowDurationMins: 300, usedPercent: 18, remainingPercent: 82, resetsAt: null },
              { group: "Claude and GPT models", windowDurationMins: 300, usedPercent: 0, remainingPercent: 100, resetsAt: null }
            ],
            credits: null,
            fetchedAt: "2026-12-26T00:00:00.000Z"
          }
        }}
        onQuickSelect={vi.fn()}
        onRefresh={vi.fn()}
      />
    );

    expect(html).toContain("sidebar-cli-dock");
    expect(html).toContain("Codex CLI");
    expect(html).toContain("Antigravity CLI");
    expect(html).toContain("98%");
    expect(html).toContain("82%");
    expect(html).toContain("Gemini");
    expect(html).toContain("Claude/GPT");
    expect(html).toContain('aria-pressed="true"');
  });

  it("reconciles incompatible read-only or pair strategies when quick-selecting a CLI", () => {
    expect(
      resolveQuickSelectStrategy({
        currentStrategy: "analysis",
        defaultStrategy: "quick",
        choice: agyChoice,
        promptText: ""
      })
    ).toBe("quick");

    expect(
      resolveQuickSelectStrategy({
        currentStrategy: "plan",
        defaultStrategy: "analysis",
        choice: agyChoice,
        promptText: ""
      })
    ).toBe("quick");

    expect(
      resolveQuickSelectStrategy({
        currentStrategy: "analysis",
        defaultStrategy: "loop",
        choice: agyChoice,
        promptText: "修复登录按钮点击无响应"
      })
    ).toBe("loop");

    expect(
      resolveQuickSelectStrategy({
        currentStrategy: "analysis",
        defaultStrategy: "quick",
        choice: agyChoice,
        promptText: "只读审查当前 Git 工作区未提交的改动"
      })
    ).toBe("analysis");

    expect(
      resolveQuickSelectStrategy({
        currentStrategy: "analysis",
        defaultStrategy: "quick",
        choice: codexChoice,
        promptText: ""
      })
    ).toBe("analysis");

    expect(
      resolveQuickSelectStrategy({
        currentStrategy: "pair",
        defaultStrategy: "quick",
        choice: codexChoice,
        promptText: ""
      })
    ).toBe("quick");
  });
});
