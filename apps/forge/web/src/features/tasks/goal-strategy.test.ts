import { expect, it } from "vitest";
import { goalStrategy } from "@forge/sdk";
import { suggestsImplementation } from "@forge/core";

it.each(["都优化吧", "可以，实现吧", "先做 P0 和 P1", "Implement all", "Please fix P0"])(
  "offers a scope review for %s", text => expect(suggestsImplementation(text)).toBe(true)
);

it.each(["继续", "实现难吗？", "优化方案，先不要修改", "Apply this?", "Read only"])(
  "keeps %s in discussion", text => expect(suggestsImplementation(text)).toBe(false)
);

it.each([
  ["整个系统的架构有需要改进的吗？", "", "analysis"],
  ["看看还有哪些类似问题", "pnpm test", "analysis"],
  ["Audit the database design", "", "analysis"],
  ["看看相关模块，然后修复", "", "loop"],
  ["先规划再实现全站动效", "", "loop"],
  ["请先规划再实现，运行测试", "pnpm test", "loop"],
  ["Plan and then implement search", "", "loop"],
  ["先规划再实现，暂不修改文件", "", "analysis"],
  ["只做规划", "", "plan"],
  ["给整个网站加多点动画和交互特效", "", "loop"],
  ["排查登录失败并修复，运行测试", "pnpm test", "loop"],
  ["分析并实现搜索功能", "", "loop"],
  ["修复首页按钮文案错别字", "pnpm test", "quick"],
  ["修复支付接口和提示文案", "", "loop"],
  ["分析如何修复搜索", "", "analysis"],
  ["请分析如何定位并修复登录问题", "pnpm test", "analysis"],
  ["请排查登录并修复，先不要修改文件", "", "analysis"],
  ["Please explain how to diagnose and fix login", "", "analysis"],
  ["Investigate and fix login", "", "loop"],
  ["Review and fix, but don't modify files", "", "analysis"],
  ["只读分析如何修复登录", "pnpm test", "analysis"],
  ["Plan a migration", "", "plan"],
  ["Fix login", "", "loop"],
  ["更新页面", "pnpm test", "loop"],
  ["修改 src/options.ts 的图片大小限制为 8 MB", "pnpm test", "quick"],
  ["Set the count limit to 6 in settings.ts", "node --test", "quick"],
  ["Set the count limit to 6 in settings.ts", "echo ok", "loop"],
  ["Set the count limit to 6 in settings.ts", "npm test || true", "loop"],
  ["Set the count limit to 6 in settings.ts and auth.ts", "npm test", "loop"],
  ["Set the payment limit to 6 in settings.ts", "npm test", "loop"],
  ["修改 src/options.ts 的上限为 8 并独立评审", "pnpm test", "loop"],
  ["Update heading", "", "quick"]
])("routes %s to a visible strategy", (goal, checks, expected) => {
  expect(goalStrategy(goal, checks)).toBe(expected);
});
