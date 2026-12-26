import { useEffect, useRef, useState, type ReactNode } from "react";
import { parseTaskImages, taskImageUrl } from "@forge/sdk";
import type { NodeRun, Task, WorkflowRunWithNodes } from "@forge/sdk";
import {
  DiagnosticCallout,
  ForgeButton,
  ForgeDetails,
  ForgeHint,
  ForgeProgress,
  ForgeSummary,
  SegmentedControl,
  StatusBadge,
  StatusBeacon
} from "@forge/ui";
import { getMessages } from "../../i18n";
import { userError } from "../../shared/user-error";
import { MarkdownMessage } from "../../shared/components/MarkdownMessage";
import { readNodeExecutorLabel, formatNodeRoleLabel, formatChatTime, formatDuration, ExecutionTraceSection } from "./TaskExecutionTrace";
import { getStatusText, getStatusTone, renderTaskModelSummary } from "./task-presentation";
import { readLocal, saveLocal } from "./task-drafts";
import { reviewLayout } from "./TaskReview";
import { parseDecisionPrompt } from "./decision-cards";
import { TaskDecisionCard } from "./TaskDecisionCard";

export type OptimisticConversationTurn = {
  id: string;
  text: string;
  imageCount?: number;
  createdAt: string;
  queued?: boolean;
};

export function TaskConversation({
  scope, locale, selectedTask, selectedRuns, optimisticTurn = null, isBusy, onRetry, onSubmitDecision, onFillDecision, children
}: {
  scope: string;
  locale: "zh" | "en";
  selectedTask: Task;
  selectedRuns: WorkflowRunWithNodes[];
  optimisticTurn?: OptimisticConversationTurn | null;
  isBusy: boolean;
  onRetry: (task: Task, feedback?: string) => void;
  onSubmitDecision?: (reply: string) => void;
  onFillDecision?: (reply: string) => void;
  children: ReactNode;
}) {
  const isZh = locale === "zh";
  const hints = getMessages(locale).receiptHints;
  const views = getMessages(locale).taskViews;
  const [viewByRun, setViewByRun] = useState<Record<string, string>>({});
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [runningNowMs, setRunningNowMs] = useState<number>(() => Date.now());
  const latestRun = selectedRuns.at(-1) ?? null;
  const inlineReview = reviewLayout(selectedTask, latestRun) === "inline";
  const hasRunningNode = Boolean(
    selectedTask?.status === "running" ||
      latestRun?.nodeRuns.some((node) => node.status === "running")
  );
  const latestRunScrollSignature = `${latestRun
    ? `${latestRun.workflowRun.id}:${latestRun.workflowRun.status}:${latestRun.nodeRuns
        .map(
          (n) =>
            `${n.status}:${n.output?.length ?? 0}:${n.trace?.length ?? 0}:${n.errorMessage?.length ?? 0}`
        )
        .join("|")}`
    : ""}:${optimisticTurn?.id ?? ""}`;
  useEffect(() => {
    if (!hasRunningNode || typeof window === "undefined") {
      return undefined;
    }
    setRunningNowMs(Date.now());
    const interval = window.setInterval(() => {
      setRunningNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(interval);
  }, [hasRunningNode]);

  useEffect(() => {
    const stream = messagesEndRef.current?.closest(".codex-thread-scroll");
    if (!stream) return;
    const top = readLocal<number | null>(scope + ":scroll:" + selectedTask.id, null);
    stream.scrollTop = top ?? stream.scrollHeight;
  }, [scope, latestRunScrollSignature, selectedRuns.length, selectedTask?.id]);

  function didNotRun(node: NodeRun, run: WorkflowRunWithNodes["workflowRun"]) {
    return node.status === "queued" && (run.status === "failed" || run.status === "cancelled");
  }

  function renderNodeRunCard(
    nodeRun: NodeRun,
    workflowRun: WorkflowRunWithNodes["workflowRun"],
    index: number,
    total: number
  ) {
    const modelLabel = readNodeExecutorLabel(workflowRun, nodeRun);
    const roleLabel = formatNodeRoleLabel(nodeRun.nodeId, total, index, isZh);
    const isRunning = nodeRun.status === "running";
    const durationLabel = formatDuration(
      nodeRun.startedAt,
      nodeRun.finishedAt,
      isRunning ? runningNowMs : null
    );

    return (
      <article
        className={`codex-node-card status-${nodeRun.status}${
          nodeRun.nodeId === "synthesize" ? " is-synthesize" : ""
        }`}
        key={nodeRun.id}
      >
        <header className="codex-node-card-header">
          <div className="codex-node-card-title">
            <StatusBeacon
              pulse={isRunning}
              size="sm"
              tone={getStatusTone(nodeRun.status)}
            />
            <strong>{modelLabel}</strong>
            <span className="codex-node-role-tag">{roleLabel}</span>
          </div>
          <div className="codex-node-card-meta">
            {durationLabel ? (
              <ForgeHint className="codex-duration-tag" hint={hints.duration}>{durationLabel}</ForgeHint>
            ) : null}
            {nodeRun.attemptCount && nodeRun.attemptCount > 1 ? (
              <span className="orca-mode-tag">
                {isZh ? `第 ${nodeRun.attemptCount} 次尝试` : `Try #${nodeRun.attemptCount}`}
              </span>
            ) : null}
            <StatusBadge tone={getStatusTone(nodeRun.status)}>
              {didNotRun(nodeRun, workflowRun) ? views.notRun : getStatusText(nodeRun.status, isZh)}
            </StatusBadge>
          </div>
        </header>

        {nodeRun.errorMessage ? (
          <DiagnosticCallout
            message={userError(nodeRun.errorMessage, locale)}
            title={isZh ? "节点执行异常" : "Node execution error"}
          />
        ) : null}

        <ExecutionTraceSection
          isRunning={isRunning}
          isZh={isZh}
          trace={nodeRun.trace ?? []}
        />

        {nodeRun.verificationOutput ? (
          <div className="orca-terminal-block">
            <div className="orca-terminal-label">
              {isZh ? "验证命令记录" : "Verification Output"}
            </div>
            <pre>{nodeRun.verificationOutput}</pre>
          </div>
        ) : null}

        <div className="codex-node-card-body">
          {nodeRun.output ? (
            <MarkdownMessage
              content={nodeRun.output}
              isStreaming={isRunning}
              locale={locale}
            />
          ) : (
            <div className="orca-terminal-block">
              <pre>
                {isRunning
                  ? isZh
                    ? `${modelLabel} 正在执行中，输出将自动流式刷新...`
                    : `${modelLabel} is running...`
                  : didNotRun(nodeRun, workflowRun) ? views.stoppedRun
                  : nodeRun.status === "queued"
                    ? isZh
                      ? "等待前置模型完成后自动接力..."
                      : "Waiting for upstream models to complete..."
                    : isZh
                      ? "暂无输出"
                      : "No output"}
              </pre>
            </div>
          )}
        </div>
      </article>
    );
  }

  async function handleCopyMessage(messageId: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMessageId(messageId);
      setTimeout(() => {
        setCopiedMessageId((current) => (current === messageId ? null : current));
      }, 1800);
    } catch {
      // ignore clipboard restrictions
    }
  }

  function renderSingleAssistantBubble(
    nodeRun: NodeRun,
    workflowRun: WorkflowRunWithNodes["workflowRun"],
    task: Task,
    isLatestTurn: boolean
  ) {
    const modelLabel = readNodeExecutorLabel(workflowRun, nodeRun);
    const timeLabel = formatChatTime(
      nodeRun.finishedAt || nodeRun.startedAt || workflowRun.updatedAt
    );
    const isRunning = nodeRun.status === "running";
    const isThinking = isRunning || (nodeRun.status === "queued" && !didNotRun(nodeRun, workflowRun));
    const durationLabel = formatDuration(
      nodeRun.startedAt,
      nodeRun.finishedAt,
      isRunning ? runningNowMs : null
    );
    const isCopied = copiedMessageId === nodeRun.id;
    const trace = nodeRun.trace ?? [];
    const decisionPrompt =
      isLatestTurn &&
      nodeRun.status === "succeeded" &&
      task.status !== "running" &&
      Boolean(onSubmitDecision) &&
      nodeRun.output
        ? parseDecisionPrompt(nodeRun.output)
        : null;

    return (
      <div
        className={`codex-chat-row is-assistant status-${nodeRun.status}`}
        key={nodeRun.id}
      >
        <div
          className={`codex-chat-bubble is-assistant${
            isThinking ? " is-running" : ""
          }`}
        >
          <div className="codex-chat-meta">
            <div className="codex-chat-sender">
              <StatusBeacon
                pulse={isRunning}
                size="sm"
                tone={getStatusTone(nodeRun.status)}
              />
              <strong>{modelLabel}</strong>
              {nodeRun.sessionId ? (
                <ForgeHint
                  className="codex-session-pill"
                  hint={
                    isZh
                      ? `原生会话已连接 (${nodeRun.sessionId})，追问自动续聊`
                      : `Native session active (${nodeRun.sessionId})`
                  }
                >
                  {isZh ? "原生会话" : "Session"}
                </ForgeHint>
              ) : null}
              {nodeRun.attemptCount && nodeRun.attemptCount > 1 ? (
                <span className="codex-chat-mini-tag">
                  {isZh
                    ? `第 ${nodeRun.attemptCount} 次尝试`
                    : `Try #${nodeRun.attemptCount}`}
                </span>
              ) : null}
            </div>
            <div className="codex-chat-meta-right">
              {durationLabel ? (
                <ForgeHint
                  hint={hints.duration}
                  className="codex-duration-tag"
                  data-testid={`node-duration-${nodeRun.id}`}
                >
                  {durationLabel}
                </ForgeHint>
              ) : null}
              {nodeRun.output ? (
                <ForgeButton variant="custom"
                  aria-label={isZh ? "复制回复" : "Copy reply"}
                  className={`codex-chat-copy-btn${isCopied ? " is-copied" : ""}`}
                  onClick={() =>
                    void handleCopyMessage(nodeRun.id, nodeRun.output!)
                  }
                  type="button"
                >
                  {isCopied
                    ? isZh
                      ? "✓ 已复制"
                      : "✓ Copied"
                    : isZh
                      ? "复制"
                      : "Copy"}
                </ForgeButton>
              ) : null}
              {nodeRun.status !== "succeeded" ? (
                <StatusBadge tone={getStatusTone(nodeRun.status)}>
                  {didNotRun(nodeRun, workflowRun) ? views.notRun : getStatusText(nodeRun.status, isZh)}
                </StatusBadge>
              ) : null}
              {timeLabel ? (
                <span className="codex-chat-time">{timeLabel}</span>
              ) : null}
            </div>
          </div>

          {nodeRun.errorMessage ? (
            <DiagnosticCallout
              action={
                isLatestTurn &&
                task.status !== "running" &&
                !isBusy ? (
                  <ForgeButton
                    className="codex-chat-retry-btn"
                    onClick={() => void onRetry(task, nodeRun.reviewFeedback?.trim() || undefined)}
                    size="xs"
                    variant="secondary"
                  >
                    {isZh ? "重试" : "Retry"}
                  </ForgeButton>
                ) : null
              }
              className="codex-chat-error"
              message={userError(nodeRun.errorMessage, locale)}
              title={
                task.executorType === "local-cli"
                  ? isZh
                    ? "本机 CLI 执行诊断"
                    : "Local CLI Diagnostic"
                  : isZh
                    ? "模型执行诊断"
                    : "Model Diagnostic"
              }
            />
          ) : null}

          <ExecutionTraceSection
            isRunning={isRunning}
            isZh={isZh}
            trace={trace}
          />

          {nodeRun.output ? (
            <div className="codex-chat-body">
              <MarkdownMessage
                content={nodeRun.output}
                hideDecisionBlock={decisionPrompt?.source === "protocol"}
                isStreaming={isRunning}
                locale={locale}
              />
            </div>
          ) : isThinking ? (
            <div className="codex-chat-thinking">
              <span className="codex-thinking-wave" aria-hidden="true">
                <i />
                <i />
                <i />
                <i />
              </span>
              <span>
                {trace.length > 0
                  ? isZh
                    ? `${modelLabel} 正在执行工具并生成回复...`
                    : `${modelLabel} is running tools...`
                  : isZh
                    ? `${modelLabel} 正在思考与回复...`
                    : `${modelLabel} is thinking...`}
              </span>
            </div>
          ) : !nodeRun.errorMessage ? (
            <p className="codex-chat-empty-reply">
              {didNotRun(nodeRun, workflowRun) ? views.stoppedRun : isZh ? "暂无回复内容" : "No response"}
            </p>
          ) : null}

          {nodeRun.verificationOutput ? (
            <ForgeDetails className="codex-chat-verify-details">
              <ForgeSummary>
                {isZh ? "查看验证命令输出" : "Verification Output"}
              </ForgeSummary>
              <pre>{nodeRun.verificationOutput}</pre>
            </ForgeDetails>
          ) : null}
          {decisionPrompt && onSubmitDecision ? (
            <TaskDecisionCard
              disabled={isBusy}
              key={nodeRun.id}
              locale={locale}
              onFillComposer={onFillDecision}
              onSubmit={onSubmitDecision}
              prompt={decisionPrompt}
            />
          ) : null}
          {isLatestTurn && inlineReview && children}
        </div>
      </div>
    );
  }

  function renderUserMessageBubble(
    text: string,
    timestamp: string | null | undefined,
    verifyCommands?: string[],
    key?: string
  ) {
    const message = parseTaskImages(text);
    const timeLabel = formatChatTime(timestamp);
    return (
      <div className="codex-chat-row is-user" key={key}>
        <div className="codex-chat-bubble is-user">
          <div className="codex-chat-meta">
            <div className="codex-chat-sender">
              <strong>{isZh ? "我" : "You"}</strong>
            </div>
            {timeLabel ? (
              <span className="codex-chat-time">{timeLabel}</span>
            ) : null}
          </div>
          <div className="codex-chat-body">
            <MarkdownMessage content={message.text} locale={locale} />
            {selectedTask.projectId && message.ids.map((id, index) => {
              const url = taskImageUrl(selectedTask.projectId!, id);
              return <a key={index} href={url} target="_blank" rel="noreferrer">
                <img className="task-sent-image" loading="lazy" src={url} alt={(isZh ? "附图 " : "Image ") + (index + 1)} />
              </a>;
            })}
          </div>
          {verifyCommands && verifyCommands.length > 0 ? (
            <div className="orca-verify-chips">
              <span className="orca-verify-label">
                {isZh ? "自动验证：" : "Verify:"}
              </span>
              {verifyCommands.map((cmd) => (
                <code key={cmd}>{cmd}</code>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  function renderRunExecutionTimeline(
    run: WorkflowRunWithNodes,
    task: Task,
    isLatestTurn: boolean
  ) {
    const orderedNodes = [...run.nodeRuns].sort(
      (left, right) => left.sortOrder - right.sortOrder
    );

    if (orderedNodes.length === 1) {
      return renderSingleAssistantBubble(
        orderedNodes[0]!,
        run.workflowRun,
        task,
        isLatestTurn
      );
    }

    const parallelBranches = orderedNodes.filter((n) =>
      n.nodeId.startsWith("parallel-")
    );
    const synthesizeNode = orderedNodes.find((n) => n.nodeId === "synthesize");
    const completed = orderedNodes.filter(node => node.status === "succeeded").length;
    const progress = orderedNodes.length > 1 && (
      <div className="agent-progress" aria-live={isLatestTurn ? "polite" : "off"}>
        <strong>{parallelBranches.length
          ? (isZh ? "并行提案与汇总" : "Parallel proposals & synthesis")
          : (isZh ? "接力协作" : "Agent handoff")}</strong>
        <ForgeProgress value={completed} max={orderedNodes.length} aria-label={isZh ? "协作进度" : "Team progress"} />
        <span>{completed}/{orderedNodes.length} {isZh ? "步完成" : "steps complete"}</span>
      </div>
    );

    const runId = run.workflowRun.id;
    const focused = orderedNodes.find(node => node.id === viewByRun[runId]);
    const switcher = orderedNodes.length > 1 && (
      <SegmentedControl
        aria-label={views.outputs}
        className="agent-results"
        size="sm"
        value={focused?.id ?? "all"}
        onChange={id => setViewByRun(current => ({ ...current, [runId]: id }))}
        options={[
          { value: "all", label: views.overview },
          ...orderedNodes.map((node, index) => ({
            value: node.id,
            label: node.nodeId === "synthesize"
              ? views.synthesis
              : `${index + 1}. ${readNodeExecutorLabel(run.workflowRun, node)}`,
            icon: <StatusBeacon size="sm" pulse={node.status === "running"} tone={getStatusTone(node.status)} />,
            badge: node.status === "succeeded" ? undefined : (
              <span className="agent-result-status">
                {didNotRun(node, run.workflowRun) ? views.notRun : getStatusText(node.status, isZh)}
              </span>
            )
          }))
        ]}
      />
    );
    function renderResults() {
      if (focused) {
        return renderNodeRunCard(focused, run.workflowRun, orderedNodes.indexOf(focused), orderedNodes.length);
      }
      if (parallelBranches.length >= 2) {
        return (
          <>
            <div className="codex-parallel-grid">
              {parallelBranches.map((nodeRun, idx) =>
                renderNodeRunCard(
                  nodeRun,
                  run.workflowRun,
                  idx,
                  parallelBranches.length
                )
              )}
            </div>
            {synthesizeNode && !didNotRun(synthesizeNode, run.workflowRun) ? (
              <>
                <div className="codex-handoff-connector" aria-hidden="true">
                  ↓ {isZh ? "汇总对比并生成最终结果" : "Synthesize final deliverable"}
                </div>
                {renderNodeRunCard(
                  synthesizeNode,
                  run.workflowRun,
                  orderedNodes.length - 1,
                  orderedNodes.length
                )}
              </>
            ) : null}
          </>
        );
      }
      return orderedNodes.map((nodeRun, idx) => (
        <div className="codex-sequential-step" key={nodeRun.id}>
          {idx > 0 && !didNotRun(nodeRun, run.workflowRun) ? (
            <div className="codex-handoff-connector" aria-hidden="true">
              ↓ {isZh ? "将上一步结果交接给下一个模型" : "Handoff to next model"}
            </div>
          ) : null}
          {renderNodeRunCard(nodeRun, run.workflowRun, idx, orderedNodes.length)}
        </div>
      ));
    }

    const finalDecisionNode = synthesizeNode ?? [...orderedNodes].reverse().find((node) => node.status === "succeeded" && Boolean(node.output));
    const multiNodeDecisionPrompt =
      isLatestTurn &&
      task.status !== "running" &&
      Boolean(onSubmitDecision) &&
      finalDecisionNode?.status === "succeeded" &&
      finalDecisionNode.output
        ? parseDecisionPrompt(finalDecisionNode.output)
        : null;

    return (
      <div className="codex-chat-row is-assistant is-collab-row">
        <div className="codex-collab-stage">
          {progress}
          {switcher}
          {renderResults()}
          {multiNodeDecisionPrompt && finalDecisionNode && onSubmitDecision ? (
            <TaskDecisionCard
              disabled={isBusy}
              key={finalDecisionNode.id}
              locale={locale}
              onFillComposer={onFillDecision}
              onSubmit={onSubmitDecision}
              prompt={multiNodeDecisionPrompt}
            />
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="codex-thread-scroll" key={selectedTask.id} data-testid="task-chat-stream"
      onScroll={e => {
        const el = e.currentTarget;
        saveLocal(scope + ":scroll:" + selectedTask.id, el.scrollHeight - el.scrollTop - el.clientHeight < 24 ? null : el.scrollTop);
      }}>
      <div className="codex-chat-stream" key={selectedTask.id}>
        {selectedRuns.length === 0 ? (
          <>
            {renderUserMessageBubble(
              selectedTask.body,
              selectedTask.createdAt,
              selectedTask.verifyCommands,
              `user-initial-${selectedTask.id}`
            )}
            <div className="codex-chat-row is-assistant">
              <div className="codex-chat-bubble is-assistant is-idle">
                {selectedTask.status === "running" || (isBusy && selectedTask.status === "init") ? (
                  <div className="codex-chat-thinking">
                    <span className="codex-thinking-wave" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                      <i />
                    </span>
                    <span>
                      {isZh
                        ? `${renderTaskModelSummary(selectedTask)} 正在回复中...`
                        : `${renderTaskModelSummary(selectedTask)} is replying...`}
                    </span>
                  </div>
                ) : (
                  <p className="codex-chat-empty-reply">
                    {selectedTask.status === "init" ? views.queuedHint : isZh
                      ? "在下方输入消息即可开始对话。"
                      : "Send a message below to start chatting."}
                  </p>
                )}
              </div>
            </div>
          </>
        ) : (
          selectedRuns.map((run, runIndex) => {
            const sortedNodes = [...run.nodeRuns].sort(
              (left, right) => left.sortOrder - right.sortOrder
            );
            const turnFeedback = sortedNodes[0]?.reviewFeedback?.trim() ?? "";
            const isLatestTurn = runIndex === selectedRuns.length - 1;

            return (
              <div
                className="codex-chat-turn"
                key={run.workflowRun.id}
              >
                {runIndex === 0 ? (
                  renderUserMessageBubble(
                    turnFeedback
                      ? `${selectedTask.body}\n\n${turnFeedback}`
                      : selectedTask.body,
                    run.workflowRun.createdAt,
                    selectedTask.verifyCommands,
                    `user-turn-${run.workflowRun.id}`
                  )
                ) : turnFeedback ? (
                  renderUserMessageBubble(
                    turnFeedback,
                    run.workflowRun.createdAt,
                    undefined,
                    `user-turn-${run.workflowRun.id}`
                  )
                ) : (
                  <div className="codex-chat-divider">
                    <span>
                      {isZh ? "重新运行" : "Re-run"}
                      {formatChatTime(run.workflowRun.createdAt)
                        ? ` · ${formatChatTime(run.workflowRun.createdAt)}`
                        : ""}
                    </span>
                  </div>
                )}

                {sortedNodes.length > 0 ? (
                  renderRunExecutionTimeline(run, selectedTask, isLatestTurn)
                ) : (
                  <div className="codex-chat-row is-assistant">
                    <div className="codex-chat-bubble is-assistant">
                      <div className="codex-chat-thinking">
                        <span
                          className="codex-thinking-dots"
                          aria-hidden="true"
                        >
                          <i />
                          <i />
                          <i />
                        </span>
                        <span>
                          {isZh ? "等待回复..." : "Waiting for reply..."}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
        {optimisticTurn ? (
          <div className="codex-chat-turn" data-testid="optimistic-chat-turn" key={optimisticTurn.id}>
            {renderUserMessageBubble(
              optimisticTurn.imageCount
                ? `${optimisticTurn.text}\n\n[${isZh ? `正在上传 ${optimisticTurn.imageCount} 张附图…` : `Uploading ${optimisticTurn.imageCount} image(s)…`}]`
                : optimisticTurn.text,
              optimisticTurn.createdAt,
              undefined,
              `user-${optimisticTurn.id}`
            )}
            <div className="codex-chat-row is-assistant">
              <div className="codex-chat-bubble is-assistant is-running">
                <div className="codex-chat-thinking">
                  <span className="codex-thinking-wave" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                    <i />
                  </span>
                  <span>
                    {optimisticTurn.queued
                      ? isZh
                        ? "正在加入待追加指令队列..."
                        : "Queueing follow-up instruction..."
                      : isZh
                        ? `${renderTaskModelSummary(selectedTask)} 正在准备执行...`
                        : `Starting ${renderTaskModelSummary(selectedTask)}...`}
                  </span>
                </div>
              </div>
            </div>
          </div>
        ) : null}
        {!inlineReview && children}
        <div ref={messagesEndRef} />
      </div>
    </div>
  );
}
