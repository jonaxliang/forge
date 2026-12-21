import { describe, expect, it } from "vitest";
import { mergePlanningSnapshot } from "./use-requirement-planning";

describe("planning refresh", () => {
  const row = { id: "a", updatedAt: "1", title: "before" };
  const changed = { ...row, updatedAt: "2", title: "after" };

  it("keeps newer or concurrent events while accepting a fresh snapshot", () => {
    const created = { ...row, id: "b" };
    expect(mergePlanningSnapshot([row], [changed, created], [row])).toEqual([changed, created]);
    expect(mergePlanningSnapshot([row], [changed], [])).toEqual([changed]);
    expect(mergePlanningSnapshot([row], [row], [changed])).toEqual([changed]);
    expect(mergePlanningSnapshot([], [], [row])).toEqual([row]);
  });

  it("reconciles missed deletions without restoring local deletions", () => {
    expect(mergePlanningSnapshot([row], [row], [])).toEqual([]);
    expect(mergePlanningSnapshot([row], [], [row])).toEqual([]);
  });
});
