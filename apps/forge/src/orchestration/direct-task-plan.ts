import type { WorkflowFile } from "@forge/core";
import type { Task, TaskCollaborationMode, TaskCollaborator } from "@forge/db";
import type { ExecutorAssignment } from "./task-workflow-runner.js";

export type DirectChatHistoryTurn = {
  user: string;
  assistant: string;
};

export function buildDirectTaskWorkflowPlan(input: {
  collaborationMode: TaskCollaborationMode;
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
    const historyBlocks = history.slice(-10).flatMap((turn) => {
      const blocks: string[] = [];
      if (turn.user.trim()) {
        blocks.push(`User:\n${turn.user.trim()}`);
      }
      if (turn.assistant.trim()) {
        const clipped =
          turn.assistant.length > 4000
            ? `${turn.assistant.slice(0, 4000)}\n...[truncated]`
            : turn.assistant;
        blocks.push(`Assistant:\n${clipped}`);
      }
      return blocks;
    });
    basePrompt =
      historyBlocks.length > 0
        ? `[Conversation History]\n${historyBlocks.join("\n\n")}\n\n[Latest User Message]\n${trimmedFeedback}`
        : `${input.task.body}\n\nAdditional user feedback:\n${trimmedFeedback}`;
  } else if (trimmedFeedback) {
    basePrompt = `${input.task.body}\n\nAdditional user feedback:\n${trimmedFeedback}`;
  } else {
    basePrompt = input.task.body;
  }

  const strategy = input.task.execution?.strategy;
  if (strategy === "plan") basePrompt += "\nReturn a plan and verification steps only. Do not modify files.";
  if (strategy === "analysis") basePrompt += "\nAnalyze only. Do not edit files or run mutating commands.";
  if (strategy === "loop" || strategy === "pair") {
    basePrompt += "\nPlan, implement, verify against acceptance criteria and report changes, evidence and risks. Follow AGENTS.md and preserve unrelated work.";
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
                resumePrompt: trimmedFeedback,
                resumeSessionId: input.resumeSessionId
              }
            : {})
        }
      }
    };
  }

  if (input.collaborationMode === "parallel") {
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
      const nodeId = `parallel-${idx + 1}`;
      branchNodeIds.push(nodeId);
      executorAssignments[nodeId] = entry.executor;
      return {
        dependsOn: [],
        description: `Parallel proposal by ${entry.collaborator.label}`,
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
          text: `${basePrompt}\n\n[Multi-Model Parallel Collaboration]\nYou are contributing an independent solution as "${entry.collaborator.label}".${entry.collaborator.role ? ` Focus: ${entry.collaborator.role}.` : ""} Provide a thorough, directly actionable proposal. Do not edit files.`
        },
        outputs: [{ artifact: `proposal_${idx + 1}` }],
        type: "parallel-agent",
        uses: []
      };
    });

    const lead = input.collaborators[0]!;
    executorAssignments.synthesize = lead.executor;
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
      id: "synthesize",
      inputs: ["task", ...branchNodeIds.map((_, idx) => `proposal_${idx + 1}`)],
      instruction: {
        text: `${basePrompt}\n\n[Multi-Model Synthesis]\nReview all parallel proposals provided in inputArtifacts from ${input.collaborators.map((c) => c.collaborator.label).join(", ")}. Briefly highlight key differences/strengths, then produce the single best, unified final deliverable.`
      },
      outputs: [{ artifact: "deliverable" }],
      type: "synthesize-agent",
      uses: []
    };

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
    executorAssignments[nodeId] = entry.executor;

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
      ? `${basePrompt}\n\n[Multi-Model Sequential Collaboration · Step 1/${total} · ${defaultRoleHint}]\nProduce a complete, high-quality implementation/solution that the next collaborating model can review and refine.`
      : `${basePrompt}\n\n[Multi-Model Sequential Collaboration · Step ${idx + 1}/${total} · ${defaultRoleHint}]\nReview the previous model's deliverable in inputArtifacts, fix any bugs or gaps, improve quality, and output the complete updated result.`;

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
