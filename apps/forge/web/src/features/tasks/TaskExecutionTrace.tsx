import type { NodeRun, NodeRunTraceItem, WorkflowRunWithNodes } from "@forge/sdk";
import { ForgeDetails, ForgeSummary, StatusBeacon } from "@forge/ui";

export function readNodeExecutorLabel(
  workflowRun: WorkflowRunWithNodes["workflowRun"],
  nodeRun: NodeRun
): string {
  const assignments = workflowRun.executorAssignments as Record<
    string,
    { executorLabel?: string; localCliPreset?: string | null } | undefined
  >;
  const assigned = assignments?.[nodeRun.nodeId];
  if (assigned?.executorLabel) {
    return assigned.executorLabel.replace(/^Local CLI\s*·\s*/, "");
  }
  return nodeRun.nodeId;
}

export function formatNodeRoleLabel(
  nodeId: string,
  totalNodes: number,
  index: number,
  isZh: boolean
): string {
  if (nodeId === "plan") return isZh ? "只读规划" : "Plan (read only)";
  if (nodeId === "execute") {
    return isZh ? "任务执行" : "Execute";
  }
  if (nodeId === "synthesize") {
    return isZh ? "综合对比与汇总" : "Compare & Synthesize";
  }
  if (nodeId.startsWith("parallel-")) {
    return isZh ? `并行方案 #${index + 1}` : `Proposal #${index + 1}`;
  }
  if (nodeId.startsWith("step-")) {
    if (index === 0) {
      return totalNodes === 2
        ? isZh
          ? "第 1 步 · 执行实现"
          : "Step 1 · Implement"
        : isZh
          ? "第 1 步 · 规划初稿"
          : "Step 1 · Plan & Draft";
    }
    if (index === totalNodes - 1) {
      return isZh
        ? `第 ${index + 1} 步 · 审查完善`
        : `Step ${index + 1} · Review & Refine`;
    }
    return isZh
      ? `第 ${index + 1} 步 · 深化完善`
      : `Step ${index + 1} · Refine`;
  }
  return nodeId;
}

export function formatChatTime(iso: string | null | undefined): string {
  if (!iso) {
    return "";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit"
  });
}

export function formatDuration(
  startedAt: string | null | undefined,
  finishedAt: string | null | undefined,
  nowMs: number | null
): string | null {
  if (!startedAt) {
    return null;
  }
  const start = new Date(startedAt).getTime();
  if (Number.isNaN(start)) {
    return null;
  }
  const end = finishedAt
    ? new Date(finishedAt).getTime()
    : nowMs ?? Date.now();
  if (Number.isNaN(end) || end < start) {
    return null;
  }
  const elapsedMs = end - start;
  if (elapsedMs < 1000) {
    return `${Math.max(100, Math.round(elapsedMs / 100) * 100)}ms`;
  }
  const totalSeconds = elapsedMs / 1000;
  if (totalSeconds < 60) {
    return `${totalSeconds.toFixed(1)}s`;
  }
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = Math.round(totalSeconds % 60);
  return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
}

function getTraceKindLabel(kind: NodeRunTraceItem["kind"], isZh: boolean): string {
  switch (kind) {
    case "command":
      return isZh ? "命令" : "Shell";
    case "file_change":
      return isZh ? "文件" : "File";
    case "reasoning":
      return isZh ? "思考" : "Think";
    case "status":
      return isZh ? "状态" : "Status";
    default:
      return isZh ? "工具" : "Tool";
  }
}

export function traceTitle(item: NodeRunTraceItem, isZh: boolean) {
  if (isZh && item.kind === "reasoning") {
    if (item.title === "Thinking" || item.title === "Reasoning") return "深度思考";
    if (item.title.startsWith("Thinking · ")) return item.title.replace(/^Thinking · /, "深度思考 · ");
  }
  if (item.id.startsWith("checks:")) return (isZh ? "验证通过 " : "Checks passed ") + item.title;
  if (isZh && item.id.startsWith("review:")) return item.title.replace(/^Review failed/, "评审失败").replace(/^Review/, "只读评审");
  if (isZh && item.id.startsWith("routing:") && (item.title.includes(" · Handoff · ") || item.title.startsWith("Plan · "))) {
    return item.title.replace(/^Plan · /, "规划 · ").replace(/^Execute task with /, "实现 · ")
      .replace(" · Handoff · ", " · ").replace(" · Read only", " · 只读");
  }
  if (!isZh || !item.id.startsWith("routing:")) return item.title;
  const categories: Record<string, string> = { simple: "简单任务", standard: "常规任务", complex: "复杂任务" };
  const goals: Record<string, string> = { balanced: "均衡", cost: "节省用量", quality: "质量优先", speed: "速度优先" };
  const tiers: Record<string, string> = { fast: "轻量", standard: "标准", powerful: "强力" };
  const match = /^Execute task with (.+?) · (simple|standard|complex) \/ (balanced|cost|quality|speed) · (.+?) · (fast|standard|powerful)$/.exec(item.title);
  if (!match) return item.title;
  const model = match[4]!.replace(/^Local CLI · /, "");
  return [model, categories[match[2]!], goals[match[3]!], tiers[match[5]!] + "档"].join(" · ");
}

export function ExecutionTraceSection({
  trace,
  isRunning,
  isZh
}: {
  trace: NodeRunTraceItem[];
  isRunning: boolean;
  isZh: boolean;
}) {
  if (!trace || trace.length === 0) {
    return null;
  }
  const activeStep = [...trace].reverse().find((item) => item.status === "running");
  const failedCount = trace.filter((item) => item.status === "failed").length;
  const reasoningCount = trace.filter((item) => item.kind === "reasoning").length;
  const executed = trace.length === 1 ? "1 step executed" : `${trace.length} steps executed`;

  const summaryText = activeStep
    ? activeStep.kind === "reasoning"
      ? isZh
        ? `正在思考：${traceTitle(activeStep, isZh)}（第 ${trace.length} 步）`
        : `Thinking: ${traceTitle(activeStep, isZh)} (step ${trace.length})`
      : isZh
        ? `正在执行：${traceTitle(activeStep, isZh)}（第 ${trace.length} 步）`
        : `Running: ${traceTitle(activeStep, isZh)} (step ${trace.length})`
    : failedCount > 0
      ? isZh
        ? `已执行 ${trace.length} 个步骤（${failedCount} 项失败）`
        : `${executed} (${failedCount} failed)`
      : reasoningCount > 0
        ? isZh
          ? `已执行 ${trace.length} 个步骤（含 ${reasoningCount} 段思考）`
          : `${executed} (${reasoningCount} thinking)`
        : isZh
          ? `已执行 ${trace.length} 个步骤`
          : executed;

  return (
    <ForgeDetails
      className={`codex-trace-box${isRunning ? " is-running" : ""}`}
      data-testid="node-execution-trace"
      open={isRunning || failedCount > 0}
    >
      <ForgeSummary className="codex-trace-summary">
        <StatusBeacon
          pulse={Boolean(activeStep)}
          size="sm"
          tone={activeStep ? "info" : failedCount > 0 ? "danger" : "success"}
        />
        <span className="codex-trace-summary-text">{summaryText}</span>
      </ForgeSummary>
      <ul className="codex-trace-list">
        {trace.map((item) => {
          const isReasoning = item.kind === "reasoning";
          const displayTitle = traceTitle(item, isZh);
          const trimmedOutput = item.output?.trim() ?? "";
          const showInlineReasoning = isReasoning && Boolean(trimmedOutput) && trimmedOutput !== item.title.trim();
          return (
            <li
              className={`codex-trace-item status-${item.status}${isReasoning ? " is-reasoning" : ""}`}
              key={item.id}
            >
              <div className="codex-trace-item-head">
                <span className={`codex-trace-kind kind-${item.kind}`}>
                  {getTraceKindLabel(item.kind, isZh)}
                </span>
                <span className="codex-trace-title">{displayTitle}</span>
                <span className={`codex-trace-state status-${item.status}`}>
                  {item.status === "running"
                    ? isZh
                      ? "执行中"
                      : "Running"
                    : item.status === "failed"
                      ? isZh
                        ? "失败"
                        : "Failed"
                      : isZh
                        ? "完成"
                        : "Done"}
                </span>
              </div>
              {showInlineReasoning ? (
                <div className="codex-trace-reasoning-body" data-testid="trace-reasoning-body">
                  {trimmedOutput}
                </div>
              ) : !isReasoning && trimmedOutput ? (
                <ForgeDetails className="codex-trace-output-details">
                  <ForgeSummary>{isZh ? "查看输出" : "Output"}</ForgeSummary>
                  <pre>{item.output}</pre>
                </ForgeDetails>
              ) : null}
            </li>
          );
        })}
      </ul>
    </ForgeDetails>
  );
}
