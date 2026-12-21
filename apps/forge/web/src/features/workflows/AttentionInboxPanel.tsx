import { useState } from "react";
import type { AttentionInboxItem } from "@forge/sdk";

type AttentionInboxPanelProps = {
  locale: "zh" | "en";
  items: AttentionInboxItem[];
  onApproveNode: (item: AttentionInboxItem) => Promise<void>;
  onRequestChangesNode: (item: AttentionInboxItem, feedback: string) => Promise<void>;
  onRetryNode: (item: AttentionInboxItem) => Promise<void>;
  onAcceptTask: (item: AttentionInboxItem) => Promise<void>;
  onOpenRequirements: () => void;
};

export function AttentionInboxPanel({
  locale,
  items,
  onApproveNode,
  onRequestChangesNode,
  onRetryNode,
  onAcceptTask,
  onOpenRequirements
}: AttentionInboxPanelProps) {
  const isZh = locale === "zh";
  const [feedbackById, setFeedbackById] = useState<Record<string, string>>({});
  const [expanded, setExpanded] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  if (items.length === 0) {
    return null;
  }

  async function runAction(id: string, action: () => Promise<void>) {
    setBusyId(id);
    try {
      await action();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section
      className="attention-inbox-panel"
      aria-label={isZh ? "待处理例外队列" : "Attention Inbox"}
      data-testid="attention-inbox"
    >
      <div className="attention-inbox-header">
        <div>
          <p className="studio-label">
            {isZh ? "待处理" : "ATTENTION INBOX"}
          </p>
          <h3>
            {isZh
              ? `当前有 ${items.length} 项需要你处理`
              : `${items.length} item${items.length > 1 ? "s" : ""} need your attention`}
          </h3>
        </div>
        {items.length > 1 && <button type="button" aria-expanded={expanded} className="button-secondary" onClick={() => setExpanded(!expanded)}>
          {expanded ? (isZh ? "收起" : "Collapse") : (isZh ? "查看全部" : "Show all")}
        </button>}
      </div>

      <div className="attention-inbox-list">
        {items.map((item,index) => {
          const isBusy = busyId === item.id;
          const badge =
            item.kind === "node_review"
              ? { label: isZh ? "待评审" : "Review", tone: "tone-warning" }
              : item.kind === "node_blocked"
                ? { label: isZh ? "已阻塞" : "Blocked", tone: "tone-danger" }
                : item.kind === "node_failed"
                  ? { label: isZh ? "失败" : "Failed", tone: "tone-danger" }
                  : item.kind === "task_acceptance"
                    ? { label: isZh ? "待验收" : "Accept", tone: "tone-info" }
                    : { label: isZh ? "待澄清" : "Clarify", tone: "tone-warning" };

          return (
            <article hidden={!expanded && index > 0} className="attention-inbox-item" key={item.id}>
              <div className="attention-inbox-copy">
                <div className="integration-card-title">
                  <span className={`loop-pill ${badge.tone}`}>{badge.label}</span>
                  <strong>{isZh && item.taskTitle ? [item.taskTitle, item.nodeId].filter(Boolean).join(" · ") : item.summary}</strong>
                  {typeof item.attemptCount === "number" && item.attemptCount > 0 ? (
                    <span className="loop-pill tone-neutral">
                      {isZh ? `尝试 #${item.attemptCount}` : `Attempt #${item.attemptCount}`}
                    </span>
                  ) : null}
                </div>
                {item.detail ? (
                  <p className="attention-inbox-detail">
                    {item.detail.slice(0, 260)}
                  </p>
                ) : null}
              </div>

              <div className="attention-inbox-actions">
                {item.kind === "node_review" ? (
                  <>
                    <input
                      aria-label={isZh ? "打回修改意见" : "Change request feedback"}
                      className="attention-feedback-input"
                      onChange={(event) =>
                        setFeedbackById((prev) => ({
                          ...prev,
                          [item.id]: event.target.value
                        }))
                      }
                      placeholder={
                        isZh ? "打回意见（可选）" : "Feedback if requesting changes..."
                      }
                      type="text"
                      value={feedbackById[item.id] ?? ""}
                    />
                    <button
                      disabled={isBusy}
                      onClick={() => void runAction(item.id, () => onApproveNode(item))}
                      type="button"
                    >
                      {isZh ? "通过" : "Approve"}
                    </button>
                    <button
                      className="button-secondary"
                      disabled={isBusy}
                      onClick={() =>
                        void runAction(item.id, () =>
                          onRequestChangesNode(item, feedbackById[item.id] ?? "")
                        )
                      }
                      type="button"
                    >
                      {isZh ? "打回重跑" : "Request Changes"}
                    </button>
                  </>
                ) : item.kind === "node_blocked" || item.kind === "node_failed" ? (
                  <button
                    disabled={isBusy}
                    onClick={() => void runAction(item.id, () => onRetryNode(item))}
                    type="button"
                  >
                    {isZh ? "重试节点" : "Retry Node"}
                  </button>
                ) : item.kind === "task_acceptance" ? (
                  <button
                    disabled={isBusy}
                    onClick={() => void runAction(item.id, () => onAcceptTask(item))}
                    type="button"
                  >
                    {isZh ? "验收通过" : "Accept Task"}
                  </button>
                ) : (
                  <button
                    className="button-secondary"
                    onClick={onOpenRequirements}
                    type="button"
                  >
                    {isZh ? "查看需求" : "Open Requirements"}
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
