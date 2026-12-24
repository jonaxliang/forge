import { parseWorkflowFile } from "@forge/core";
import {
  createInMemoryExecutionSettingsRepository,
  createInMemoryTaskRepository,
  createInMemoryWorkflowRunRepository
} from "@forge/db";
import { describe, expect, it, vi } from "vitest";
import {
  createTaskWorkflowRunner,
  readExecutorAssignments,
  serializeExecutorAssignments,
  type ExecutorAssignment,
  type TaskWorkflowRunnerEvent
} from "./task-workflow-runner.js";

describe("Task Workflow runner assignment helpers", () => {
  it("round-trips executor assignments through workflow payloads", () => {
    const implementExecutor: ExecutorAssignment = {
      executorLabel: "Local CLI · Codex CLI",
      executorType: "local-cli",
      localCliPreset: "codex"
    };
    const reviewExecutor: ExecutorAssignment = {
      executorLabel: "Model API · test-model",
      executorType: "model-api"
    };

    const payload = {
      executorAssignments: serializeExecutorAssignments(
        new Map([
          ["implement", implementExecutor],
          ["review", reviewExecutor]
        ])
      )
    };

    expect(readExecutorAssignments(payload)).toEqual({
      implement: implementExecutor,
      review: reviewExecutor
    });
  });

  it("treats malformed payloads as no assignments", () => {
    expect(readExecutorAssignments(null)).toEqual({});
    expect(readExecutorAssignments({ executorAssignments: [] })).toEqual({});
    expect(readExecutorAssignments({})).toEqual({});
  });
});

describe("P0 closed-loop task workflow runner", () => {
  async function setupSingleNodeFixture(workflowYaml: string) {
    const tasks = createInMemoryTaskRepository();
    const workflowRuns = createInMemoryWorkflowRunRepository();
    const settingsRepo = createInMemoryExecutionSettingsRepository();
    const settings = await settingsRepo.getExecutionSettings();
    const workflow = parseWorkflowFile(workflowYaml);
    const [task] = await tasks.createTasksFromDecompositionResult({
      items: [
        {
          body: "Implement feature",
          dependsOn: [],
          executorLabel: "Local CLI · claude",
          executorType: "local-cli",
          id: "item_1",
          sortOrder: 0,
          title: "Feature Task"
        }
      ],
      projectId: "proj_1",
      requirementId: "req_1"
    });
    const executorAssignments: Record<string, ExecutorAssignment> = Object.fromEntries(
      workflow.nodes.map((node) => [
        node.id,
        {
          executorLabel: "Local CLI · claude",
          executorType: "local-cli",
          localCliPreset: "claude"
        }
      ])
    );
    const workflowRun = await workflowRuns.createWorkflowRun({
      executorAssignments,
      taskId: task.id,
      workflowFileId: "wff_1"
    });

    for (const [index, node] of workflow.nodes.entries()) {
      await workflowRuns.createNodeRun({
        dependsOn: node.dependsOn,
        nodeId: node.id,
        sortOrder: index,
        status: "queued",
        workflowRunId: workflowRun.id
      });
    }

    return {
      executorAssignments,
      settings,
      task,
      tasks,
      workflow,
      workflowFile: {
        createdAt: new Date().toISOString(),
        definition: workflowYaml,
        id: "wff_1",
        name: workflow.name,
        nodeCount: workflow.nodes.length,
        templateType: "custom" as const
      },
      workflowRun,
      workflowRuns
    };
  }

  const timedWorkflow = `
name: "Timeout"
version: "1.1"
nodes:
  - id: implement
    type: code
    exit:
      maxRetries: 1
      timeoutSeconds: 1
      review: none
`;

  it("aborts only the expired attempt and discards late progress after retry", async () => {
    const fixture = await setupSingleNodeFixture(timedWorkflow);
    let staleProgress: (() => void) | undefined;
    const signals: AbortSignal[] = [];
    const runner = createTaskWorkflowRunner({
      ...fixture,
      taskNodeExecutor: async ({ signal, onProgress }) => {
        signals.push(signal!);
        if (signals.length === 1) {
          staleProgress = () => onProgress?.({ output: "expired" });
          return new Promise<string>(() => {});
        }
        return "fresh";
      }
    });
    vi.useFakeTimers();
    try {
      const running = runner.advanceTaskWorkflowRun(fixture);
      await vi.advanceTimersByTimeAsync(1100);
      await running;
      staleProgress?.();
      await vi.advanceTimersByTimeAsync(200);
      expect(signals.map((signal) => signal.aborted)).toEqual([true, false]);
      expect(await fixture.workflowRuns.listNodeRuns(fixture.workflowRun.id))
        .toMatchObject([{ output: "fresh", status: "succeeded", attemptCount: 2 }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("continues when diagnostics change and verifies the corrected result", async () => {
    const fixture = await setupSingleNodeFixture(timedWorkflow.replace("maxRetries: 1", "maxRetries: 3"));
    const prompts: Array<string | null | undefined> = [];
    const runner = createTaskWorkflowRunner({
      ...fixture, taskNodeExecutor: async ({ retryContext }) => {
        prompts.push(retryContext);
        if (prompts.length < 3) throw new Error("Assertion failed on case " + prompts.length);
        return "fixed";
      }
    });
    await runner.advanceTaskWorkflowRun(fixture);
    expect(prompts[1]).toContain("case 1");
    expect(prompts[2]).toContain("case 2");
    expect(await fixture.workflowRuns.listNodeRuns(fixture.workflowRun.id))
      .toMatchObject([{ output: "fixed", status: "succeeded", attemptCount: 3 }]);
  });

  it("waits without loading outputs for order-only dependencies", async () => {
    const fixture = await setupSingleNodeFixture(timedWorkflow);
    const runner = createTaskWorkflowRunner({ ...fixture, taskNodeExecutor: async () => "done" });
    await runner.advanceTaskWorkflowRun(fixture);
    const task = { ...fixture.task, id: "consumer", dependsOn: [fixture.task.id] };
    const read = vi.spyOn(fixture.workflowRuns, "listLatestWorkflowRuns");
    expect(await runner.collectTaskDependencyOutputs({ ...task, orderOnly: task.dependsOn })).toEqual([]);
    expect(read).not.toHaveBeenCalled();
    expect(await runner.collectTaskDependencyOutputs(task)).toMatchObject([{ outputs: [{ output: "done" }] }]);
  });

  it("preserves a completed task on late cancellation", async () => {
    const fixture = await setupSingleNodeFixture(timedWorkflow);
    const runner = createTaskWorkflowRunner({ ...fixture, taskNodeExecutor: async () => "done" });
    await runner.advanceTaskWorkflowRun(fixture);
    await fixture.tasks.updateTaskStatus({ id: fixture.task.id, status: "completed" });
    expect(await runner.cancelWorkflowRun({
      taskId: fixture.task.id,
      workflowRunId: fixture.workflowRun.id
    })).toBeNull();
    expect((await fixture.tasks.getTask(fixture.task.id))?.status).toBe("completed");
    expect((await fixture.workflowRuns.getWorkflowRun(fixture.workflowRun.id))?.status)
      .toBe("succeeded");
  });

  it("cancels once even when the executor ignores the signal", async () => {
    const fixture = await setupSingleNodeFixture(timedWorkflow);
    let started!: () => void;
    const start = new Promise<void>((resolve) => { started = resolve; });
    const runner = createTaskWorkflowRunner({
      ...fixture,
      taskNodeExecutor: async () => {
        started();
        return new Promise<string>(() => {});
      }
    });
    const running = runner.advanceTaskWorkflowRun(fixture);
    await start;
    const input = { taskId: fixture.task.id, workflowRunId: fixture.workflowRun.id };
    const results = await Promise.all([runner.cancelWorkflowRun(input), runner.cancelWorkflowRun(input)]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await running).toMatchObject([{ status: "skipped" }]);
    expect((await fixture.tasks.getTask(fixture.task.id))?.status).toBe("cancelled");
  });

  it("only cancels the newest run even with older successful output", async () => {
    const fixture = await setupSingleNodeFixture(timedWorkflow);
    const runner = createTaskWorkflowRunner({ ...fixture, taskNodeExecutor: async () => "done" });
    const taskId = fixture.task.id;
    const createRun = () => fixture.workflowRuns.createWorkflowRun({
      taskId, workflowFileId: fixture.workflowFile.id, executorAssignments: {}
    });
    await fixture.workflowRuns.updateWorkflowRunStatus({
      id: fixture.workflowRun.id, status: "succeeded"
    });
    const historical = await createRun();
    const current = await createRun();
    expect(await runner.cancelWorkflowRun({ taskId, workflowRunId: historical.id })).toBeNull();
    expect(await runner.cancelWorkflowRun({ taskId, workflowRunId: current.id }))
      .toMatchObject({ workflowRun: { id: current.id, status: "cancelled" } });
  });

  it.each([false, true])("repairs and rechecks verification failures (runner rejected: %s)", async rejected => {
    const fixture = await setupSingleNodeFixture(`
name: "Verify Loop"
version: "1.1"
nodes:
  - id: implement
    type: code
    exit:
      maxRetries: 2
      review: none
      verifyCommands:
        - pnpm test
      retryInstruction: Fix failing unit tests
`);
    const retryContexts: Array<string | null | undefined> = [];
    let execCount = 0;

    const runner = createTaskWorkflowRunner({
      taskNodeExecutor: async ({ retryContext }) => {
        execCount += 1;
        retryContexts.push(retryContext);
        return `patch-attempt-${execCount}`;
      },
      tasks: fixture.tasks,
      verifyCommandRunner: async () => {
        if (rejected && execCount === 1) throw new Error("AssertionError: expected 4 to be 5");
        return [{
          command: "pnpm test",
          durationMs: 10,
          exitCode: execCount === 1 ? 1 : 0,
          passed: execCount > 1,
          stderr: execCount === 1 ? "AssertionError: expected 4 to be 5" : "",
          stdout: execCount === 1 ? "" : "1 passed"
        }];
      },
      workflowRuns: fixture.workflowRuns
    });

    const nodeRuns = await runner.advanceTaskWorkflowRun({
      deferModelExecution: false,
      executorAssignments: fixture.executorAssignments,
      settings: fixture.settings,
      task: fixture.task,
      workflow: fixture.workflow,
      workflowFile: fixture.workflowFile,
      workflowRun: fixture.workflowRun
    });

    expect(execCount).toBe(2);
    expect(retryContexts[0]).toBeNull();
    expect(retryContexts[1]).toContain("AssertionError: expected 4 to be 5");
    expect(retryContexts[1]).toContain("Fix failing unit tests");
    expect(nodeRuns[0].status).toBe("succeeded");
    expect(nodeRuns[0].attemptCount).toBe(2);
    expect(nodeRuns[0].output).toBe("patch-attempt-2");
    expect((await fixture.tasks.getTask(fixture.task.id))?.status).toBe(
      "pending_acceptance"
    );
  });

  it("marks node blocked after exhausting retries when evaluator rejects", async () => {
    const fixture = await setupSingleNodeFixture(`
name: "Evaluator Loop"
version: "1.1"
nodes:
  - id: draft
    type: write
    exit:
      maxRetries: 1
      review: model
      criteria:
        - Must include summary
`);
    const events: TaskWorkflowRunnerEvent[] = [];
    const runner = createTaskWorkflowRunner({
      exitEvaluator: async () => ({
        failedCriteria: ["Must include summary"],
        feedback: "Summary section missing",
        usage: { totalTokens: 5 },
        passed: false,
        summary: "Missing summary"
      }),
      onWorkflowEvent: (event) => {
        events.push(event);
      },
      taskNodeExecutor: async () => ({ output: "incomplete output",
        trace: [{ kind: "status", status: "succeeded", title: "Tokens", id: "usage", usage: { total: 10 } }] }),
      tasks: fixture.tasks,
      workflowRuns: fixture.workflowRuns
    });

    const nodeRuns = await runner.advanceTaskWorkflowRun({
      deferModelExecution: false,
      executorAssignments: fixture.executorAssignments,
      settings: fixture.settings,
      task: fixture.task,
      workflow: fixture.workflow,
      workflowFile: fixture.workflowFile,
      workflowRun: fixture.workflowRun
    });

    expect(nodeRuns[0].status).toBe("blocked");
    expect(nodeRuns[0].attemptCount).toBe(2);
    expect(nodeRuns[0].errorMessage).toContain("exhausted 1 retries");
    expect(nodeRuns[0].trace?.filter(entry => entry.usage).map(entry => entry.usage?.total)).toEqual([10, 5, 10, 5]);
    expect(events.some((event) => event.type === "node.blocked")).toBe(true);
  });

  it("pauses on humanReview, supports request_changes feedback loop and approve", async () => {
    const fixture = await setupSingleNodeFixture(`
name: "Human Review Loop"
version: "1.1"
nodes:
  - id: draft
    type: write
    humanReview:
      required: true
      reason: Review before publishing
    exit:
      maxRetries: 1
      review: human
  - id: publish
    type: publish
    dependsOn: draft
    exit:
      maxRetries: 0
      review: none
`);
    const events: TaskWorkflowRunnerEvent[] = [];
    const promptsReceived: Array<string | null | undefined> = [];
    const runner = createTaskWorkflowRunner({
      onWorkflowEvent: (event) => {
        events.push(event);
      },
      taskNodeExecutor: async ({ node, retryContext }) => {
        promptsReceived.push(retryContext);
        return { output: `${node.id}-output-${promptsReceived.length}`,
          trace: [{ kind: "status", status: "succeeded", title: "Tokens", id: "usage", usage: { total: 10 } }] };
      },
      tasks: fixture.tasks,
      workflowRuns: fixture.workflowRuns
    });

    const pausedRuns = await runner.advanceTaskWorkflowRun({
      deferModelExecution: false,
      executorAssignments: fixture.executorAssignments,
      settings: fixture.settings,
      task: fixture.task,
      workflow: fixture.workflow,
      workflowFile: fixture.workflowFile,
      workflowRun: fixture.workflowRun
    });

    expect(pausedRuns[0].status).toBe("reviewing");
    expect(pausedRuns[1].status).toBe("queued");
    expect(events.some((event) => event.type === "node.reviewing")).toBe(true);

    // Request changes with feedback
    const reReviewedRuns = await runner.reviewNodeRun({
      decision: "request_changes",
      deferModelExecution: false,
      executorAssignments: fixture.executorAssignments,
      feedback: "Add cost table",
      nodeRunId: pausedRuns[0].id,
      settings: fixture.settings,
      task: fixture.task,
      workflow: fixture.workflow,
      workflowFile: fixture.workflowFile,
      workflowRun: fixture.workflowRun
    });

    expect(reReviewedRuns[0].status).toBe("reviewing");
    expect(reReviewedRuns[0].trace?.map(entry => entry.id)).toEqual(["attempt:1:usage", "attempt:2:usage"]);
    expect(promptsReceived[1]).toBe("Add cost table");

    // Approve and watch downstream node complete
    const completedRuns = await runner.reviewNodeRun({
      decision: "approve",
      deferModelExecution: false,
      executorAssignments: fixture.executorAssignments,
      nodeRunId: reReviewedRuns[0].id,
      settings: fixture.settings,
      task: fixture.task,
      workflow: fixture.workflow,
      workflowFile: fixture.workflowFile,
      workflowRun: fixture.workflowRun
    });

    expect(completedRuns[0].status).toBe("succeeded");
    expect(completedRuns[1].status).toBe("succeeded");
    expect(events.some((event) => event.type === "workflowRun.succeeded")).toBe(true);
  });

  it("executes parallel fan-out branches and synthesizes once all branches succeed", async () => {
    const fixture = await setupSingleNodeFixture(`
name: "Parallel Collab"
version: "1.1"
nodes:
  - id: parallel-1
    type: parallel-agent
    exit:
      maxRetries: 0
      review: none
  - id: parallel-2
    type: parallel-agent
    exit:
      maxRetries: 0
      review: none
  - id: synthesize
    type: synthesize-agent
    dependsOn:
      - parallel-1
      - parallel-2
    exit:
      maxRetries: 0
      review: none
`);
    const executedNodes: string[] = [];
    const runner = createTaskWorkflowRunner({
      taskNodeExecutor: async ({ node }) => {
        executedNodes.push(node.id);
        return `result:${node.id}`;
      },
      tasks: fixture.tasks,
      workflowRuns: fixture.workflowRuns
    });

    const nodeRuns = await runner.advanceTaskWorkflowRun({
      deferModelExecution: false,
      executorAssignments: fixture.executorAssignments,
      settings: fixture.settings,
      task: fixture.task,
      workflow: fixture.workflow,
      workflowFile: fixture.workflowFile,
      workflowRun: fixture.workflowRun
    });

    expect(executedNodes.slice(0, 2).sort()).toEqual(["parallel-1", "parallel-2"]);
    expect(executedNodes[2]).toBe("synthesize");
    expect(nodeRuns.every((run) => run.status === "succeeded")).toBe(true);
    expect((await fixture.tasks.getTask(fixture.task.id))?.status).toBe(
      "pending_acceptance"
    );
  });
});
