import type { Task } from "@forge/sdk";
import type { ExecutorProtocolKind } from "@forge/ui";

export function getStatusTone(
  status: string
): "neutral" | "success" | "info" | "warning" | "danger" {
  if (status === "completed" || status === "succeeded") return "success";
  if (status === "running") return "info";
  if (status === "pending_acceptance" || status === "reviewing") return "warning";
  if (status === "failed" || status === "blocked") return "danger";
  return "neutral";
}

export function getStatusText(status: string, isZh: boolean): string {
  if (status === "pending_acceptance") return isZh ? "待确认" : "Awaiting confirmation";
  if (!isZh) return status.replaceAll("_", " ");
  switch (status) {
    case "idle":
      return "未开始";
    case "waiting":
      return "等待中";
    case "reviewing":
      return "待评审";
    case "todo":
    case "init":
    case "queued":
      return "待执行";
    case "running":
      return "执行中";
    case "completed":
    case "succeeded":
      return "已完成";
    case "failed":
      return "失败";
    case "blocked":
      return "阻塞";
    case "cancelled":
      return "已中止";
    case "skipped":
      return "已跳过";
    default:
      return status;
  }
}

export function getTaskProtocolKind(task: Task): ExecutorProtocolKind {
  if ((task.collaborators?.length ?? 1) > 1 && task.collaborationMode !== "single") {
    return task.collaborationMode === "parallel" || task.collaborationMode === "development" ? "parallel" : "handoff";
  }
  return task.executorType === "local-cli" ? "local-cli" : "model-api";
}

export function renderTaskModelSummary(task: Task): string {
  if (task.collaborators && task.collaborators.length > 1) {
    const joiner = task.collaborationMode === "smart" ? " · " : task.collaborationMode === "sequential" ? " → " : " ∥ ";
    return task.collaborators.map((c) => c.model || c.label).join(joiner);
  }
  return task.executorLabel.replace(/^(Local CLI|Model API)\s*·\s*/, "");
}
