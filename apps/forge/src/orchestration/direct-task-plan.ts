import { workflowFileSchema, type WorkflowFile } from "@forge/core";
import { createHash } from "node:crypto";
import { z } from "zod";
import type { Task, TaskCollaborationMode, TaskCollaborator } from "@forge/db";
import type { ExecutorAssignment } from "./task-workflow-runner.js";
import type { routeSmartTeam } from "./collaboration.js";
import { contextChars, excerpt } from "../execution/context-budget.js";
import { workContext } from "./task-findings.js";

function taskRevision(task: Task, directory?: string | null) {
  return createHash("sha256").update(JSON.stringify([
    task.projectId, task.title, task.body, task.collaborationMode, task.collaborators,
    task.executorType, task.localCliPreset, task.verifyCommands, task.execution?.strategy,
    task.execution?.decisions, task.execution?.directory, task.execution?.workspace, directory
  ])).digest("hex");
}

export function saveDirectPlan(task: Task, workflow: WorkflowFile, directory?: string | null) {
  if (workflow.nodes.length < 2 || workflow.nodes.some((node, index) =>
    node.type.startsWith("development-") || (index > 0 &&
      (node.dependsOn.length !== 1 || node.dependsOn[0] !== workflow.nodes[index - 1]?.id)))) return;
  return JSON.stringify({ revision: taskRevision(task, directory), workflow });
}

export function restoreDirectPlan(task: Task, plan: string, directory?: string | null) {
  const saved = z.object({ revision: z.string(), workflow: workflowFileSchema }).parse(JSON.parse(plan));
  if (saved.revision !== taskRevision(task, directory)) throw new Error("Task configuration changed. Start a new run.");
  return saved.workflow;
}

export type DirectChatHistoryTurn = {
  user: string;
  assistant: string;
};

export function buildDirectTaskWorkflowPlan(input: {
  collaborationMode: TaskCollaborationMode;
  smart?: ReturnType<typeof routeSmartTeam>;
  collaborators: Array<{
    collaborator: TaskCollaborator;
    executor: ExecutorAssignment;
  }>;
  conversationHistory?: DirectChatHistoryTurn[];
  feedback?: string;
  maxRetries: number;
  resumeSessionId?: string | null;
  task: Task;
  verifyCommands: string[];
}): {
  directWorkflow: WorkflowFile;
  executorAssignments: Record<string, ExecutorAssignment>;
} {
  const trimmedFeedback = input.feedback?.trim() ?? "";
  const history = input.conversationHistory ?? [];
  let basePrompt: string;

  if (trimmedFeedback && history.length > 0) {
    const recent = history.slice(input.collaborators.length > 1 ? -3 : -10);
    const historyBlocks: string[] = [];
    const seen = new Set<string>();
    let remaining = Math.min(8000, contextChars());
    for (const turn of [...recent].reverse()) {
      const answer = turn.assistant.trim();
      if (answer && !seen.has(answer) && remaining > 0) {
        seen.add(answer);
        const limit = Math.min(4000, remaining);
        const clipped = excerpt(answer, limit);
        historyBlocks.unshift("Assistant:\n" + clipped);
        remaining -= clipped.length;
      }
      if (turn.user.trim()) historyBlocks.unshift("User:\n" + turn.user.trim());
    }
    if (!recent.some(turn => turn.user.includes(input.task.body))) {
      historyBlocks.unshift("Original task:\n" + input.task.body);
    }
    basePrompt =
      historyBlocks.length > 0
        ? `[Conversation History]\n${historyBlocks.join("\n\n")}\n\n[Latest User Message]\n${trimmedFeedback}`
        : `${input.task.body}\n\nAdditional user feedback:\n${trimmedFeedback}`;
  } else if (trimmedFeedback) {
    basePrompt = `${input.task.body}\n\nAdditional user feedback:\n${trimmedFeedback}`;
  } else {
    basePrompt = input.task.body;
  }

  const context = workContext(input.task.execution);
  if (context) basePrompt += "\n\n" + context;
  const goal = basePrompt;
  const strategy = input.task.execution?.strategy;
  if (strategy === "plan") basePrompt += "\nReturn a plan and verification steps only. Do not modify files.";
  if (strategy === "analysis") basePrompt += "\nAnalyze only. Do not edit files or run mutating commands.";
  if (strategy === "loop" || strategy === "pair") {
    basePrompt += "\nPlan, implement, verify against acceptance criteria and report changes, evidence and risks. Follow AGENTS.md and preserve unrelated work.";
  }
  const budget = input.collaborators[0]?.collaborator.tokenBudget;
  if (input.smart) {
    const { primary, planner, upgrades, reason } = input.smart;
    const plan = buildDirectTaskWorkflowPlan({
      ...input, smart: undefined, collaborationMode: "single", collaborators: [primary]
    });
    const execute = plan.directWorkflow.nodes[0]!;
    execute.description += " · " + reason;
    execute.instruction = { text: [basePrompt,
      planner && "Use the plan in inputArtifacts. Report changes, verification and remaining risks concisely."
    ].filter(Boolean).join("\n") };
    plan.executorAssignments.execute = { ...plan.executorAssignments.execute!, tokenBudget: budget };
    upgrades.forEach((member, index) => {
      plan.executorAssignments["upgrade-" + (index + 1)] = { ...member.executor, tokenBudget: budget };
    });
    if (planner) {
      plan.executorAssignments.plan = { ...planner.executor, access: "read", tokenBudget: budget };
      plan.directWorkflow.artifacts.push({ id: "plan", type: "markdown", path: "plan.md" });
      plan.directWorkflow.nodes.unshift({
        ...execute, id: "plan", type: "planning-agent", description: "Plan · " + planner.collaborator.label,
        instruction: { text: [goal, planner.collaborator.role,
          "Read only. Decompose into concrete steps, affected paths, risks and acceptance checks. Keep it brief."
        ].filter(Boolean).join("\n") },
        outputs: [{ artifact: "plan" }],
        exit: { ...execute.exit, maxRetries: 0, verifyCommands: [], retryInstruction: "" }
      });
      execute.type = "implementation-agent";
      execute.dependsOn = ["plan"];
      execute.inputs = ["task", "plan"];
    }
    return plan;
  }
  if (input.collaborators.length <= 1 || input.collaborationMode === "single") {
    const primary = input.collaborators[0]!;
    return {
      directWorkflow: {
        agents: [],
        artifacts: [{ id: "deliverable", path: "deliverable.md", type: "markdown" }],
        inputs: [{ id: "task", required: true, type: "task" }],
        name: `Direct Task · ${primary.collaborator.label}`,
        nodes: [
          {
            dependsOn: [],
            description: `Execute task with ${primary.collaborator.label}`,
            exit: {
              criteria: [],
              maxRetries: input.maxRetries,
              retryInstruction:
                "Resolve verification errors and output the complete updated result.",
              review: "none",
              verifyCommands: input.verifyCommands
            },
            id: "execute",
            inputs: ["task"],
            instruction: { text: basePrompt },
            outputs: [{ artifact: "deliverable" }],
            type: "direct-agent",
            uses: []
          }
        ],
        skills: [],
        version: "1.1"
      },
      executorAssignments: {
        execute: {
          ...primary.executor,
          ...(input.resumeSessionId && trimmedFeedback
            ? {
                resumePrompt: [trimmedFeedback, context].filter(Boolean).join("\n\n"),
                resumeSessionId: input.resumeSessionId
              }
            : {})
        }
      }
    };
  }

  const development = input.collaborationMode === "development";
  if (input.collaborationMode === "parallel" || development) {
    const artifacts: WorkflowFile["artifacts"] = [
      ...input.collaborators.map((_, idx) => ({
        id: `proposal_${idx + 1}`,
        path: `proposal-${idx + 1}.md`,
        type: "markdown" as const
      })),
      { id: "deliverable", path: "deliverable.md", type: "markdown" }
    ];
    const executorAssignments: Record<string, ExecutorAssignment> = {};
    const branchNodeIds: string[] = [];
    const branchNodes: WorkflowFile["nodes"] = input.collaborators.map((entry, idx) => {
      const nodeId = (development ? "worker-" : "parallel-") + (idx + 1);
      branchNodeIds.push(nodeId);
      executorAssignments[nodeId] = { ...entry.executor, tokenBudget: budget };
      return {
        dependsOn: [],
        description: (development ? "Develop · " : "Parallel proposal by ") + entry.collaborator.label,
        exit: {
          criteria: [],
          maxRetries: 0,
          retryInstruction: "",
          review: "none",
          verifyCommands: []
        },
        id: nodeId,
        inputs: ["task"],
        instruction: {
          text: development
            ? [basePrompt, entry.collaborator.role, "Implement only within these paths: " +
              JSON.stringify(entry.collaborator.scope) + ". Do not commit. Report changes and checks."].filter(Boolean).join("\n")
            : [basePrompt, entry.collaborator.role, "Provide a concise independent proposal with evidence and risks. Do not edit files."].filter(Boolean).join("\n")
        },
        outputs: [{ artifact: `proposal_${idx + 1}` }],
        type: development ? "development-worker" : "parallel-agent",
        uses: []
      };
    });

    const lead = input.collaborators[0]!;
    const finalId = development ? "merge" : "synthesize";
    executorAssignments[finalId] = development
      ? { executorType: "local-cli", executorLabel: "Git merge" } : { ...lead.executor, tokenBudget: budget };
    const synthesizeNode: WorkflowFile["nodes"][number] = {
      dependsOn: branchNodeIds,
      description: `Compare & synthesize with ${lead.collaborator.label}`,
      exit: {
        criteria: [],
        maxRetries: input.maxRetries,
        retryInstruction:
          "Resolve verification errors and output the complete final synthesized result.",
        review: "none",
        verifyCommands: input.verifyCommands
      },
      id: finalId,
      inputs: ["task", ...branchNodeIds.map((_, idx) => `proposal_${idx + 1}`)],
      instruction: {
        text: `${basePrompt}\n\n[Multi-Model Synthesis]\nReview all parallel proposals provided in inputArtifacts from ${input.collaborators.map((c) => c.collaborator.label).join(", ")}. Briefly highlight key differences/strengths, then produce the single best, unified final deliverable.`
      },
      outputs: [{ artifact: "deliverable" }],
      type: development ? "development-merge" : "synthesize-agent",
      uses: []
    };

    if (development) {
      synthesizeNode.description = "Merge isolated worktrees and verify";
      synthesizeNode.instruction = { text: synthesizeNode.description };
      synthesizeNode.exit.maxRetries = 0;
    }
    return {
      directWorkflow: {
        agents: [],
        artifacts,
        inputs: [{ id: "task", required: true, type: "task" }],
        name: `Parallel Collaboration · ${input.collaborators.map((c) => c.collaborator.label).join(" ∥ ")}`,
        nodes: [...branchNodes, synthesizeNode],
        skills: [],
        version: "1.1"
      },
      executorAssignments
    };
  }

  // Sequential handoff collaboration (default for 2+ models)
  const total = input.collaborators.length;
  const artifacts: WorkflowFile["artifacts"] = input.collaborators.map((_, idx) => ({
    id: idx === total - 1 ? "deliverable" : `handoff_${idx + 1}`,
    path: idx === total - 1 ? "deliverable.md" : `handoff-${idx + 1}.md`,
    type: "markdown"
  }));
  const executorAssignments: Record<string, ExecutorAssignment> = {};
  const nodes: WorkflowFile["nodes"] = input.collaborators.map((entry, idx) => {
    const isFirst = idx === 0;
    const isLast = idx === total - 1;
    const nodeId = `step-${idx + 1}`;
    const prevNodeId = isFirst ? null : `step-${idx}`;
    const prevArtifactId = isFirst ? null : `handoff_${idx}`;
    executorAssignments[nodeId] = { ...entry.executor, tokenBudget: budget };

    const defaultRoleHint =
      entry.collaborator.role ||
      (isFirst
        ? total === 2
          ? "Primary Implementation"
          : "Plan & Initial Draft"
        : isLast
          ? "Review & Final Refinement"
          : "Refine & Expand");

    const stepPrompt = isFirst
      ? `${basePrompt}\n\n[Multi-Model Sequential Collaboration · Step 1/${total} · ${defaultRoleHint}]\nComplete your work. For workspace changes hand off only paths, decisions, checks and risks. Include the deliverable itself if it is not in the workspace.`
      : `${basePrompt}\n\n[Multi-Model Sequential Collaboration · Step ${idx + 1}/${total} · ${defaultRoleHint}]\nReview inputArtifacts and available changes. For workspace work report findings, corrections, verification and remaining risks without repeating unchanged content. For text-only tasks return the revised deliverable.`;

    return {
      dependsOn: prevNodeId ? [prevNodeId] : [],
      description: `${defaultRoleHint} · ${entry.collaborator.label}`,
      exit: {
        criteria: [],
        maxRetries: isLast ? input.maxRetries : 0,
        retryInstruction:
          "Resolve verification errors and output the complete updated result.",
        review: "none",
        verifyCommands: isLast ? input.verifyCommands : []
      },
      id: nodeId,
      inputs: prevArtifactId ? ["task", prevArtifactId] : ["task"],
      instruction: { text: stepPrompt },
      outputs: [{ artifact: isLast ? "deliverable" : `handoff_${idx + 1}` }],
      type: "sequential-agent",
      uses: []
    };
  });

  return {
    directWorkflow: {
      agents: [],
      artifacts,
      inputs: [{ id: "task", required: true, type: "task" }],
      name: `Sequential Collaboration · ${input.collaborators.map((c) => c.collaborator.label).join(" → ")}`,
      nodes,
      skills: [],
      version: "1.1"
    },
    executorAssignments
  };
}
