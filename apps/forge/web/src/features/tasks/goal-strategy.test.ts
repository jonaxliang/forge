import { expect, it } from "vitest";
import { goalStrategy } from "./goal-strategy";

it.each([
  ["只读分析如何修复登录", "pnpm test", "analysis"],
  ["Plan a migration", "", "plan"],
  ["Fix login", "", "loop"],
  ["更新页面", "pnpm test", "loop"],
  ["Update heading", "", "quick"]
])("routes %s to a visible strategy", (goal, checks, expected) => {
  expect(goalStrategy(goal, checks)).toBe(expected);
});
