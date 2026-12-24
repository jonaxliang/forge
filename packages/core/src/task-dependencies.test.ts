import { describe, expect, it } from "vitest";
import { inferParallelScopes, inferTaskDependencies, taskResources } from "./task-dependencies.js";

const task = { title: "Work", body: "Deliver" };

describe("Task dependencies", () => {
  it("keeps partial hints, excludes negated edits and rejects real cycles despite shared writes", () => {
    expect(inferParallelScopes("修改 src/a.ts，不改 src/b.ts；更新 src/c.ts", 2)).toBeUndefined();
    expect(inferParallelScopes("Edit a.ts, don't edit b.ts; Edit c.ts", 2)).toBeUndefined();
    const rows = inferTaskDependencies([
      { ...task, body: "修改 a.ts 和 shared.ts，不改 b.ts", writes: ["a.ts"] },
      { ...task, writes: ["shared.ts"] }, { ...task, writes: ["b.ts"] }
    ]);
    expect(rows.map(row => row.orderOnly)).toEqual([[], ["item_1"], []]);
    expect(() => inferTaskDependencies([
      { ...task, writes: ["a.ts", "README.md"], reads: ["b.ts"] },
      { ...task, writes: ["b.ts", "README.md"], reads: ["a.ts"] }
    ])).toThrow(/cycle/);
    expect(() => inferTaskDependencies([{ ...task, produces: ["a"], consumes: ["a"] }])).toThrow(/Missing/);
  });

  it("chains writers and preserves direct result dependencies", () => {
    const rows = inferTaskDependencies(Array.from({ length: 6 }, () => ({ ...task, writes: ["README.md"] })));
    expect(rows.flatMap(row => row.dependsOn)).toHaveLength(5);
    expect(rows.flatMap(row => row.orderOnly)).toHaveLength(5);
    expect(inferTaskDependencies([{ ...task }, { ...task, dependsOn: ["item_1"] }])[1]?.orderOnly).toEqual([]);
  });

  it("joins named upstream results regardless of order and preserves explicit prerequisites", () => {
    const result = inferTaskDependencies([
      { ...task, id: "join", consumes: ["Brief", "report"], dependsOn: ["a"] },
      { ...task, id: "a", produces: ["brief"] },
      { ...task, id: "b", produces: ["report"] }
    ]);
    expect(result.map(row => row.dependsOn)).toEqual([["a", "b"], [], []]);
  });

  it("orders readers after writers, permits concurrent readers and distinguishes siblings", () => {
    const result = inferTaskDependencies([
      { ...task, reads: ["src/shared/a.ts"] },
      { ...task, reads: ["src/shared"] },
      { ...task, writes: ["SRC/Shared/"] },
      { ...task, writes: ["src/shared-ui"] }
    ]);
    expect(result.map(row => row.dependsOn)).toEqual([["item_3"], ["item_3"], [], []]);
  });

  it("uses explicit order to resolve overlapping writes, even for backward references", () => {
    const result = inferTaskDependencies([
      { ...task, id: "a", dependsOn: ["b"], writes: ["src/lib"] },
      { ...task, id: "b", writes: ["src/lib/index.ts"] },
      { ...task, id: "c", writes: ["src/lib/x.ts"] }
    ]);
    expect(result.map(row => row.dependsOn)).toEqual([["b"], [], ["a"]]);
  });

  it("extracts path references without serializing unrelated work", () => {
    const result = inferTaskDependencies([
      { ...task, body: "基于 docs/spec.md 生成 src/client.ts" },
      { ...task, body: "Write docs/spec.md" },
      { ...task, body: "Read src/client.ts" },
      { ...task, body: "Edit docs/other.md" }
    ]);
    expect(result.map(row => row.dependsOn)).toEqual([["item_2"], [], ["item_1"], []]);
  });

  it("recognizes references to stable IDs and resolves file inputs before shared edits", () => {
    const result = inferTaskDependencies([
      { ...task, id: "consumer", reads: ["spec.json"], writes: ["README.md"] },
      { ...task, id: "producer", writes: ["spec.json", "README.md"] },
      { ...task, body: "依赖任务 consumer" },
      { ...task, body: "Depends on task producer." },
      { ...task, body: "不依赖任务 producer" }
    ]);
    expect(result.map(row => row.dependsOn)).toEqual([["producer"], [], ["consumer"], ["producer"], []]);
  });

  it("rejects ambiguous identities, missing producers and cycles", () => {
    expect(() => inferTaskDependencies([{ ...task, id: "a" }, { ...task, id: "a" }])).toThrow(/Duplicate/);
    expect(() => inferTaskDependencies([{ ...task, consumes: ["absent"] }])).toThrow(/Missing/);
    expect(() => inferTaskDependencies([{ ...task, dependsOn: ["absent"] }])).toThrow(/Unknown/);
    expect(() => inferTaskDependencies([
      { ...task, reads: ["a"], writes: ["b"] }, { ...task, reads: ["b"], writes: ["c"] },
      { ...task, reads: ["c"], writes: ["a"] }
    ])).toThrow(/cycle/);
    expect(() => inferTaskDependencies([
      { ...task, consumes: ["a"], produces: ["b"] }, { ...task, consumes: ["b"], produces: ["a"] }
    ])).toThrow(/cycle/);
    expect(taskResources.safeParse({ writes: ["../foo"] }).success).toBe(false);
  });
});

it("suggests worker scopes only for distinct independent edits", () => {
  expect(inferParallelScopes("修改 apps/web 和 tests/web；更新 apps/api", 2))
    .toEqual([["apps/web", "tests/web"], ["apps/api"]]);
  for (const goal of ["修改 apps/web；再修改 apps/api", "Edit src/web\nEdit SRC/web/a.ts",
    "Edit ../src/web\nEdit src/api", "Read src/api\nEdit src/web", "Edit src/api", "Edit src/*\nEdit test/api"]) {
    expect(inferParallelScopes(goal, 2)).toBeUndefined();
  }
});
