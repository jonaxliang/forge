import { describe, expect, it } from "vitest";
import type { TaskCollaborator } from "@forge/db";
import { routeSmartTeam } from "./collaboration.js";
import { modelKey, reportedRunTokens, type RoutingHistory } from "./routing-history.js";

function member(tier: TaskCollaborator["tier"], options: Partial<TaskCollaborator> = {}) {
  const collaborator: TaskCollaborator = {
    id: tier!, label: tier!, executorType: "local-cli", localCliPreset: "codex", tier, ...options
  };
  return { collaborator, executor: { ...collaborator, executorLabel: collaborator.label } };
}

describe("smart collaboration", () => {
  const fast = member("fast");
  const standard = member("standard");
  const powerful = member("powerful");

  it("plans cross-page changes without forcing a risk review", () => {
    const team = routeSmartTeam([standard, powerful], "给整个网站加动效", false);
    expect(team.planner).toBe(powerful);
    expect(team.primary).toBe(standard);
    expect(team.reviewer).toBeUndefined();
  });

  it("charges planning, repairs and reviews and rejects incomplete usage", () => {
    const usage = (id: string, total?: number) => ({
      id, title: "Tokens", kind: "status" as const, status: "succeeded" as const,
      usage: total === undefined ? undefined : { total }
    });
    const plan = { attemptCount: 1, trace: [usage("attempt:1:usage", 10)] };
    const execute = { attemptCount: 2, trace: [
      usage("attempt:1:usage", 20), usage("review:1", 5), usage("attempt:2:usage", 35), usage("review:2", 8)
    ] };
    expect(reportedRunTokens([plan, execute])).toBe(78);
    expect(reportedRunTokens([{ ...execute, attemptCount: 3 }])).toBeNull();
    expect(reportedRunTokens([{ ...plan, trace: [...plan.trace, usage("review:1")] }])).toBeNull();
  });

  it("requires enough evidence and preserves explicit roles, risk handling and speed", () => {
    const a = member("standard", { model: "a" });
    const b = member("standard", { model: "b" });
    const stats = { samples: 3, firstPass: 3, passed: 3, tokens: 300 };
    const history: RoutingHistory = new Map([
      [modelKey(a.executor)!, stats], [modelKey(b.executor)!, { ...stats, samples: 2, passed: 2, firstPass: 2, tokens: 20 }]
    ]);
    const select = (first = a, second = b, request = "Improve search") =>
      routeSmartTeam([first, second], request, false, history).primary.executor.model;
    expect(select()).toBe("a");
    history.set(modelKey(b.executor)!, { ...stats, tokens: null });
    expect(select()).toBe("a");
    history.set(modelKey(b.executor)!, { ...stats, tokens: 30 });
    expect(select()).toBe("b");
    expect(select(a, b, "Database migration")).toBe("a");
    expect(select(member("standard", { model: "a", duty: "execute" }))).toBe("a");
    expect(select(member("standard", { model: "a", objective: "speed" }))).toBe("a");
    const speed = member("standard", { model: "a", objective: "speed" });
    history.set(modelKey(a.executor)!, { ...stats, elapsedMs: 9000 });
    expect(select(speed)).toBe("a");
    history.set(modelKey(b.executor)!, { ...stats, elapsedMs: 3000, tokens: 900 });
    expect(select(speed)).toBe("b");
    history.set(modelKey(b.executor)!, { ...stats, elapsedMs: 8700 });
    expect(select(speed)).toBe("a");
    history.set(modelKey(a.executor)!, { ...stats, elapsedMs: 9000, accepted: 3 });
    history.set(modelKey(b.executor)!, { ...stats, elapsedMs: 3000, accepted: 2 });
    expect(select(speed)).toBe("a");
    history.set(modelKey(b.executor)!, { ...stats, elapsedMs: 3000, accepted: 3 });
    expect(select(speed)).toBe("b");
    history.set(modelKey(b.executor)!, { ...stats, elapsedMs: 3000, firstPass: 2 });
    expect(select(speed)).toBe("a");
    expect(select(a, member("standard", { model: "b", access: "read" }))).toBe("a");
    expect(select(a, member("standard", { model: "b", condition: "failure" }))).toBe("a");
  });

  it("protects quality even when repairs eventually pass and cheaper alternatives exist", () => {
    const a = member("standard", { model: "a", objective: "cost" });
    const b = member("standard", { model: "b" });
    const stats = { samples: 5, firstPass: 5, passed: 5, tokens: 500 };
    const history: RoutingHistory = new Map([
      [modelKey(a.executor)!, stats], [modelKey(b.executor)!, { ...stats, firstPass: 4, tokens: 10 }]
    ]);
    expect(routeSmartTeam([a, b], "Search", false, history).primary).toBe(a);
    history.set(modelKey(a.executor)!, { ...stats, firstPass: 2, tokens: null });
    expect(routeSmartTeam([a, b], "Search", false, history).primary).toBe(b);
    history.set(modelKey(b.executor)!, { ...stats, firstPass: 3 });
    expect(routeSmartTeam([a, b], "Search", false, history).primary).toBe(a);
  });

  it("avoids redundant planning and review for read-only investigations and long context alone", () => {
    for (const [request, readOnly] of [["分析数据库迁移", true], ["x".repeat(801), false]] as const) {
      const team = routeSmartTeam([standard, powerful], request, readOnly);
      expect(team.planner).toBeUndefined();
      expect(team.reviewer).toBeUndefined();
    }
    const reviewer = member("standard", { duty: "review", condition: "always" });
    expect(routeSmartTeam([powerful, reviewer], "分析数据库迁移", true).reviewer).toBe(reviewer);
  });

  it("uses the powerful model for decisions and the standard one for implementation on risky work", () => {
    const result = routeSmartTeam([fast, standard, powerful], "Refactor authentication", false);
    expect(result.primary).toBe(standard);
    expect(result.planner).toBe(powerful);
    expect(result.reviewer).toBe(powerful);
    expect(result.upgrades).toEqual([powerful]);
  });

  it("skips unnecessary calls and enforces an explicit zero upgrade limit", () => {
    const cheap = member("fast", { objective: "cost", maxUpgrades: 0 });
    const result = routeSmartTeam([cheap, standard, powerful], "Fix button", false);
    expect(result.primary).toBe(cheap);
    expect(result.planner).toBeUndefined();
    expect(result.reviewer).toBeUndefined();
    expect(result.upgrades).toEqual([]);
  });

  it("keeps conditional reviewers out of the initial path and never upgrades to read-only workers", () => {
    const review = member("powerful", { duty: "review", condition: "failure", access: "read" });
    const result = routeSmartTeam([standard, review], "Improve search", false);
    expect(result.onFailure).toBe(review);
    expect(result.reviewer).toBeUndefined();
    expect(result.upgrades).toEqual([]);
    expect(() => routeSmartTeam([review], "Update code", false)).toThrow("execution agent");
  });

  it("uses an explicit fast worker only on failure and respects quality over simple heuristics", () => {
    const fallback = member("fast", { condition: "failure" });
    const result = routeSmartTeam([member("standard", { objective: "quality" }), powerful, fallback], "typo", false);
    expect(result.primary).toBe(powerful);
    expect(result.upgrades).toEqual([fallback]);
  });
});
