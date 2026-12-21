import { describe, expect, it } from "vitest";
import {
  canCancelWorkflowRun, getNextRunnableNode, getRunnableNodeRuns, nodeStatuses, planWorkflowDag
} from "./workflow-run.js";
import type { WorkflowFile } from "./workflow-file.js";

const workflow: WorkflowFile = {
  agents: [],
  artifacts: [],
  inputs: [],
  name: "Task workflow",
  nodes: [
    {
      dependsOn: [],
      exit: {
        criteria: [],
        maxRetries: 1,
        retryInstruction: "",
        review: "model"
      },
      id: "plan",
      inputs: [],
      outputs: [],
      type: "planning",
      uses: []
    },
    {
      dependsOn: ["plan"],
      exit: {
        criteria: [],
        maxRetries: 1,
        retryInstruction: "",
        review: "model"
      },
      id: "code",
      inputs: [],
      outputs: [],
      type: "coding",
      uses: []
    },
    {
      dependsOn: ["code"],
      exit: {
        criteria: [],
        maxRetries: 1,
        retryInstruction: "",
        review: "model"
      },
      id: "review",
      inputs: [],
      outputs: [],
      type: "review",
      uses: []
    }
  ],
  skills: [],
  version: "1.1"
};

describe("workflow run state machine", () => {
  it("defines the MVP node statuses", () => {
    expect(nodeStatuses).toEqual([
      "idle",
      "queued",
      "running",
      "waiting",
      "blocked",
      "reviewing",
      "failed",
      "succeeded",
      "skipped"
    ]);
  });

  it("plans workflow nodes in dependency order", () => {
    expect(planWorkflowDag(workflow).map((node) => node.id)).toEqual([
      "plan",
      "code",
      "review"
    ]);
  });

  it("returns the next runnable queued node after dependencies succeed", () => {
    const next = getNextRunnableNode([
      {
        nodeId: "plan",
        dependsOn: [],
        status: "succeeded"
      },
      {
        nodeId: "code",
        dependsOn: ["plan"],
        status: "queued"
      },
      {
        nodeId: "review",
        dependsOn: ["code"],
        status: "queued"
      }
    ]);

    expect(next?.nodeId).toBe("code");
  });

  it("does not return blocked nodes when a dependency failed", () => {
    const next = getNextRunnableNode([
      {
        nodeId: "plan",
        dependsOn: [],
        status: "failed"
      },
      {
        nodeId: "code",
        dependsOn: ["plan"],
        status: "queued"
      }
    ]);

    expect(next).toBeNull();
  });
});

it("schedules all ready siblings in order and leaves incomplete dependencies queued", () => {
  const nodes = [
    { nodeId: "a", dependsOn: [], status: "succeeded" as const },
    { nodeId: "b", dependsOn: ["a"], status: "queued" as const },
    { nodeId: "c", dependsOn: ["a"], status: "queued" as const },
    { nodeId: "d", dependsOn: ["b", "c"], status: "queued" as const }
  ];
  expect(getRunnableNodeRuns(nodes)).toEqual([nodes[1], nodes[2]]);
  expect(getNextRunnableNode(nodes)).toBe(nodes[1]);
});

it("only allows cancellation of the current running workflow", () => {
  expect(canCancelWorkflowRun({ id: "a", status: "running" }, "a")).toBe(true);
  expect(canCancelWorkflowRun({ id: "a", status: "running" }, "old")).toBe(false);
  for (const status of ["succeeded", "failed", "cancelled"]) {
    expect(canCancelWorkflowRun({ id: "a", status }, "a")).toBe(false);
  }
});
