import { useState } from "react";
import { createPortal } from "react-dom";
import {
  excerptVerificationLog,
  parseTaskImages,
  taskWorkspaceAction,
  type RunDirectTaskRequest,
  type Task,
  type TaskWorkspaceResult,
  type WorkflowRunWithNodes
} from "@forge/sdk";
import {
  DiagnosticCallout,
  ExecutionReceipt,
  ForgeButton,
  ForgeDetails,
  ForgeDialog,
  ForgeHint,
  ForgeInput,
  ForgeSummary,
  SegmentedControl,
  StatusBadge,
  type ReceiptMetric,
  type StatusBadgeTone
} from "@forge/ui";
import { userError } from "../../shared/user-error";
import { getMessages } from "../../i18n";
import { formatNodeRoleLabel, traceTitle } from "./TaskExecutionTrace";
import { WorkspaceIcon } from "../../shared/components/WorkspaceIcon";
import {
  getMergeButtonLabel,
  MergeProgressBanner,
  type MergeProgressState
} from "../../shared/components/MergeProgressBanner";

type Props = {
  projectShortId?: string;
  parentNumber?: number;
  task: Task;
  run: WorkflowRunWithNodes | null;
  isZh: boolean;
  onUpdate: (task: Task) => void;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onFork: (task: Task) => void;
  onContinue: (feedback: string, transition?: RunDirectTaskRequest) => void;
  onResume: (task: Task, runId: string, nodeId: string) => Promise<void>;
  onConsume: () => void;
};

export function reviewLayout(task: Task, run: WorkflowRunWithNodes | null) {
  const execution = task.execution;
  if (
    !run || run.workflowRun.status !== "succeeded" ||
    (task.status !== "pending_acceptance" && task.status !== "completed") ||
    execution?.workspace || execution?.pending?.length || execution?.parentId ||
    execution?.preview || execution?.checks?.length || task.verifyCommands?.length ||
    run.nodeRuns.some(node => node.status !== "succeeded" || node.verificationOutput ||
      node.trace?.some(item => item.kind === "command" && item.status === "running"))
  ) return "full";

  return execution?.strategy === "quick" && run.nodeRuns.length === 1 ? "inline" : "row";
}

function formatFailureLogsForRepair(
  rawVerification: string | null | undefined,
  checks: Task["execution"] extends infer E ? (E extends { checks?: infer C } ? C : undefined) : undefined
) {
  const sections: string[] = [];
  if (rawVerification) {
    try {
      const parsed = JSON.parse(rawVerification) as {
        verifyCommands?: Array<{ command: string; exitCode?: number; passed: boolean; stdout?: string; stderr?: string }>;
        evaluation?: { passed: boolean; summary?: string; feedback?: string; failedCriteria?: string[] } | null;
      };
      for (const cmd of parsed.verifyCommands ?? []) {
        if (cmd.passed) continue;
        sections.push(`Command: ${cmd.command}${cmd.exitCode !== undefined ? ` (exitCode=${cmd.exitCode})` : ""}`);
        if (cmd.stderr?.trim()) sections.push(excerptVerificationLog(cmd.stderr, 2400));
        if (cmd.stdout?.trim()) sections.push(excerptVerificationLog(cmd.stdout, 2400));
      }
      if (parsed.evaluation && !parsed.evaluation.passed) {
        if (parsed.evaluation.summary) sections.push(parsed.evaluation.summary);
        if (parsed.evaluation.failedCriteria?.length) sections.push(parsed.evaluation.failedCriteria.join("\n"));
        if (parsed.evaluation.feedback) sections.push(parsed.evaluation.feedback);
      }
    } catch {
      sections.push(excerptVerificationLog(rawVerification, 4000));
    }
  }
  for (const check of checks ?? []) {
    if (check.passed) continue;
    sections.push(`Check: ${check.command}`);
    if (check.stderr?.trim()) sections.push(excerptVerificationLog(check.stderr, 2400));
    if (check.stdout?.trim()) sections.push(excerptVerificationLog(check.stdout, 2400));
  }
  return sections.join("\n");
}
function verificationSummary(raw: string) {
  try {
    const data = JSON.parse(raw);
    return [
      ...(data.verifyCommands ?? []).map(
        (r: { passed: boolean; command: string }) =>
          (r.passed ? "✓ " : "✕ ") + r.command
      ),
      data.evaluation &&
        (data.evaluation.passed ? "✓ " : "✕ ") + data.evaluation.summary
    ]
      .filter(Boolean)
      .join("\n");
  } catch {
    return raw;
  }
}

function getReceiptTone(status: string): StatusBadgeTone {
  if (status === "completed" || status === "succeeded") return "success";
  if (status === "running") return "info";
  if (status === "pending_acceptance" || status === "reviewing") return "warning";
  if (status === "failed" || status === "blocked") return "danger";
  return "neutral";
}

export function TaskReview({
  projectShortId,
  parentNumber,
  task,
  run,
  isZh,
  onUpdate,
  busy,
  setBusy,
  onContinue,
  onResume,
  onConsume,
  onFork
}: Props) {
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [patch, setPatch] = useState<TaskWorkspaceResult>();
  const [mergeProgress, setMergeProgress] = useState<MergeProgressState | null>(null);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState<{
    action: "fork" | "restore" | "discard" | "resume";
    commit?: string;
  }>();
  const [goal, setGoal] = useState("");

  const preview = task.execution?.preview;
  const points = task.execution?.checkpoints ?? [];
  const trace = run?.nodeRuns.flatMap((n) => n.trace ?? []) ?? [];
  const elapsed = run
    ? Math.max(
        0,
        Date.parse(run.workflowRun.updatedAt) -
          Date.parse(run.workflowRun.createdAt)
      )
    : 0;
  const checks = task.execution?.checks;
  const ws = task.execution?.workspace;
  const pending = task.execution?.pending ?? [];
  const failed = run?.nodeRuns.find(
    (n) => n.status === "failed" || n.status === "blocked"
  );
  const running = task.status === "running";
  const canApply =
    !pending.length &&
    (task.status === "completed" || task.status === "pending_acceptance");
  const zh = (cn: string, en: string) => (isZh ? cn : en);

  if (!pending.length && !ws && !failed && !task.verifyCommands?.length && !run) {
    return null;
  }

  async function act(
    action: Parameters<typeof taskWorkspaceAction>[1],
    commit?: string,
    title?: string
  ) {
    setBusy(true);
    setError("");
    try {
      let revision = patch?.revision;
      if (action === "discard" && !revision) {
        const latest = await taskWorkspaceAction(task.id, "diff");
        revision = latest.revision;
      }
      const result = await taskWorkspaceAction(
        task.id,
        action,
        revision,
        "",
        commit,
        title
      );
      if (action === "fork") {
        onFork(result.task);
        return;
      }
      if (action === "diff") setPatch(result);
      else if (action === "rebase") {
        setPatch(result.diff !== undefined ? result : undefined);
        onUpdate(result.task);
        if (result.conflicts?.length) {
          const files = result.conflicts.join(", ");
          setError(taskViews.rebaseConflicts(files));
        }
      } else {
        setPatch(undefined);
        onUpdate(result.task);
      }
    } catch (e) {
      setError(userError(e, isZh ? "zh" : "en"));
    } finally {
      setBusy(false);
    }
  }

  async function syncAndResolveWithAi(applyAfterCleanRebase = false, startedAt = Date.now()) {
    setBusy(true);
    setMergeProgress({ phase: "rebasing", startedAt, completeAfter: false });
    setError("");
    try {
      const result = await taskWorkspaceAction(task.id, "rebase");
      onUpdate(result.task);
      if (result.conflicts?.length) {
        const files = result.conflicts.join(", ");
        setMergeProgress({
          phase: "resolving",
          startedAt,
          completeAfter: false,
          conflictFiles: result.conflicts
        });
        setPatch(undefined);
        onContinue(
          zh(
            `已将项目目录最新改动同步到独立工作树，以下文件存在 Git 合并冲突标记（<<<<<<< / ======= / >>>>>>>）：${files}。请保留双方有效改动解决冲突，并运行验证命令确认通过。`,
            `Synced latest project changes into the isolated worktree. Resolve Git conflict markers (<<<<<<< / ======= / >>>>>>>) in ${files} while preserving both sides' intended changes, then run checks to verify.`
          ),
          applyAfterCleanRebase ? { autoApplyAfterRun: { complete: false } } : undefined
        );
        return;
      }
      if (result.results?.some(r => !r.passed)) {
        setPatch(undefined);
        onContinue(
          [
            zh(
              "已将项目目录最新改动合并到独立工作树，但合并后验证未通过。请根据以下检查输出修复兼容性问题并重新验证：",
              "Merged latest project changes into the isolated worktree, but post-merge checks failed. Fix compatibility issues using the check output below and re-verify:"
            ),
            formatFailureLogsForRepair(undefined, result.results)
          ].filter(Boolean).join("\n"),
          applyAfterCleanRebase ? { autoApplyAfterRun: { complete: false } } : undefined
        );
        return;
      }
      if (applyAfterCleanRebase) {
        setMergeProgress({ phase: "reapplying", startedAt, completeAfter: false });
        const applied = await taskWorkspaceAction(task.id, "apply", result.revision);
        setPatch(undefined);
        onUpdate(applied.task);
        return;
      }
      setPatch(result.diff !== undefined ? result : undefined);
    } catch (e) {
      setError(userError(e, isZh ? "zh" : "en"));
    } finally {
      setMergeProgress(null);
      setBusy(false);
    }
  }

  async function applyDirectly() {
    const startedAt = Date.now();
    setBusy(true);
    setMergeProgress({ phase: "applying", startedAt, completeAfter: false });
    setError("");
    try {
      const result = await taskWorkspaceAction(task.id, "apply");
      setPatch(undefined);
      onUpdate(result.task);
    } catch (e) {
      const rawMessage = e instanceof Error ? e.message : typeof e === "string" ? e : "";
      const text = userError(e, isZh ? "zh" : "en");
      if (/冲突|conflict/i.test(rawMessage) || /冲突|conflict/i.test(text)) {
        await syncAndResolveWithAi(true, startedAt);
        return;
      }
      setError(text);
    } finally {
      setMergeProgress(null);
      setBusy(false);
    }
  }
  const strategyLabel = task.execution
    ? {
        quick: zh("快速执行", "Quick"),
        plan: zh("仅制定计划", "Plan only"),
        analysis: zh("只读分析", "Analysis"),
        loop: zh("执行并验证", "Build & verify"),
        pair: zh("双模型执行与评审", "Paired review")
      }[task.execution.strategy]
    : undefined;

  const { receiptHints: hints, taskHints, taskViews, workspace } = getMessages(isZh ? "zh" : "en");
  const metrics: ReceiptMetric[] = [];
  const inProject = !ws && task.execution?.directory && !task.execution.isolated;
  if (run?.workflowRun.status === "succeeded") {
    metrics.push({ label: zh("执行结果", "Run result"), value: zh("执行成功", "Succeeded") });
  }
  if (inProject) {
    metrics.push({ label: zh("执行位置", "Location"), value: zh("项目目录", "Project directory") });
  }
  if (run) {
    const cleanExecutor = task.executorLabel.replace(
      /^(Local CLI|Model API)\s*·\s*/,
      ""
    );
    metrics.push({
      label: zh("执行方式", "Execution method"),
      hint: hints.executor,
      value: cleanExecutor
    });
    metrics.push({
      label: zh("耗时", "Elapsed"),
      hint: hints.elapsed,
      mono: true,
      value: running
        ? zh("运行中", "Running")
        : `${(elapsed / 1000).toFixed(1)}s`
    });
    const retries = run.nodeRuns.reduce(
      (count, n) => count + Math.max(0, (n.attemptCount ?? 1) - 1),
      0
    );
    if (retries > 0) metrics.push({
      label: zh("重试", "Retries"),
      hint: hints.retries,
      mono: true,
      value: retries
    });
    const usage = trace.flatMap(item => item.usage ? [item.usage.total] : []);
    if (usage.length) {
      const budget = task.collaborators?.[0]?.tokenBudget;
      metrics.push({
        label: zh("已上报 Token", "Reported tokens"),
        hint: hints.total,
        mono: true,
        value: usage.reduce((sum, count) => sum + count, 0).toLocaleString() +
          (budget ? " / " + budget.toLocaleString() : "")
      });
    }
    for (const usageItem of trace.filter((t) => t.id === "usage" && !t.usage)) {
      const usageHints = [];
      if (/[↑↓]/.test(usageItem.title)) usageHints.push(hints.usage);
      if (usageItem.title.includes("$")) usageHints.push(hints.cost);
      metrics.push({
        label: zh("用量", "Usage"),
        hint: usageHints.join(" ") || hints.total,
        mono: true,
        value: usageItem.title
      });
    }
    if (trace.some((t) => t.id === "resumed")) {
      metrics.push({
        label: zh("会话", "Session"),
        hint: hints.session,
        value: zh("已复用", "Resumed")
      });
    }
  }

  const runningCommands = trace.filter(
    (t) => t.kind === "command" && t.status === "running"
  );
  const verificationBlocks = !running
    ? (run?.nodeRuns
        .map((n) =>
          n.verificationOutput
            ? { id: n.id, text: verificationSummary(n.verificationOutput) }
            : null
        )
        .filter((x): x is { id: string; text: string } => Boolean(x)) ?? [])
    : [];

  // Avoid repeating identical nodeRun.errorMessage already rendered in the chat turn above;
  // only surface reviewFeedback / blocked reason when distinct from errorMessage.
  const distinctReviewNote =
    !running &&
    failed &&
    !failed.errorMessage &&
    failed.reviewFeedback?.trim()
      ? `${
          failed.status === "blocked"
            ? zh("已阻塞", "Blocked")
            : zh("未通过评审", "Review failed")
        } · ${failed.nodeId}\n${failed.reviewFeedback.trim()}`
      : "";

  const showFixWithLogs =
    !running && task.mode === "direct" && task.status === "failed";
  const canResume = showFixWithLogs && !pending.length && run?.workflowRun.hasDirectPlan &&
    run.workflowRun.status === "failed" && failed;
  const timedOut = /^(Workflow Node|Local CLI) ".+" timed out after /.test(failed?.errorMessage ?? "");
  const showVerifyAgain =
    !running && Boolean(task.verifyCommands?.length && task.execution);
  const showWorktreeActions = !running && Boolean(ws);
  const hasFooterActions =
    showFixWithLogs || showVerifyAgain || showWorktreeActions;

  const showRouting = run && (trace.some(item => /^(routing|review):/.test(item.id) || item.usage) ||
    task.collaborationMode === "smart" || task.collaborationMode === "development");
  const routing = showRouting && run.nodeRuns.map((node, index) => {
    const rows = (node.trace ?? []).filter(item => /^(routing|review|repair|checks):/.test(item.id) || item.usage);
    const attempts = new Set(rows.flatMap(item => item.usage && item.id.startsWith("attempt:") ? [item.id.split(":")[1]] : []));
    return <div key={node.id}>
      <strong>{formatNodeRoleLabel(node.nodeId, run.nodeRuns.length, index, isZh)}</strong>
      {node.startedAt && node.finishedAt &&
        " · " + ((Date.parse(node.finishedAt) - Date.parse(node.startedAt)) / 1000).toFixed(1) + "s"}
      {rows.map((item, index) => <p key={index}>
        {/^(review|checks):/.test(item.id) && (item.status === "succeeded" ? "✓ " : "✕ ")}
        {traceTitle(item, isZh)}{item.usage?.model && !item.title.includes(item.usage.model) && " · " + item.usage.model}
        {item.usage && !/tokens?/i.test(item.title) && " · " + item.usage.total.toLocaleString() + " tokens"}
        {item.usage?.costUsd != null && !item.title.includes("$") && " · $" + item.usage.costUsd}
        {item.id.startsWith("review:") && !item.usage && zh(" · 用量未知", " · Usage unknown")}
        {item.detail && " · " + item.detail}
      </p>)}
      {!rows.some(item => item.usage) ? <p>{zh("Token 用量未知", "Token usage unknown")}</p>
        : attempts.size < (node.attemptCount ?? 0) && <p>{zh("部分执行用量未知", "Some attempts have no reported usage")}</p>}
    </div>;
  });
  const routingLabel = zh("模型分配与用量", "Model routing and usage");
  if (reviewLayout(task, run) !== "full") {
    return (
      <ForgeDetails className="task-run-details">
        <ForgeSummary>
          <WorkspaceIcon name={task.execution?.strategy ?? "workflow"} />
          {inProject && <span>{zh("项目目录", "Project directory")} · </span>}
          {strategyLabel && <span>{strategyLabel} · </span>}
          {taskViews.runDetails}
        </ForgeSummary>
        <div className="task-run-details__body">
          {metrics.map((metric, index) => (
            <ForgeHint key={index} hint={metric.hint}>
              {metric.label} <strong>{metric.value}</strong>
            </ForgeHint>
          ))}
          {routing && <><strong>{routingLabel}</strong>{routing}</>}
        </div>
      </ForgeDetails>
    );
  }

  const hasBodyContent = Boolean(
    showRouting ||
    runningCommands.length > 0 ||
      task.execution?.parentId ||
      pending.length > 0 ||
      (!running && ws) ||
      (!running && !checks?.length && verificationBlocks.length > 0) ||
      (!running && checks?.length) ||
      distinctReviewNote ||
      (!running && preview) ||
      (!running && ws && points.length > 0) ||
      (!running && ws && patch) ||
      error
  );

  const receipt = (
    <ExecutionReceipt
      actions={
        hasFooterActions ? (
          <>
            {canResume && (
              <ForgeButton size="sm" variant="ember" disabled={busy} aria-haspopup="dialog"
                data-forge-hint={taskHints.resumeStep}
                onClick={() => setConfirmation({ action: "resume" })}>
                {taskViews.resumeStep}
              </ForgeButton>
            )}
            {showFixWithLogs ? (
              <ForgeButton
                data-forge-hint={canResume || timedOut ? taskHints.retryTimeout : taskHints.fix}
                disabled={busy}
                onClick={() =>
                  onContinue(
                    excerptVerificationLog(
                      [
                        timedOut ? zh(
                          "上次执行超时。先检查现有改动和已完成的步骤，只继续未完成的工作并验证。不要重复有副作用的操作。",
                          "The last run timed out. Inspect existing changes and completed steps. Finish and verify only the remaining work. Do not repeat side effects."
                        ) : zh(
                          "请根据以下失败记录修复并重新验证",
                          "Fix and verify using this failure record"
                        ),
                        failed?.errorMessage,
                        failed?.reviewFeedback,
                        formatFailureLogsForRepair(failed?.verificationOutput, checks)
                      ]
                        .filter(Boolean)
                        .join("\n"),
                      16000
                    )
                  )
                }
                size="sm"
                variant={canResume ? "secondary" : "ember"}
              >
                {canResume ? taskViews.restartSteps : timedOut ? taskViews.retryTimeout : zh("根据日志修复", "Fix with logs")}
              </ForgeButton>
            ) : null}
            {showWorktreeActions &&
            !ws?.applied &&
            canApply ? (
              <ForgeButton
                className={mergeProgress ? "forge-merge-btn is-merging" : undefined}
                disabled={busy}
                aria-busy={Boolean(mergeProgress) || undefined}
                leadingIcon={mergeProgress ? <span className="forge-merge-btn-spinner" aria-hidden="true" /> : undefined}
                data-forge-hint={taskHints.apply}
                onClick={() => void applyDirectly()}
                size="sm"
                variant={task.status === "pending_acceptance" ? "secondary" : "ember"}
              >
                {mergeProgress
                  ? getMergeButtonLabel(mergeProgress.phase, isZh)
                  : zh("应用到项目", "Apply to project")}
              </ForgeButton>
            ) : null}
            {showVerifyAgain ? (
              <ForgeButton
                disabled={busy}
                data-forge-hint={taskHints.recheck} onClick={() => void act("verify")}
                size="sm"
                variant="secondary"
              >
                {zh("重新验证", "Verify again")}
              </ForgeButton>
            ) : null}
            {showWorktreeActions ? (
              <>
                <ForgeButton
                  disabled={busy}
                  data-forge-hint={taskHints.diff} onClick={() => void act("diff")}
                  size="sm"
                  variant="secondary"
                >
                  {zh("查看文件改动", "View file changes")}
                </ForgeButton>
                {!ws?.applied && !["analysis", "plan"].includes(task.execution?.strategy ?? "") ? (
                  <ForgeButton
                    disabled={busy}
                    data-forge-hint={taskHints.rebase}
                    onClick={() => void act("rebase")}
                    size="sm"
                    variant="secondary"
                  >
                    {taskViews.rebase}
                  </ForgeButton>
                ) : null}
                <ForgeButton
                  disabled={busy}
                  data-forge-hint={taskHints.fork} leadingIcon={<WorkspaceIcon name="fork" />}
                  onClick={() => {
                    setGoal(task.title + zh(" · 副本", " · Copy"));
                    setConfirmation({ action: "fork" });
                  }}
                  size="sm"
                  variant="secondary"
                >
                  {zh("从这里新建任务", "Start a new task here")}
                </ForgeButton>
              </>
            ) : null}
            {showWorktreeActions ? (
              <ForgeButton
                disabled={busy}
                data-forge-hint={taskHints.discard} onClick={() => setConfirmation({ action: "discard" })}
                size="sm"
                variant="danger"
              >
                {zh("删除独立目录", "Delete isolated directory")}
              </ForgeButton>
            ) : null}
          </>
        ) : undefined
      }
      aria-label={zh("执行与确认", "Execution and confirmation")}
      className="task-review"
      eyebrow={zh("执行摘要", "Run summary")}
      metrics={metrics}
      running={running}
      strategyLabel={strategyLabel}
      strategyHint={task.execution && workspace.strategyHints[task.execution.strategy]}
      tone={getReceiptTone(task.status)}
    >
      {hasBodyContent ? (
        <>
          {showRouting && <ForgeDetails className="agent-team">
            <ForgeSummary>{routingLabel}</ForgeSummary>
            {routing}
          </ForgeDetails>}
          {runningCommands.length > 0 ? (
            <div className="forge-receipt__live-cmds">
              {runningCommands.map((cmd) => (
                <code key={cmd.id}>{cmd.title}</code>
              ))}
            </div>
          ) : null}

          {task.execution?.parentId ? (
            <p className="forge-receipt__lineage">
              <WorkspaceIcon name="fork" />
              <span>{zh("来源任务", "Original task")}</span>
              <a
                href={`/tasks?project=${projectShortId ?? task.projectId}&task=${parentNumber ?? task.execution.parentId}`}
              >
                {parentNumber ?? task.execution.parentId.slice(0, 12)}
              </a>
            </p>
          ) : null}

          {pending.length > 0 ? (
            <div className="forge-receipt__queue">
              <div className="forge-receipt__queue-head">
                <strong>
                  {zh("待追加指令", "Queued instructions")} · {pending.length}
                </strong>
                <div className="forge-receipt__queue-actions">
                  {!running ? (
                    <ForgeButton
                      onClick={onConsume}
                      size="xs"
                      variant="ember"
                    >
                      {zh("继续执行", "Resume queue")}
                    </ForgeButton>
                  ) : null}
                  <ForgeButton
                    disabled={busy}
                    onClick={() => void act("clear")}
                    size="xs"
                    variant="secondary"
                  >
                    {zh("清空指令", "Clear queue")}
                  </ForgeButton>
                </div>
              </div>
              <pre>{pending.map(message => {
                const { text, ids } = parseTaskImages(message);
                return ids.length ? text + " · " + zh("附图", "Images") + " × " + ids.length : text;
              }).join("\n")}</pre>
            </div>
          ) : null}

          {!running ? (
            <>
              {ws ? (
                <div className="forge-receipt__worktree">
                  <span className="forge-receipt__worktree-label">
                    {zh("独立目录", "Isolated directory")}
                  </span>
                  <code>{ws.base.slice(0, 8)}</code>
                  <span className="forge-receipt__worktree-path">{ws.path}</span>
                  <StatusBadge tone={ws.applied ? "success" : "warning"}>
                    {ws.applied ? taskViews.applied : patch && !patch.diff ? zh("没有变更", "No changes") : taskViews.unapplied}
                  </StatusBadge>
                </div>
              ) : null}

              {!checks?.length &&
                verificationBlocks.map((block) => (
                  <pre key={block.id}>{block.text}</pre>
                ))}

              {checks && checks.length > 0 ? (
                <div className="forge-receipt__checks">
                  {checks.map((r, i) => (
                    <ForgeDetails
                      className={`forge-receipt__check ${
                        r.passed ? "is-pass" : "is-fail"
                      }`}
                      key={i}
                    >
                      <ForgeSummary>
                        <span className="forge-receipt__check-mark">
                          {r.passed ? "✓" : "✕"}
                        </span>
                        <code>{r.command}</code>
                      </ForgeSummary>
                      <pre>
                        {r.stdout}
                        {r.stdout && r.stderr ? "\n" : ""}
                        {r.stderr}
                      </pre>
                    </ForgeDetails>
                  ))}
                </div>
              ) : null}

              {distinctReviewNote ? (
                <DiagnosticCallout
                  message={distinctReviewNote}
                  title={zh("评审与阻塞反馈", "Review & Gate Feedback")}
                  tone={failed?.status === "blocked" ? "warning" : "danger"}
                />
              ) : null}

              {preview ? (
                <div className="task-preview">
                  <div className="preview-toolbar">
                    <SegmentedControl
                      aria-label={zh("预览设备", "Preview device")}
                      onChange={(nextDevice) => setDevice(nextDevice)}
                      options={[
                        { label: zh("桌面", "Desktop"), value: "desktop" as const },
                        { label: zh("手机", "Mobile"), value: "mobile" as const }
                      ]}
                      size="sm"
                      value={device}
                    />
                    <a
                      href={task.execution?.previewUrl}
                      rel="noreferrer"
                      target="_blank"
                    >
                      {zh("打开实时预览 ↗", "Live preview ↗")}
                    </a>
                  </div>
                  <div className="preview-compare">
                    {(["before", "after"] as const).map((phase) => {
                      const src =
                        "/api/tasks/" +
                        task.id +
                        "/preview/" +
                        preview[phase] +
                        "-" +
                        device +
                        ".jpg";
                      const label =
                        phase === "before"
                          ? zh("执行前", "Before")
                          : zh("执行后", "After");
                      return (
                        preview[phase] && (
                          <a
                            href={src}
                            key={phase}
                            rel="noreferrer"
                            target="_blank"
                          >
                            {label}
                            <img alt={label} src={src} />
                          </a>
                        )
                      );
                    })}
                  </div>
                  {preview.checked !== undefined ? (
                    <p>
                      {preview.checked ? "✓" : "✕"}{" "}
                      {task.execution?.previewSelector}
                    </p>
                  ) : null}
                  {preview.errors.length > 0 ? (
                    <ForgeDetails>
                      <ForgeSummary>
                        {zh("预览异常", "Preview errors")} ·{" "}
                        {preview.errors.length}
                      </ForgeSummary>
                      <pre>{preview.errors.join("\n")}</pre>
                    </ForgeDetails>
                  ) : null}
                </div>
              ) : null}

              {ws && points.length > 0 ? (
                <ForgeDetails
                  className="checkpoints forge-receipt__checkpoints"
                  onToggle={(e) => {
                    if (e.currentTarget.open && !patch && !busy)
                      void act("diff");
                  }}
                >
                  <ForgeSummary>
                    <WorkspaceIcon name="history" />
                    <span>
                      {zh("可恢复的版本", "Restore points")} · {points.length}
                    </span>
                  </ForgeSummary>
                  {[...points].reverse().map((pt, i) => (
                    <div key={pt.commit + i}>
                      <span>
                        {pt.label} · {new Date(pt.createdAt).toLocaleString()}
                      </span>
                      <ForgeButton
                        disabled={busy || !patch}
                        data-forge-hint={taskHints.restore} onClick={() => setConfirmation({ action: "restore", commit: pt.commit })}
                        size="xs"
                        variant="secondary"
                      >
                        {zh("恢复", "Restore")}
                      </ForgeButton>
                    </div>
                  ))}
                </ForgeDetails>
              ) : null}

              {ws && patch ? (
                <pre>
                  {patch.summary || zh("没有变更", "No changes")}
                  {"\n"}
                  {patch.diff}
                  {patch.truncated && `\n${taskViews.incompleteDiff}`}
                </pre>
              ) : null}
            </>
          ) : null}

          {mergeProgress ? (
            <MergeProgressBanner isZh={isZh} state={mergeProgress} />
          ) : null}

          {error ? (
            <DiagnosticCallout
              message={error}
              title={zh("工作区操作异常", "Workspace action error")}
            />
          ) : null}
          {error && showWorktreeActions && !ws?.applied && /冲突|conflict/i.test(error) ? (
            <div>
              <ForgeButton
                disabled={busy}
                onClick={() => void syncAndResolveWithAi()}
                size="sm"
                variant="ember"
              >
                {taskViews.rebaseResolve}
              </ForgeButton>
            </div>
          ) : null}
        </>
      ) : null}
    </ExecutionReceipt>
  );

  if (!confirmation) return receipt;

  const { action, commit } = confirmation;
  const label = {
    resume: taskViews.resumeStep,
    fork: zh("从这里新建任务", "Start a new task here"),
    restore: zh("恢复", "Restore"),
    discard: zh("删除独立目录", "Delete isolated directory")
  }[action];
  const cancel = () => setConfirmation(undefined);
  const confirm = () => {
    if (busy || (action === "fork" && !goal.trim())) return;
    cancel();
    if (action === "resume") {
      if (canResume && run && failed) {
        setPatch(undefined);
        setError("");
        void onResume(task, run.workflowRun.id, failed.id);
      }
      return;
    }
    void act(action, commit, action === "fork" ? goal.trim() : undefined);
  };

  return (
    <>
      {receipt}
      {createPortal(
        <ForgeDialog
          open
          size="sm"
          title={label}
          closeLabel={zh("关闭", "Close")}
          onClose={cancel}
          footer={
            <>
              <ForgeButton onClick={cancel}>{zh("取消", "Cancel")}</ForgeButton>
              <ForgeButton
                disabled={busy || (action === "fork" && !goal.trim())}
                onClick={confirm}
                variant={action === "discard" || action === "restore" ? "danger-confirm" : "ember"}
              >
                {label}
              </ForgeButton>
            </>
          }
        >
          {action === "fork" ? (
            <label>
              {zh("新任务的目标", "New task goal")}
              <ForgeInput
                value={goal}
                onChange={(event) => setGoal(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.nativeEvent.isComposing) confirm();
                }}
              />
            </label>
          ) : {
            resume: failed && run && zh(
              `从第 ${failed.sortOrder + 1} 步重新执行，共 ${run.nodeRuns.length} 步。保留已成功步骤的结果，沿用本轮的模型和验证命令。请确认失败步骤没有已发送的消息或已发布的内容等不可重复的操作。`,
              `Retry step ${failed.sortOrder + 1} of ${run.nodeRuns.length} with the original agents and checks. Successful steps stay complete. Check whether the failed step already sent messages or published changes before retrying.`
            ),
            restore: zh(
              "仅恢复独立目录。恢复前会自动备份，任务将回到待执行状态。",
              "Restore the isolated directory? Forge saves a backup and resets the task to queued."
            ),
            discard: zh(
              "将删除独立目录及其中的全部文件，包括 Git 忽略的文件。此操作无法撤销。继续？",
              "Remove the isolated worktree including ignored files? This cannot be undone."
            )
          }[action]}
        </ForgeDialog>,
        document.body
      )}
    </>
  );
}
