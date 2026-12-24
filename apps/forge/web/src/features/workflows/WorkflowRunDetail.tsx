import type { Task, WorkflowFileMetadata, WorkflowRunWithNodes } from "@forge/sdk";
import { ForgeButton, ForgeInput, StatusBadge } from "@forge/ui";
import type { Messages } from "../../i18n/messages";
import { MotionModalBackdrop, MotionModalPanel } from "../../shared/components/Motion";
import { getNodeRunTone } from "../../shared/components/Feedback";
import { formatManagementTimestamp } from "../../shared/time";
import { getStatusText } from "../tasks";
import { getWorkflowOutputLabel, getWorkflowTemplateDisplayName, parseWorkflowDefinition } from "./templates";
import { getOrderedNodeRuns, getWorkflowRunProgress, getWorkflowRunNoProcessDetailsMessage } from "./runs";

type Props = {
  t: Messages;
  run: WorkflowRunWithNodes;
  task?: Task;
  file?: WorkflowFileMetadata;
  retryingNodeRunIds: ReadonlySet<string>;
  feedback: Record<string, string>;
  onFeedbackChange: (nodeId: string, value: string) => void;
  onClose: () => void;
  onCancel: (taskId: string, runId: string) => void;
  onRetry: (taskId: string, runId: string, nodeId: string) => void;
  onReview: (taskId: string, runId: string, nodeId: string, decision: "approve" | "request_changes", feedback?: string) => void;
};

export function WorkflowRunDetail({
  t, run, task, file, retryingNodeRunIds, feedback, onFeedbackChange, onClose,
  onCancel, onRetry, onReview
}: Props) {
  const { locale } = t;
  const template = file ? parseWorkflowDefinition(file.definition) : null;
  const orderedNodeRuns = getOrderedNodeRuns(run);
  const progress = getWorkflowRunProgress(
    run,
    template
  );
  const templateNodesById = new Map(
    template?.nodes.map((node) => [node.id, node]) ?? []
  );

  return (
    <MotionModalBackdrop onMouseDown={event => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <MotionModalPanel
        aria-labelledby="workflow-run-detail-dialog-title"
        onDismiss={onClose}
        aria-modal="true"
        className="modal-panel workflow-run-detail-modal"
        role="dialog"
      >
        <div className="modal-heading-row workflow-run-detail-header">
          <div>
            <p className="eyebrow">{t.workspace.workflowRunDetailsTitle}</p>
            <h2 id="workflow-run-detail-dialog-title">
              {task?.title ?? run.workflowRun.taskId}
            </h2>
          </div>
          <ForgeButton variant="secondary"
            className="modal-close"
            onClick={onClose}
            type="button"
          >
            {t.workbench.close}
          </ForgeButton>
        </div>

        <div className="workflow-run-detail-body">
          <div className="workflow-run-detail-summary">
          <div>
            <span>{t.workspace.workflowRunProgressLabel}</span>
            <strong>
              {progress.current > 0 && progress.total > 0
                ? t.workspace.workflowRunCurrentNode(
                    progress.current,
                    progress.total
                  )
                : t.workspace.workflowRunProgressUnknown}
            </strong>
          </div>
          <div>
            <span>{t.workspace.workflowRunTemplateLabel}</span>
            <strong>
              {file
                ? getWorkflowTemplateDisplayName(t, file)
                : run.workflowRun.workflowFileId}
            </strong>
          </div>
          <StatusBadge
            tone={getNodeRunTone(run.workflowRun.status)}
          >
            {getStatusText(run.workflowRun.status, locale === "zh")}
          </StatusBadge>
          {run.workflowRun.status === "running" ? (
            <ForgeButton
              variant="secondary"
              onClick={() =>
                void onCancel(
                  run.workflowRun.taskId,
                  run.workflowRun.id
                )
              }
              type="button"
            >
              {locale === "zh" ? "中止运行" : "Cancel Run"}
            </ForgeButton>
          ) : null}
          </div>

          <div className="workflow-run-detail-node-list">
          {orderedNodeRuns.map((nodeRun, index) => {
            const nodeDefinition = templateNodesById.get(nodeRun.nodeId);
            const dependencies =
              nodeDefinition?.dependsOn.length
                ? nodeDefinition.dependsOn
                : nodeRun.dependsOn;
            const dependencySummaries = dependencies.map((dependencyId) => {
              const dependencyRun = orderedNodeRuns.find(
                (candidate) => candidate.nodeId === dependencyId
              );

              return dependencyRun
                ? `${dependencyId} · ${getStatusText(dependencyRun.status, locale === "zh")}`
                : dependencyId;
            });
            const inputs = nodeDefinition?.inputs ?? [];
            const outputs =
              nodeDefinition?.outputs.map(getWorkflowOutputLabel) ?? [];
            const uses = nodeDefinition?.uses ?? [];
            const criteria = nodeDefinition?.exit.criteria ?? [];
            const instructionText =
              nodeDefinition?.instruction?.text ??
              nodeDefinition?.instruction?.ref ??
              "";

            return (
              <article
                className={`workflow-run-detail-node ${
                  progress.focusNodeRun?.id === nodeRun.id
                    ? "workflow-run-detail-node-active"
                    : ""
                }`}
                key={nodeRun.id}
              >
                <div className="workflow-run-detail-node-header">
                  <div className="workflow-run-detail-node-title">
                    <span className="workflow-run-detail-node-index">
                      {index + 1}
                    </span>
                    <h3>{nodeRun.nodeId}</h3>
                  </div>
                  <div className="workflow-run-detail-node-status">
                    {typeof nodeRun.attemptCount === "number" &&
                    nodeRun.attemptCount > 0 ? (
                      <StatusBadge showBeacon={false}>
                        {locale === "zh"
                          ? `第 ${nodeRun.attemptCount} 次尝试`
                          : `Attempt #${nodeRun.attemptCount}`}
                      </StatusBadge>
                    ) : null}
                    <StatusBadge tone={getNodeRunTone(nodeRun.status)}>
                      {getStatusText(nodeRun.status, locale === "zh")}
                    </StatusBadge>
                  </div>
                </div>

                <div className="workflow-run-detail-grid">
                  <section>
                    <h4>{t.workspace.workflowRunInputsLabel}</h4>
                    <p>
                      {inputs.length > 0
                        ? inputs.join(", ")
                        : t.workspace.workflowRunNoNodeMetadata}
                    </p>
                  </section>
                  <section>
                    <h4>{t.workspace.workflowRunOutputsLabel}</h4>
                    <p>
                      {outputs.length > 0
                        ? outputs.join(", ")
                        : t.workspace.workflowRunNoNodeMetadata}
                    </p>
                  </section>
                  <section>
                    <h4>{t.workspace.workflowRunDependsOnLabel}</h4>
                    <p>
                      {dependencySummaries.length > 0
                        ? dependencySummaries.join(", ")
                        : t.workspace.noDependency}
                    </p>
                  </section>
                  <section>
                    <h4>{t.workspace.workflowRunUsesLabel}</h4>
                    <p>
                      {uses.length > 0
                        ? uses.join(", ")
                        : t.workspace.workflowRunNoNodeMetadata}
                    </p>
                  </section>
                </div>

                {instructionText || criteria.length > 0 ? (
                  <div className="workflow-run-detail-definition">
                    {instructionText ? (
                      <section>
                        <h4>{t.workspace.workflowRunInstructionLabel}</h4>
                        <p>{instructionText}</p>
                      </section>
                    ) : null}
                    {criteria.length > 0 ? (
                      <section>
                        <h4>{t.workspace.workflowRunExitCriteriaLabel}</h4>
                        <ul>
                          {criteria.map((criterion) => (
                            <li key={criterion}>{criterion}</li>
                          ))}
                        </ul>
                      </section>
                    ) : null}
                  </div>
                ) : null}

                <section className="workflow-run-detail-trace">
                  <h4>{t.workspace.workflowRunProcessLabel}</h4>
                  <dl>
                    <div>
                      <dt>{t.workspace.workflowRunNodeRunIdLabel}</dt>
                      <dd>{nodeRun.id}</dd>
                    </div>
                    <div>
                      <dt>{t.workspace.workflowRunUpdatedAtLabel}</dt>
                      <dd>{formatManagementTimestamp(nodeRun.updatedAt)}</dd>
                    </div>
                  </dl>
                  {nodeRun.errorMessage ? (
                    <div className="workflow-run-detail-trace-block workflow-run-detail-trace-error">
                      <strong>{t.workspace.workflowRunErrorLabel}</strong>
                      <pre>{nodeRun.errorMessage}</pre>
                    </div>
                  ) : null}
                  {nodeRun.output ? (
                    <div className="workflow-run-detail-trace-block">
                      <strong>{t.workspace.workflowRunOutputLabel}</strong>
                      <pre>{nodeRun.output}</pre>
                    </div>
                  ) : null}
                  {!nodeRun.errorMessage && !nodeRun.output ? (
                    <p>{getWorkflowRunNoProcessDetailsMessage(nodeRun, t)}</p>
                  ) : null}
                  {nodeRun.verificationOutput ? (
                    <div className="workflow-run-detail-trace-block">
                      <strong>
                        {locale === "zh"
                          ? "自动化验证与 Evaluator 结论"
                          : "Verification & Evaluator Result"}
                      </strong>
                      <pre>{nodeRun.verificationOutput}</pre>
                    </div>
                  ) : null}
                  {nodeRun.status === "reviewing" ? (
                    <div className="workflow-run-detail-retry-panel">
                      <div className="detail-review-controls">
                        <strong>
                          {locale === "zh"
                            ? "当前节点等待人工评审"
                            : "Node awaiting human review"}
                        </strong>
                        <ForgeInput
                          onChange={(event) =>
                            onFeedbackChange(nodeRun.id, event.target.value)
                          }
                          placeholder={
                            locale === "zh"
                              ? "填写评审意见（打回时将自动注入下一次重试）"
                              : "Review feedback (injected into next retry if changes requested)"
                          }
                          type="text"
                          value={feedback[nodeRun.id] ?? ""}
                        />
                      </div>
                      <div className="integration-card-actions">
                        <ForgeButton variant="ember"
                          onClick={() =>
                            void onReview(
                              run.workflowRun.taskId,
                              run.workflowRun.id,
                              nodeRun.id,
                              "approve",
                              feedback[nodeRun.id]
                            )
                          }
                          type="button"
                        >
                          {locale === "zh" ? "评审通过" : "Approve"}
                        </ForgeButton>
                        <ForgeButton
                          variant="secondary"
                          onClick={() =>
                            void onReview(
                              run.workflowRun.taskId,
                              run.workflowRun.id,
                              nodeRun.id,
                              "request_changes",
                              feedback[nodeRun.id]
                            )
                          }
                          type="button"
                        >
                          {locale === "zh" ? "打回并重跑" : "Request Changes"}
                        </ForgeButton>
                      </div>
                    </div>
                  ) : null}
                  {nodeRun.status === "failed" || nodeRun.status === "blocked" ? (
                    <div className="workflow-run-detail-retry-panel">
                      <div>
                        <strong>{t.workspace.retryWorkflowNodeTitle}</strong>
                        <p>{t.workspace.retryWorkflowNodeHelp}</p>
                      </div>
                      <ForgeButton variant="secondary"
                        className="workflow-run-retry-button"
                        disabled={retryingNodeRunIds.has(nodeRun.id)}
                        onClick={() =>
                          void onRetry(
                            run.workflowRun.taskId,
                            run.workflowRun.id,
                            nodeRun.id
                          )
                        }
                        type="button"
                      >
                        {retryingNodeRunIds.has(nodeRun.id)
                          ? t.workspace.retryingWorkflowNode
                          : t.workspace.retryWorkflowNode}
                      </ForgeButton>
                    </div>
                  ) : null}
                </section>
              </article>
            );
          })}
          </div>
        </div>
      </MotionModalPanel>
    </MotionModalBackdrop>
  );
}
