import { describe, expect, it } from "vitest";
import { summarize } from "./analytics";

describe("analytics", () => {
  it("charges failures to accepted deliveries and separates automatic success from acceptance", () => {
    const today = new Date("2026-12-21T10:00:00Z");
    const task = { projectId: "a", createdAt: today.toISOString(), delivery: {
      runs: 1, retries: 0, attempts: 1, tokens: 20, costUsd: 0.1, lastFinishedAt: "2026-12-21T10:00:03Z"
    } };
    const data = { requirements: [], usage: [], tasks: [
      { ...task, status: "completed" as const },
      { ...task, status: "failed" as const, delivery: { ...task.delivery, costUsd: null } },
      { ...task, status: "completed" as const, delivery: { ...task.delivery, retries: 1 } },
      { ...task, status: "pending_acceptance" as const }
    ] };
    expect(summarize(data, 7, "a", today).delivery).toEqual({
      settled: 3, accepted: 2, first: 1, elapsed: 6000, timed: 2, tokens: 60, costUsd: null
    });
  });

  it("uses local calendar days, filters projects and keeps missing usage separate from zero", () => {
    const today = new Date(2026, 11, 21, 12);
    const createdAt = new Date(2026, 11, 15).toISOString();
    const first = { projectId: "a", createdAt };
    const other = { projectId: "b", createdAt };
    const data = {
      requirements: [first, other, { ...first, createdAt: new Date(2026, 11, 14, 23, 59).toISOString() }],
      tasks: [{ ...first, status: "completed" as const }, { ...first, status: "running" as const }],
      usage: [
        { projectId: "b", at: createdAt, total: 0 },
        { projectId: "b", at: createdAt, model: "   ", total: 0 }
      ]
    };
    const scoped = summarize(data, 7, "a", today);
    expect(scoped.totals).toEqual({ requirements: 1, tasks: 2, completed: 1, tokens: null });
    expect(scoped.daily[0]).toMatchObject(scoped.totals);
    const all = summarize(data, 7, "", today);
    expect(all.totals.tokens).toBe(0);
    expect(all.models).toEqual([[undefined, 0]]);
    expect(summarize(data, 30, "", today).totals.requirements).toBe(3);
  });
});
