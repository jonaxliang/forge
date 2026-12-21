import type { WorkflowFile } from "@forge/sdk";
import type { CSSProperties } from "react";
import type { getMessages } from "../../i18n";
import { createWorkflowDagLayout } from "./workflow-dag-layout";
import { getWorkflowOutputLabel } from "./templates";

function getWorkflowContractCountLabel(
  count: number,
  singular: string,
  plural: string
) {
  return count === 1 ? `1 ${singular}` : `${count} ${plural}`;
}

function getWorkflowContractValues(values: string[], fallback: string) {
  return values.length > 0 ? values.join(", ") : fallback;
}

export function WorkflowPreviewGraph({
  preview, title, t
}: {
  preview: WorkflowFile;
  title: string;
  t: ReturnType<typeof getMessages>;
}) {
  const workflowInputs = preview.inputs ?? [];
  const workflowSkills = preview.skills ?? [];
  const workflowAgents = preview.agents ?? [];
  const workflowArtifacts = preview.artifacts ?? [];
  const workflowArtifactTypes = [
    ...new Set(workflowArtifacts.map((artifact) => artifact.type))
  ];
  const workflowDagLayout = createWorkflowDagLayout(preview);

  return (
    <div
      aria-label={t.templatePage.previewGraphLabel}
      className="workflow-preview-graph"
    >
      <div className="workflow-preview-summary">
        <div>
          <strong>{title}</strong>
          <p>{t.templatePage.templateSummary(preview.nodes.length)}</p>
        </div>
      </div>
      <div className="workflow-contract-grid">
        <article className="workflow-contract-stat">
          <span>{t.templatePage.inputsLabel}</span>
          <strong>
            {getWorkflowContractCountLabel(
              workflowInputs.length,
              "input",
              "inputs"
            )}
          </strong>
          <p>
            {getWorkflowContractValues(
              workflowInputs.map((input) => input.id),
              t.templatePage.noOutputs
            )}
          </p>
        </article>
        <article className="workflow-contract-stat">
          <span>{t.templatePage.skillsLabel}</span>
          <strong>
            {getWorkflowContractCountLabel(
              workflowSkills.length,
              "skill",
              "skills"
            )}
          </strong>
          <p>
            {getWorkflowContractValues(
              workflowSkills.map((skill) => skill.ref),
              t.templatePage.noOutputs
            )}
          </p>
        </article>
        <article className="workflow-contract-stat">
          <span>{t.templatePage.agentRolesLabel}</span>
          <strong>
            {getWorkflowContractCountLabel(
              workflowAgents.length,
              "role",
              "roles"
            )}
          </strong>
          <p>
            {getWorkflowContractValues(
              workflowAgents.map((agent) => agent.role),
              t.templatePage.noOutputs
            )}
          </p>
        </article>
        <article className="workflow-contract-stat">
          <span>{t.templatePage.artifactTypesLabel}</span>
          <strong>
            {getWorkflowContractCountLabel(
              workflowArtifactTypes.length,
              "type",
              "types"
            )}
          </strong>
          <p>
            {getWorkflowContractValues(
              workflowArtifactTypes,
              t.templatePage.noOutputs
            )}
          </p>
        </article>
      </div>
      <div className="workflow-dag-map">
        <div
          className="workflow-dag-canvas"
          style={
            {
              "--workflow-dag-height": `${workflowDagLayout.height}px`,
              "--workflow-dag-width": `${workflowDagLayout.width}px`
            } as CSSProperties
          }
        >
          <svg
            aria-hidden="true"
            className="workflow-dag-edges"
            height={workflowDagLayout.height}
            viewBox={`0 0 ${workflowDagLayout.width} ${workflowDagLayout.height}`}
            width={workflowDagLayout.width}
          >
            <defs>
              <marker
                id="workflow-dag-arrow"
                markerHeight="8"
                markerWidth="8"
                orient="auto"
                refX="7"
                refY="4"
                viewBox="0 0 8 8"
              >
                <path d="M0 0L8 4L0 8Z"></path>
              </marker>
            </defs>
            {workflowDagLayout.edges.map((edge) => {
              const controlOffset = Math.max(
                36,
                Math.min(84, (edge.toX - edge.fromX) / 2)
              );
              const fromLabel =
                edge.from === "__start"
                  ? t.templatePage.startPointLabel
                  : edge.from;
              const toLabel =
                edge.to === "__end"
                  ? t.templatePage.endPointLabel
                  : edge.to;
              const path =
                `M ${edge.fromX} ${edge.fromY} ` +
                `C ${edge.fromX + controlOffset} ${edge.fromY}, ` +
                `${edge.toX - controlOffset} ${edge.toY}, ` +
                `${edge.toX} ${edge.toY}`;

              return (
                <path
                  aria-label={`${fromLabel} to ${toLabel}`}
                  d={path}
                  key={`${edge.from}-${edge.to}`}
                  markerEnd="url(#workflow-dag-arrow)"
                />
              );
            })}
          </svg>
          {workflowDagLayout.cards.map((card) => {
            const node = card.node;
            const nodeInputs = node?.inputs ?? [];
            const nodeOutputs = node?.outputs ?? [];
            const nodeSkills = node?.uses ?? [];
            const nodeDependencies = node?.dependsOn ?? [];
            const exitCriteriaCount = node?.exit?.criteria?.length ?? 0;
            const reviewMode = node?.exit?.review ?? "model";
            const retryBudget = node?.exit?.maxRetries ?? 0;
            const cardStyle = {
              left: `${card.x}px`,
              top: `${card.y}px`
            };

            if (card.kind !== "node") {
              const isStart = card.kind === "start";

              return (
                <article
                  className={`workflow-dag-card workflow-dag-card-${card.kind}`}
                  key={card.id}
                  style={cardStyle}
                >
                  <div className="workflow-node-index">
                    {isStart ? "S" : "E"}
                  </div>
                  <div className="workflow-node-copy">
                    <h3>
                      {isStart
                        ? t.templatePage.startPointLabel
                        : t.templatePage.endPointLabel}
                    </h3>
                    <p>
                      {isStart
                        ? t.templatePage.startPointDescription(card.childCount)
                        : t.templatePage.endPointDescription(
                            workflowDagLayout.cards.filter(
                              (item) => item.kind === "node" && item.isTerminal
                            ).length
                          )}
                    </p>
                  </div>
                </article>
              );
            }

            return (
              <article
                className="workflow-dag-card workflow-dag-card-node"
                key={card.id}
                style={cardStyle}
              >
                <div className="workflow-node-index">
                  {String(
                    preview.nodes.findIndex((item) => item.id === node?.id) +
                      1
                  ).padStart(2, "0")}
                </div>
                <div className="workflow-node-copy">
                  <div className="workflow-node-title-row">
                    <div>
                      <h3>{node?.id}</h3>
                      <span className="workflow-node-type-pill">
                        {node?.type}
                      </span>
                    </div>
                    <div className="workflow-node-badges">
                      {card.isEntry ? (
                        <span>{t.templatePage.startNodeBadge}</span>
                      ) : null}
                      {card.isTerminal ? (
                        <span>{t.templatePage.endNodeBadge}</span>
                      ) : null}
                    </div>
                  </div>
                  {node?.description ? (
                    <p className="workflow-node-description">
                      {node.description}
                    </p>
                  ) : null}
                  <div className="workflow-node-meta">
                    <span>
                      <strong>{t.templatePage.retryBudget(retryBudget)}</strong>
                    </span>
                    <span>
                      <strong>
                        {nodeOutputs.length > 0
                          ? nodeOutputs
                              .map(getWorkflowOutputLabel)
                              .join(", ")
                          : t.templatePage.noOutputs}
                      </strong>
                    </span>
                  </div>
                  <div className="workflow-node-kv-grid">
                    <span className="workflow-node-kv-label">
                      {t.templatePage.usesLabel}
                    </span>
                    <span>
                      {getWorkflowContractValues(
                        nodeSkills,
                        t.templatePage.noOutputs
                      )}
                    </span>
                    <span className="workflow-node-kv-label">
                      {t.templatePage.nodeInputsLabel}
                    </span>
                    <span>
                      {getWorkflowContractValues(
                        nodeInputs,
                        t.templatePage.noOutputs
                      )}
                    </span>
                    <span className="workflow-node-kv-label">
                      {t.templatePage.exitCriteriaLabel}
                    </span>
                    <span>
                      {getWorkflowContractCountLabel(
                        exitCriteriaCount,
                        "criterion",
                        "criteria"
                      )}
                    </span>
                    <span className="workflow-node-kv-label">
                      {t.templatePage.reviewLabel}
                    </span>
                    <span>{reviewMode}</span>
                    {node?.humanReview?.required ? (
                      <>
                        <span className="workflow-node-kv-label">
                          {t.templatePage.humanReviewLabel}
                        </span>
                        <span>{t.templatePage.humanReviewRequired}</span>
                      </>
                    ) : null}
                  </div>
                  <p className="workflow-node-dependency">
                    {nodeDependencies.length > 0
                      ? t.templatePage.dependsOn(nodeDependencies.join(", "))
                      : t.workspace.noDependency}
                  </p>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
}
