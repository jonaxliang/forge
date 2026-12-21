import type { TaskStrategy } from "@forge/sdk";

export function goalStrategy(goal: string, checks: string): TaskStrategy {
  const text = goal.trim();
  if (/只读|不要修改|不改代码|\bread[ -]only\b|do not (edit|modify)/i.test(text)) return "analysis";
  if (/^(只做规划|先规划|制定计划|plan\b|outline\b)/i.test(text)) return "plan";
  if (/^(分析|解释|排查|查看|审查|analy[sz]e\b|explain\b|review\b)/i.test(text)) return "analysis";
  if (checks.trim() || /修复|重构|实现|迁移|\b(fix|implement|refactor|migrate)\b/i.test(text)) return "loop";
  return "quick";
}
