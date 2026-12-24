import { getLocalCliPreset } from "@forge/core";
import type { TaskCollaborator } from "@forge/sdk";
import { choiceId, newMember, type ModelChoice } from "./task-models";

export const handoffs = {
  plan: ["plan", "execute"],
  review: ["execute", "review"],
  full: ["plan", "execute", "review"]
} as const;
export type Handoff = keyof typeof handoffs;

export function handoffOf(team: TaskCollaborator[]) {
  return (Object.keys(handoffs) as Handoff[]).find(key =>
    handoffs[key].join() === team.map(member => member.duty).join());
}

export function supportsEffort(member: TaskCollaborator, choices: ModelChoice[]) {
  return member.executorType === "local-cli" ? Boolean(getLocalCliPreset(member.localCliPreset)?.effortArgPrefix)
    : choices.find(choice => choice.id === choiceId(member))?.modelProvider === "openai";
}

export function assignHandoff(kind: Handoff, members: TaskCollaborator[], choices: ModelChoice[]) {
  const result: TaskCollaborator[] = [];
  for (const duty of handoffs[kind]) {
    const source = members[result.length] ?? members[0];
    if (!source) return [];
    const choice = choices.find(item => item.id === choiceId(source));
    if (!choice) return [];
    const copy = !members[result.length];
    const member = copy ? { ...newMember(choice, result), model: source.model } : source;
    result.push({
      ...member, duty, condition: undefined,
      access: duty === "execute" ? member.access : undefined,
      effort: supportsEffort(member, choices) ? duty === "execute" ? "medium" : "high" : undefined
    });
  }
  return result;
}

export function handoffSummary(team: TaskCollaborator[], checks: string, review: boolean, zh: boolean) {
  const labels = zh ? { plan: "只读规划", execute: "实现", review: "只读评审" }
    : { plan: "Plan (read only)", execute: "Implement", review: "Review (read only)" };
  const steps = team.flatMap(member => {
    if (!member.duty) return [];
    const effort = member.effort && (zh ? { high: "高", medium: "中", low: "低" }[member.effort] : member.effort);
    const step = [labels[member.duty], member.model || member.label, effort].filter(Boolean).join(" · ");
    return member.duty === "execute" && checks.trim() ? [step, zh ? "运行验证命令" : "Run checks"] : [step];
  });
  const reviewer = team.some(member => member.duty === "review");
  if (review && !reviewer) steps.push(zh ? "执行者只读复核" : "Read-only self-review");
  const retries = review || reviewer ? 2 : checks.trim() ? 1 : 0;
  return steps.join(" → ") + (retries ? zh ? "。最多重试 " + retries + " 次" : ". Up to " + retries + (retries === 1 ? " retry" : " retries") : "");
}
