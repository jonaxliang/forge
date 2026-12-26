import { createInMemoryWorkflowRunRepository } from "@forge/db";
import { describe, expect, it, vi } from "vitest";
import { executeNodeAttempt } from "./node-attempt.js";

describe("executeNodeAttempt", () => {
  it("coalesces burst progress callbacks and skips duplicate snapshots", async () => {
    const workflowRuns = createInMemoryWorkflowRunRepository();
    const { workflowRun, nodeRuns } = await workflowRuns.createWorkflowRunWithNodes({
      taskId: "task-1",
      workflowFileId: "direct-task",
      executorAssignments: {},
      nodes: [{ nodeId: "execute", sortOrder: 0, status: "running", dependsOn: [] }]
    });
    const nodeRun = nodeRuns[0]!;
    const spy = vi.spyOn(workflowRuns, "updateNodeRunStatus");

    const result = await executeNodeAttempt(
      async ({ onProgress }) => {
        const trace = [{ id: "t1", kind: "reasoning" as const, title: "Thinking", status: "running" as const }];
        // First progress flushes immediately; repeated identical callbacks are ignored.
        onProgress?.({ output: "A", trace });
        onProgress?.({ output: "A", trace });
        onProgress?.({ output: "A", trace });
        // Burst structural changes within 40ms coalesce into one follow-up flush.
        onProgress?.({
          output: "AB",
          trace: [...trace, { id: "t2", kind: "command" as const, title: "Shell: ls", status: "running" as const }]
        });
        onProgress?.({
          output: "ABC",
          trace: [...trace, { id: "t2", kind: "command" as const, title: "Shell: ls", status: "succeeded" as const }]
        });
        await new Promise((resolve) => setTimeout(resolve, 60));
        return { output: "ABC", trace };
      },
      workflowRuns,
      {
        executor: { executorType: "local-cli", executorLabel: "Codex CLI", localCliPreset: "codex" },
        node: {
          id: "execute",
          type: "direct-agent",
          description: "Run",
          dependsOn: [],
          inputs: [],
          outputs: [],
          uses: [],
          exit: { criteria: [], maxRetries: 0, review: "none", verifyCommands: [] }
        },
        nodeRun,
        nodeRuns,
        settings: {} as never,
        signal: new AbortController().signal,
        task: { id: "task-1", title: "Test", body: "Test", mode: "direct" } as never,
        taskDependencyOutputs: [],
        timeoutMs: 5000,
        workflow: { name: "Direct", nodes: [], artifacts: [], inputs: [], agents: [], skills: [], version: "1.1" },
        workflowFile: { id: "direct-task", name: "Direct", nodeCount: 1, definition: "", createdAt: "", templateType: "builtin" },
        workflowRun,
        workspacePath: null
      }
    );

    expect(result.executionError).toBeNull();
    expect(result.output).toBe("ABC");
    expect(spy).toHaveBeenCalledTimes(2);
  });
});
