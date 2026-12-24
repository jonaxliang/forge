import { classifyRequest, getLocalCliPreset } from "@forge/core";
import type { TaskCollaborator, TaskCollaborationMode, TaskStrategy } from "@forge/db";
import type { ExecutorAssignment } from "./workflow-runner-types.js";
import { validateParallelScopes } from "./parallel-workspaces.js";
import { chooseFromHistory, type RoutingHistory } from "./routing-history.js";

type Member = { collaborator: TaskCollaborator; executor: ExecutorAssignment };

export function resolveTeamMode(mode: TaskCollaborationMode | undefined, members: Member[], strategy?: TaskStrategy): TaskCollaborationMode {
  if (mode !== "smart" && members.some(m => m.collaborator.duty)) {
    const order = members.map(m => m.collaborator.duty).join(",");
    if (mode !== "sequential" || !["plan,execute", "execute,review", "plan,execute,review"].includes(order) ||
      strategy === "analysis" || strategy === "plan" || strategy === "pair" ||
      members.some(({ collaborator: c }) => c.condition || (c.duty === "execute"
        ? c.access === "read" : c.access === "write"))) {
      throw new Error("Invalid handoff. Use one executor with an optional read-only planner before it or reviewer after it.");
    }
  }
  if (mode === "development") {
    if (members.length < 2 || members.some(({ executor }) =>
      executor.executorType !== "local-cli" || executor.access === "read")) {
      throw new Error("Parallel development needs at least two writable Local CLI agents.");
    }
    validateParallelScopes(members.map(({ collaborator }, i) => ({
      nodeId: "worker-" + (i + 1), paths: collaborator.scope ?? []
    })));
    return mode;
  }
  if (mode === "smart") return mode;
  return members.length < 2 ? "single" : mode === "parallel" ? mode : "sequential";
}

export function fixedHandoff(members: Member[]): ReturnType<typeof routeSmartTeam> | undefined {
  if (!members[0]?.collaborator.duty) return;
  return {
    planner: members.find(m => m.collaborator.duty === "plan"),
    primary: members.find(m => m.collaborator.duty === "execute")!,
    reviewer: members.find(m => m.collaborator.duty === "review"),
    upgrades: [], onFailure: undefined, reason: "Handoff"
  };
}

function rank(member: Member) {
  return member.collaborator.tier === "fast" ? 0 : member.collaborator.tier === "powerful" ? 2 : 1;
}

export function routeSmartTeam(members: Member[], request: string, readOnly: boolean, history?: RoutingHistory) {
  const { objective = "balanced", maxUpgrades = 1 } = members[0]!.collaborator;
  const { risk, needsPlan, complex, simple, category } = classifyRequest(request);
  const target = complex || objective === "quality" ? 2
    : simple || objective === "cost" || objective === "speed" ? 0 : 1;
  const eligible = members.filter(({ collaborator: c }) =>
    (!c.duty || c.duty === "execute") && (readOnly || c.access !== "read") &&
    (c.condition !== "risk" || complex));
  const choices = eligible.filter(m => m.collaborator.condition !== "failure");
  const explicit = choices.filter(m => m.collaborator.duty === "execute");
  const candidates = explicit.length ? explicit : choices;
  const canInspect = ({ executor }: Member) => executor.executorType === "model-api" ||
    Boolean(getLocalCliPreset(executor.localCliPreset)?.readOnlyArgs);
  // Let a stronger agent plan and check the work when a standard implementer is available.
  const delegate = needsPlan && !readOnly && objective !== "speed" && objective !== "quality" &&
    candidates.some(m => rank(m) === 1) && members.some(m =>
      rank(m) === 2 && canInspect(m) && !m.collaborator.duty && m.collaborator.condition !== "failure");
  const desired = delegate ? 1 : target;
  const baseline = candidates.sort((a, b) =>
    Math.abs(rank(a) - desired) - Math.abs(rank(b) - desired) || rank(b) - rank(a))[0];
  if (!baseline) throw new Error("Smart routing requires an available execution agent.");
  const learned = history && !explicit.length && !complex && !readOnly
    ? chooseFromHistory(history, objective, baseline, candidates.filter(member =>
        member.executor.executorType === baseline.executor.executorType &&
        (objective !== "quality" || rank(member) >= rank(baseline))))
    : undefined;
  const primary = learned?.member ?? baseline;
  const upgrades = eligible.filter(m => m !== primary && (rank(m) > rank(primary) ||
    m.collaborator.condition === "failure")).sort((a, b) => rank(a) - rank(b)).slice(0, maxUpgrades);
  const supporters = members.filter(m => m !== primary && canInspect(m)).sort((a, b) => rank(b) - rank(a));
  function support(duty: "plan" | "review", needed: boolean) {
    const configured = supporters.filter(m => m.collaborator.duty === duty);
    if (configured.length) return configured.find(({ collaborator: c }) =>
      c.condition === "always" || (c.condition === "risk" ? complex : !c.condition && needed));
    return needed ? supporters.find(m => !m.collaborator.duty && rank(m) >= 1 &&
      m.collaborator.condition !== "failure" && (m.collaborator.condition !== "risk" || complex)) : undefined;
  }
  const planner = support("plan", needsPlan && !readOnly && objective !== "speed");
  const reviewer = support("review", (risk && !readOnly) || objective === "quality");
  const onFailure = supporters.find(m => m.collaborator.duty === "review" && m.collaborator.condition === "failure");
  return { primary, planner, reviewer, onFailure, upgrades,
    reason: [category + " / " + objective, learned?.reason].filter(Boolean).join(" · ") };
}
