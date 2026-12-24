import type { NodeRunTraceItem, WorkflowRunRepository } from "@forge/db";
import type {
  NodeExecutionProgress,
  TaskWorkflowNodeExecutor,
  TaskWorkflowNodeExecutorInput
} from "../orchestration/task-workflow-runner.js";

export async function executeNodeAttempt(
  execute: TaskWorkflowNodeExecutor,
  workflowRuns: WorkflowRunRepository,
  input: TaskWorkflowNodeExecutorInput & { signal: AbortSignal; timeoutMs: number }
) {
  const controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, input.signal]);
  let latestTrace: NodeRunTraceItem[] = [];
  let latestSessionId = input.nodeRun.sessionId ?? null;
  let pending: NodeExecutionProgress | undefined;
  let flushTimer: ReturnType<typeof setTimeout> | undefined;
  let lastFlushAt = 0;
  let traceSignature = "";
  let writes = Promise.resolve();
  let closed = false;

  function flush() {
    clearTimeout(flushTimer);
    flushTimer = undefined;
    const progress = pending;
    pending = undefined;
    if (!progress || signal.aborted || closed) return;
    lastFlushAt = Date.now();
    writes = writes.then(async () => {
      if (signal.aborted || closed) return;
      await workflowRuns.updateNodeRunStatus({
        ...progress,
        id: input.nodeRun.id,
        status: "running"
      });
    }).catch(() => {
      // Transient progress failures must not interrupt execution.
    });
  }

  function onProgress(progress: NodeExecutionProgress) {
    if (closed || signal.aborted) return;
    if (progress.trace) latestTrace = progress.trace;
    if (progress.sessionId) latestSessionId = progress.sessionId;
    pending = {
      output: progress.output ?? pending?.output,
      sessionId: progress.sessionId ?? pending?.sessionId,
      trace: progress.trace ? [...(input.nodeRun.trace ?? []), ...progress.trace] : pending?.trace
    };
    const signature = (progress.trace ?? [])
      .map((item) => `${item.id}:${item.status}:${item.title}`)
      .join("|");
    const elapsed = Date.now() - lastFlushAt;
    if (signature !== traceSignature || elapsed >= 180) {
      flush();
    } else if (!flushTimer) {
      flushTimer = setTimeout(flush, 180 - elapsed);
      flushTimer.unref?.();
    }
    traceSignature = signature;
  }

  const timer = input.timeoutMs > 0 ? setTimeout(() => {
    controller.abort(new Error(
      `Workflow Node "${input.node.id}" timed out after ${input.timeoutMs / 1000}s`
    ));
  }, input.timeoutMs) : undefined;
  timer?.unref?.();
  let rejectAbort: (reason: unknown) => void;
  const aborted = new Promise<never>((_, reject) => { rejectAbort = reject; });
  const onAbort = () => rejectAbort(signal.reason);
  try {
    signal.throwIfAborted();
    signal.addEventListener("abort", onAbort, { once: true });
    const result = await Promise.race([
      aborted,
      execute({ ...input, onProgress, signal })
    ]);
    if (typeof result !== "string") {
      if (result.trace) latestTrace = result.trace;
      if (result.sessionId !== undefined) latestSessionId = result.sessionId;
    }
    return {
      output: typeof result === "string" ? result : result.output,
      latestTrace,
      latestSessionId,
      executionError: null
    };
  } catch (error) {
    return {
      output: "",
      latestTrace,
      latestSessionId,
      executionError: error instanceof Error ? error.message : String(error)
    };
  } finally {
    closed = true;
    clearTimeout(timer);
    clearTimeout(flushTimer);
    signal.removeEventListener("abort", onAbort);
    await writes;
  }
}
