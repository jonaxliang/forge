import { expect, it } from "vitest";
import { allocateContext, excerpt } from "./context-budget.js";

it("shares the budget across distinct inputs and includes truncation markers", () => {
  const a = "A".repeat(1000) + "tail";
  const b = "B".repeat(800);
  const entries = allocateContext([a, a, b, "short"], 105);
  expect(entries.get("short")).toBe("short");
  expect(entries.get(a)).toHaveLength(50);
  expect(entries.get(a)).toMatch(/truncated[\s\S]*tail$/);
  expect(entries.get(b)).toHaveLength(50);
  expect(excerpt(a, 1)).toBe("…");
  expect(excerpt(a, 0)).toBe("");
});
