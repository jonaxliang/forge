import { useEffect, useState } from "react";
import { StatusBeacon } from "@forge/ui";

export type MergeProgressPhase =
  | "applying"
  | "rebasing"
  | "resolving"
  | "reapplying"
  | "completing";

export type MergeProgressState = {
  phase: MergeProgressPhase;
  startedAt: number;
  completeAfter: boolean;
  conflictFiles?: string[];
};

export function getMergeButtonLabel(phase: MergeProgressPhase, isZh: boolean): string {
  if (isZh) {
    switch (phase) {
      case "applying":
        return "合入中…";
      case "rebasing":
        return "同步项目中…";
      case "resolving":
        return "启动 AI 解冲…";
      case "reapplying":
        return "重新合入中…";
      case "completing":
        return "完成中…";
    }
  }
  switch (phase) {
    case "applying":
      return "Applying…";
    case "rebasing":
      return "Syncing…";
    case "resolving":
      return "Starting AI…";
    case "reapplying":
      return "Applying…";
    case "completing":
      return "Completing…";
  }
}

type MergeProgressBannerProps = {
  state: MergeProgressState;
  isZh: boolean;
};

type StepStatus = "done" | "active" | "pending" | "warning";

export function MergeProgressBanner({ state, isZh }: MergeProgressBannerProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(timer);
  }, []);

  const elapsedSec = Math.max(0, (now - state.startedAt) / 1000).toFixed(1);
  const zh = (cn: string, en: string) => (isZh ? cn : en);
  const conflictPath =
    state.phase === "rebasing" || state.phase === "resolving" || state.phase === "reapplying";

  const copy = {
    applying: {
      title: zh("正在自动合入本地项目…", "Auto-merging into project…"),
      detail: zh(
        "正在校验独立工作树并尝试自动三方合并，不会自动提交 Git。",
        "Checking the isolated worktree and applying a 3-way merge without committing."
      )
    },
    rebasing: {
      title: zh("检测到文件冲突，正在同步项目最新改动…", "Conflict detected — syncing latest project changes…"),
      detail: zh(
        "正在创建安全恢复点并将项目最新改动同步到独立目录，随后自动处理冲突。",
        "Saving a restore point and syncing the latest project files into the isolated worktree."
      )
    },
    resolving: {
      title: zh("冲突已同步，正在拉起 AI 自动解冲…", "Conflicts synced — launching AI resolution…"),
      detail: zh(
        "正在将冲突文件交给 Agent 合并并重新运行验证，请稍候。",
        "Handing conflict markers to the agent to resolve and re-verify in the isolated worktree."
      )
    },
    reapplying: {
      title: zh("同步完成且验证通过，正在写入项目…", "Synced cleanly — writing changes to project…"),
      detail: zh(
        "正在将最新合并结果写入本地项目目录。",
        "Writing the verified merged patch into the project workspace."
      )
    },
    completing: {
      title: zh("改动已写入项目，正在标记任务完成…", "Changes applied — marking task complete…"),
      detail: zh(
        "正在刷新项目 Git 状态并更新任务验收状态。",
        "Refreshing Git status and finalizing task completion."
      )
    }
  }[state.phase];

  const steps: Array<{ label: string; status: StepStatus }> = conflictPath
    ? [
        {
          label: zh("冲突检测", "Conflict check"),
          status: "warning"
        },
        {
          label: zh("同步项目", "Sync project"),
          status: state.phase === "rebasing" ? "active" : "done"
        },
        {
          label:
            state.phase === "reapplying"
              ? zh("重新合入", "Re-apply")
              : zh("AI 解冲验证", "AI resolve"),
          status:
            state.phase === "resolving" || state.phase === "reapplying"
              ? "active"
              : "pending"
        }
      ]
    : state.completeAfter
      ? [
          {
            label: zh("合入项目", "Apply changes"),
            status: state.phase === "applying" ? "active" : "done"
          },
          {
            label: zh("标记完成", "Mark complete"),
            status: state.phase === "completing" ? "active" : "pending"
          }
        ]
      : [
          {
            label: zh("校验工作树", "Verify tree"),
            status: "done"
          },
          {
            label: zh("写入项目", "Write project"),
            status: "active"
          }
        ];

  return (
    <div
      className={`forge-merge-progress${conflictPath ? " is-conflict-path" : ""}`}
      data-testid="merge-progress-banner"
      data-phase={state.phase}
      role="status"
      aria-live="polite"
    >
      <div className="forge-merge-progress__rail" aria-hidden="true">
        <span className="forge-merge-progress__beam" />
      </div>

      <div className="forge-merge-progress__body">
        <div className="forge-merge-orbit" aria-hidden="true">
          <span className="forge-merge-orbit__aura" />
          <span className="forge-merge-orbit__ring" />
          <span className="forge-merge-orbit__ring-inner" />
          <img
            alt=""
            className="forge-merge-orbit__mark"
            src="/brand/forge-thinking.svg"
          />
        </div>

        <div className="forge-merge-progress__content">
          <div className="forge-merge-progress__head">
            <span className="forge-merge-progress__eyebrow">
              <StatusBeacon pulse size="sm" tone={conflictPath ? "warning" : "info"} />
              <span>{zh("自动合入", "Auto-merge")}</span>
            </span>
            <span className="forge-merge-progress__timer" aria-label={zh("已用时", "Elapsed")}>
              {elapsedSec}s
            </span>
          </div>

          <strong className="forge-merge-progress__title">{copy.title}</strong>
          <p className="forge-merge-progress__detail">{copy.detail}</p>

          {state.conflictFiles?.length ? (
            <div className="forge-merge-progress__files">
              {state.conflictFiles.slice(0, 4).map((file) => (
                <code key={file}>{file}</code>
              ))}
              {state.conflictFiles.length > 4 ? (
                <span>+{state.conflictFiles.length - 4}</span>
              ) : null}
            </div>
          ) : null}

          <ol className="forge-merge-steps" aria-label={zh("合入进度", "Merge progress")}>
            {steps.map((step, index) => (
              <li
                className={`forge-merge-step is-${step.status}`}
                key={step.label}
              >
                {index > 0 ? <span className="forge-merge-step__connector" aria-hidden="true" /> : null}
                <span className="forge-merge-step__pill">
                  <span className="forge-merge-step__dot" aria-hidden="true">
                    {step.status === "done" ? "✓" : step.status === "warning" ? "!" : null}
                  </span>
                  <span>{step.label}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}
