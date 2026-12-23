import { getMessages } from "../../i18n";
import { TaskImages, type useTaskImages } from "./TaskImages";
import { useEffect, useRef, type KeyboardEvent } from "react";
import type { Task, WorkflowRunWithNodes } from "@forge/sdk";
import { ExecutorBadge, ForgeButton, ForgeForm, ForgeTextarea } from "@forge/ui";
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
  handleRunTask: (task: Task, feedback: string) => Promise<void>;
  handleCancelRun: (task: Task, runId: string) => Promise<void>;
};

export function TaskFollowUp({
  images,
  selectedTask, latestRun, busy, isZh, isEditingTaskModels, followUpFeedback,
  setFollowUpFeedback, openTaskModelDialog, handleRunTask, handleCancelRun
}: TaskFollowUpProps) {
  const chatInputRef = useRef<HTMLTextAreaElement | null>(null);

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
      void handleRunTask(selectedTask, followUpFeedback);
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
      <div className="codex-chat-composer-box">
        <ForgeTextarea
          onPaste={images.paste}
          aria-label={isZh ? "发送消息" : "Send message"}
          className="codex-chat-input"
          disabled={
            (selectedTask.status === "running" && selectedTask.mode !== "direct") ||
            busy
          }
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
        <TaskImages draft={images} disabled={busy || (selectedTask.status === "running" && selectedTask.mode !== "direct")} isZh={isZh} />
        <div className="codex-chat-composer-bar">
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
                  ready ? " is-ready" : ""
                }`}
                disabled={
                  !ready ||
                  selectedTask.status === "running" ||
                  busy
                }
                type="submit"
              >
                <span>{isZh ? "发送" : "Send"}</span>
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
