import { expect, it } from "vitest";
import { reconcileFindings, workContext } from "./task-findings.js";

const review = { strategy: "analysis", isolated: false, pending: [] } as const;
it("ignores quoted examples, duplicate items and invented changes of status", () => {
  const execution = { ...review, pending: [] };
  const findings = reconcileFindings(execution, [
    "~~~md", "- [P0] Example", "~~~", "- [P1] Empty state", "- [P0] Empty state",
    "- [RESOLVED F1] No evidence", "- [DONE F2] Unknown"
  ].join("\n"), "first");
  expect(findings).toEqual([{ id: "F1", title: "Empty state", priority: "P1", sourceRun: "first", status: "open" }]);
  const resolved = reconcileFindings({ ...execution, findings }, "- [RESOLVED F1] Guard exists", "second");
  const reopened = reconcileFindings({ ...execution, findings: resolved }, "- [OPEN F1] Regression", "third");
  expect(reopened[0]).toMatchObject({ sourceRun: "first", lastRun: "third", status: "open", evidence: "Regression" });
  expect(resolved[0]?.status).toBe("resolved");
});

it("retains decisions and authorized work independently of chat history", () => {
  const findings = reconcileFindings({ ...review, pending: [] }, "- [P0] Missing guard\n- [P2] Update colors", "first");
  const context = workContext({ strategy: "quick", pending: [], isolated: true, findings,
    decisions: ["Keep keyboard controls"], selectedFindings: ["F1"] });
  expect(context).toContain("Keep keyboard controls");
  expect(context).toContain("Missing guard");
  expect(context).not.toContain("Update colors");
});
