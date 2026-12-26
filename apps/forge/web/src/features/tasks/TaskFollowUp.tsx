import { getMessages } from "../../i18n";
import { TaskImages, TaskImageTrigger, type useTaskImages } from "./TaskImages";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import type { RunDirectTaskRequest, Task, WorkflowRunWithNodes } from "@forge/sdk";
import { ExecutorBadge, ForgeButton, ForgeDialog, ForgeForm, ForgeTextarea } from "@forge/ui";
import { TaskWorklist } from "./TaskWorklist";
import type { ModelChoice } from "./task-models";
import { suggestsImplementation } from "@forge/core";
import { getTaskProtocolKind, renderTaskModelSummary } from "./task-presentation";

type TaskFollowUpProps = {
  images: ReturnType<typeof useTaskImages>;
  selectedTask: Task;
  latestRun: WorkflowRunWithNodes | null;
  busy: boolean;
  isZh: boolean;
  isEditingTaskModels: boolean;
  followUpFeedback: string;
  setFollowUpFeedback: (text: string) => void;
  openTaskModelDialog: (task: Task) => void;
  models: ModelChoice[];
  handleRunTask: (task: Task, feedback: string, transition?: RunDirectTaskRequest) => Promise<void>;
  handleCancelRun: (task: Task, runId: string) => Promise<void>;
};

export function TaskFollowUp({
  images, models,
  selectedTask, latestRun, busy, isZh, isEditingTaskModels, followUpFeedback,
  setFollowUpFeedback, openTaskModelDialog, handleRunTask, handleCancelRun
}: TaskFollowUpProps) {
  const chatInputRef = useRef<HTMLTextAreaElement | null>(null);
  const [confirmRun, setConfirmRun] = useState<string>();

  useEffect(() => {
    const el = chatInputRef.current;
    if (!el) {
      return;
    }
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [followUpFeedback, selectedTask?.id]);

  const ready = Boolean(followUpFeedback.trim() || images.files.length);
  function submitFeedback() {
    if (ready && !busy &&
        (selectedTask.status !== "running" || selectedTask.mode === "direct")) {
      const execution = selectedTask.execution;
      if (execution && ["analysis", "plan"].includes(execution.strategy) && !execution.pending.length &&
          selectedTask.status !== "running" && latestRun?.workflowRun.status === "succeeded" &&
          !execution.workspace?.applied && suggestsImplementation(followUpFeedback)) {
        const hasOpenFindings = Boolean(execution.findings?.some(item => item.status === "open"));
        if (hasOpenFindings) {
          setConfirmRun(latestRun.workflowRun.id);
        } else {
          void handleRunTask(selectedTask, followUpFeedback, {
            phase: { action: "implement", runId: latestRun.workflowRun.id }
          });
        }
      } else void handleRunTask(selectedTask, followUpFeedback);
    }
  }

  function handleChatInputKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submitFeedback();
    }
  }

  return (
    <ForgeForm
      className="codex-chat-composer"
      data-testid="task-chat-composer"
      onSubmit={(event) => {
        event.preventDefault();
        submitFeedback();
      }}
    >
      {confirmRun && latestRun?.workflowRun.id === confirmRun && createPortal(
        <ForgeDialog open title={isZh ? "确认实施范围" : "Choose implementation scope"}
          onClose={() => setConfirmRun(undefined)} closeLabel={isZh ? "关闭" : "Close"}
          footer={<ForgeButton onClick={() => {
            setConfirmRun(undefined);
            void handleRunTask(selectedTask, followUpFeedback);
          }}>{isZh ? "保持只读并发送" : "Send as read-only"}</ForgeButton>}>
          <TaskWorklist task={selectedTask} runId={confirmRun} isZh={isZh} busy={busy} models={models}
            request={followUpFeedback} onRun={(phase, text, agent) => {
              setConfirmRun(undefined);
              void handleRunTask(selectedTask, followUpFeedback + "\n" + text, {
                phase, ...(agent ? { collaborators: [agent], collaborationMode: "single" } : {})
              });
            }} />
        </ForgeDialog>, document.body)}
      <div className="codex-chat-composer-box">
        <ForgeTextarea
          onPaste={images.paste}
          aria-label={isZh ? "发送消息" : "Send message"}
          className="codex-chat-input"
          disabled={selectedTask.status === "running" && selectedTask.mode !== "direct"}
          onChange={(event) => setFollowUpFeedback(event.target.value)}
          onKeyDown={handleChatInputKeyDown}
          placeholder={
            isZh
              ? `给 ${renderTaskModelSummary(selectedTask)} 发消息…（Enter 发送，Shift+Enter 换行）`
              : `Message ${renderTaskModelSummary(selectedTask)}… (Enter to send)`
          }
          ref={chatInputRef}
          rows={1}
          value={followUpFeedback}
        />
        <TaskImages draft={images} disabled={busy || (selectedTask.status === "running" && selectedTask.mode !== "direct")} isZh={isZh} showTrigger={false} />
        <div className="codex-chat-composer-bar">
          <div className="codex-chat-composer-left">
            <ExecutorBadge
              active={isEditingTaskModels}
              aria-haspopup="dialog"
              className="codex-chat-model-trigger"
              data-testid="chat-model-switcher-trigger"
              disabled={
                selectedTask.status === "running" ||
                busy
              }
              kind={getTaskProtocolKind(selectedTask)}
              label={renderTaskModelSummary(selectedTask)}
              onClick={() => openTaskModelDialog(selectedTask)}
              running={selectedTask.status === "running"}
              showChevron
              size="sm"
            />
            <TaskImageTrigger
              compact
              draft={images}
              disabled={busy || (selectedTask.status === "running" && selectedTask.mode !== "direct")}
              isZh={isZh}
            />
          </div>

          <div className="codex-chat-composer-actions">
            {selectedTask.status === "running" && selectedTask.mode === "direct" && (
              <ForgeButton variant="secondary" type="submit" disabled={!ready || busy}
                data-forge-hint={getMessages(isZh ? "zh" : "en").taskHints.follow}>
                {isZh ? "追加指令" : "Queue follow-up"}
              </ForgeButton>
            )}
            {selectedTask.status === "running" && latestRun ? (
              <ForgeButton variant="custom"
                className="button-secondary codex-chat-send-btn is-stop"
                disabled={busy}
                onClick={() =>
                  void handleCancelRun(
                    selectedTask,
                    latestRun.workflowRun.id
                  )
                }
                type="button"
              >
                <span className="codex-stop-square" aria-hidden="true" />
                <span>{isZh ? "停止" : "Stop"}</span>
              </ForgeButton>
            ) : (
              <ForgeButton variant="custom"
                className={`codex-chat-send-btn${
                  ready && !busy ? " is-ready" : ""
                }`}
                disabled={
                  !ready ||
                  selectedTask.status === "running" ||
                  busy
                }
                type="submit"
              >
                <span>{busy && ready ? (isZh ? "发送中..." : "Sending...") : (isZh ? "发送" : "Send")}</span>
                <svg
                  aria-hidden="true"
                  className="codex-send-arrow"
                  fill="none"
                  height="14"
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2.2"
                  viewBox="0 0 16 16"
                  width="14"
                >
                  <path d="M8 13V3" />
                  <path d="M3.5 7.5L8 3l4.5 4.5" />
                </svg>
              </ForgeButton>
            )}
          </div>
        </div>
      </div>
    </ForgeForm>
  );
}
