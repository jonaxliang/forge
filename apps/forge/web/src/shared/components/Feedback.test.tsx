import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { getMessages } from "../../i18n";
import { MascotCue, StatusMascotMessage, type StatusMessage } from "./Feedback";
import { ForgeCatCompanion } from "./ForgeCatCompanion";

describe("Forge black cat brand variants", () => {
  it("renders dedicated black cat hammer SVG assets for every MascotCue variant", () => {
    for (const variant of [
      "guide",
      "info",
      "thinking",
      "success",
      "warning",
      "blocked",
      "ready", "listen", "idea", "forging", "review", "celebrate",
      "sleep", "search", "wink", "purr", "love"
    ] as const) {
      const html = renderToStaticMarkup(<MascotCue variant={variant} />);
      expect(html).toContain(`src="/brand/forge-${variant}.svg"`);
      expect(html).toContain('alt="" aria-hidden="true"');
      expect(html).not.toContain("forge-cat-");
      expect(html).not.toContain("/brand/mascot/");
    }
  });

  it("keeps execution, review and acceptance cues distinct in both locales", () => {
    const cases: [StatusMessage, string][] = [
      [{ kind: "named", key: "workflowRunStatus", name: "running" }, "forging"],
      [{ kind: "named", key: "workflowRunStatus", name: "succeeded" }, "success"],
      [{ kind: "named", key: "workflowRunStatus", name: "cancelled" }, "info"],
      [{ kind: "named", key: "workflowRunStatus", name: "failed" }, "blocked"],
      [{ kind: "status", key: "decompositionReady" }, "review"],
      [{ kind: "status", key: "requirementAccepted" }, "celebrate"],
      [{ kind: "status", key: "taskAcceptanceFailed" }, "blocked"],
      [{ kind: "status", key: "savingSkill" }, "thinking"],
      [{ kind: "status", key: "skillSaved" }, "success"]
    ];
    for (const locale of ["zh", "en"] as const) {
      const t = getMessages(locale);
      for (const [status, variant] of cases) {
        const html = renderToStaticMarkup(<StatusMascotMessage status={status} t={t} />);
        expect(html).toContain(`/brand/forge-${variant}.svg`);
        if (status.kind === "status") expect(html).toContain(t.status[status.key]);
      }
    }
  });

  it.each(["ready", "listen", "idea", "forging"] as const)("shows the %s expression and disables greetings during submission", variant => {
    const html = renderToStaticMarkup(<ForgeCatCompanion locale="en" mood={variant} />);
    expect(html).toContain(`data-mood="${variant}"`);
    expect(html).toContain('aria-hidden="true" class="forge-cat-portrait"');
    expect(html.includes('disabled=""')).toBe(variant === "forging");
    expect(html).not.toContain("forge-mini-cat");
  });

  it("keeps collaborating cats separate from the greeting button", () => {
    const html = renderToStaticMarkup(
      <ForgeCatCompanion locale="zh" teamSize={3} mood="ready" />
    );
    expect(html.match(/forge-mini-cat/g)).toHaveLength(2);
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).toContain(getMessages("zh").companion.greet);
  });
});
