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
  let lastContentSignature = "";
  let inFlight: Promise<void> | null = null;
  let closed = false;

  const TRACE_COALESCE_MS = 40;
  const STREAM_THROTTLE_MS = 250;

  function scheduleFlush(delayMs: number) {
    if (delayMs <= 0) {
      flush();
      return;
    }
    if (flushTimer) return;
    flushTimer = setTimeout(flush, delayMs);
    flushTimer.unref?.();
  }

  function flush() {
    clearTimeout(flushTimer);
    flushTimer = undefined;
    if (inFlight || !pending || signal.aborted || closed) return;
    const progress = pending;
    pending = undefined;
    lastFlushAt = Date.now();
    inFlight = workflowRuns
      .updateNodeRunStatus({
        ...progress,
        id: input.nodeRun.id,
        status: "running"
      })
      .then(() => undefined)
      .catch(() => {
        // Transient progress failures must not interrupt execution.
      })
      .finally(() => {
        inFlight = null;
        if (pending && !signal.aborted && !closed) {
          const remaining = Math.max(0, STREAM_THROTTLE_MS - (Date.now() - lastFlushAt));
          scheduleFlush(remaining);
        }
      });
  }

  function onProgress(progress: NodeExecutionProgress) {
    if (closed || signal.aborted) return;
    if (progress.trace) latestTrace = progress.trace;
    if (progress.sessionId) latestSessionId = progress.sessionId;
    const mergedTrace = progress.trace
      ? [...(input.nodeRun.trace ?? []), ...progress.trace]
      : pending?.trace;
    const mergedOutput = progress.output ?? pending?.output;
    const mergedSessionId = progress.sessionId ?? pending?.sessionId;
    const contentSignature = `${mergedSessionId ?? ""}:${mergedOutput?.length ?? 0}:${(mergedTrace ?? [])
      .map((item) => `${item.id}:${item.status}:${item.title}:${item.output?.length ?? 0}`)
      .join("|")}`;
    if (contentSignature === lastContentSignature) return;
    lastContentSignature = contentSignature;

    pending = {
      output: mergedOutput,
      sessionId: mergedSessionId,
      trace: mergedTrace
    };
    const signature = (progress.trace ?? [])
      .map((item) => `${item.id}:${item.status}:${item.title}`)
      .join("|");
    const structureChanged = signature !== traceSignature;
    traceSignature = signature;
    const elapsed = Date.now() - lastFlushAt;
    if (structureChanged) {
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = undefined;
      }
      scheduleFlush(elapsed >= TRACE_COALESCE_MS ? 0 : TRACE_COALESCE_MS - elapsed);
    } else if (elapsed >= STREAM_THROTTLE_MS) {
      flush();
    } else {
      scheduleFlush(STREAM_THROTTLE_MS - elapsed);
    }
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
    await inFlight;
  }
}
