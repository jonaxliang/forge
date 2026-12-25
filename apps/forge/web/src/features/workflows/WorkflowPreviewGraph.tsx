import type { WorkflowFile, WorkflowNode } from "@forge/sdk";
import { ForgeButton, ForgeDetails, ForgeSummary, StatusBadge } from "@forge/ui";
import { useId, useState } from "react";
import type { Messages } from "../../i18n/messages";
import { WorkspaceIcon } from "../../shared/components/WorkspaceIcon";
import { getWorkflowOutputLabel } from "./templates";
import { workflowLayers } from "./workflow-dag-layout";

function LayerEdges({ from, to }: { from: WorkflowNode[]; to: WorkflowNode[] }) {
  // Each slot takes the same share of its column, regardless of the number of branches.
  return (
    <svg className="workflow-dag-edges" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      {to.flatMap((target, i) => from.map((source, j) => {
        if (!target.dependsOn.includes(source.id)) return null;
        const start = (j + 0.5) * 100 / from.length;
        const end = (i + 0.5) * 100 / to.length;
        return (
          <path key={source.id + ":" + target.id} vectorEffect="non-scaling-stroke"
            d={`M0 ${start} C50 ${start}, 50 ${end}, 100 ${end}`} />
        );
      }))}
    </svg>
  );
}

function WorkflowResources({ preview, t }: { preview: WorkflowFile; t: Messages }) {
  const copy = t.templatePage;
  const groups = [
    { label: copy.inputsLabel, items: preview.inputs?.map(input => input.id) },
    { label: copy.skillsLabel, items: preview.skills?.map(skill => skill.ref) },
    { label: copy.agentRolesLabel, items: preview.agents?.map(agent => agent.role) },
    { label: copy.artifactTypesLabel, items: [...new Set(preview.artifacts?.map(artifact => artifact.type))] }
  ].filter(group => group.items?.length);
  if (!groups.length) return null;

  return (
    <ForgeDetails className="workflow-resources">
      <ForgeSummary>
        {copy.templateResources}
        {groups.map(({ label, items }) => <span key={label}>{label} {items.length}</span>)}
      </ForgeSummary>
      <dl>
        {groups.map(({ label, items }) => (
          <div key={label}><dt>{label}</dt><dd>{items.join(", ")}</dd></div>
        ))}
      </dl>
    </ForgeDetails>
  );
}

export function WorkflowPreviewGraph({
  preview, labels, t
}: {
  preview: WorkflowFile;
  labels?: Record<string, string>;
  t: Messages;
}) {
  const copy = t.templatePage;
  const detailId = useId();
  const [selectedId, setSelectedId] = useState("");
  const layers = workflowLayers(preview);
  const ordered = layers.flat();
  const selected = ordered.find(node => node.id === selectedId) ?? ordered[0];
  if (!selected) return <p>{copy.noPreviewTitle}</p>;

  const predecessors = new Set(ordered.flatMap(node => node.dependsOn ?? []));
  const indices = new Map(ordered.map((node, i) => [node.id, String(i + 1).padStart(2, "0")]));
  const stacked = layers.length > 5 || layers.some((layer, i) =>
    layer.length > 2 || layer.some(node => node.dependsOn?.some(id =>
      !layers[i - 1]?.some(parent => parent.id === id)
    ))
  );
  const paths = new Map(preview.artifacts?.map(artifact => ["artifact:" + artifact.id, artifact.path]));
  const fileName = (ref: string) => paths.get(ref) ?? ref;
  const outputs = (node: WorkflowNode) => (node.outputs ?? []).map(getWorkflowOutputLabel).map(fileName);
  const label = (id: string) => labels?.[id] ?? id;
  const dependencies = (node: WorkflowNode) => (node.dependsOn ?? []).map(label).join(", ");
  const exit = selected.exit;
  const values = [
    [t.workspace.workflowRunDependsOnLabel, dependencies(selected) || t.workspace.noDependency],
    [copy.nodeInputsLabel, selected.inputs?.map(fileName).join(", ")],
    [t.workspace.workflowRunOutputsLabel, outputs(selected).join(", ") || copy.noOutputs],
    [copy.skillsLabel, selected.uses?.join(", ")],
    [copy.reviewLabel, copy.reviewModes[exit?.review ?? "model"]],
    [copy.builderRetriesLabel, copy.retryBudget(exit?.maxRetries ?? 0)]
  ];

  return (
    <div className="workflow-preview-graph">
      <div className="workflow-preview-caption">
        <strong>{copy.templateSummary(ordered.length)}</strong>
        <span>{copy.previewDescription}</span>
      </div>
      <div className="workflow-preview-content" data-stacked={stacked}>
        <div className="workflow-dag-map" role="group" aria-label={copy.previewGraphLabel}>
          <div className="workflow-dag-layers">
            {layers.map((layer, i) => (
              <div key={i} className="workflow-dag-layer">
                {!stacked && i > 0 && <LayerEdges from={layers[i - 1]} to={layer} />}
                {layer.map(node => {
                  const files = outputs(node);
                  const start = !node.dependsOn?.length;
                  const terminal = !predecessors.has(node.id);
                  const human = node.humanReview?.required || node.exit?.review === "human";
                  const relation = start ? copy.startNodeBadge : copy.dependsOn(dependencies(node));
                  return (
                    <div className="workflow-dag-slot" key={node.id}>
                      <ForgeButton
                        variant="custom"
                        className="workflow-dag-node"
                        aria-pressed={selected.id === node.id}
                        aria-controls={detailId}
                        aria-label={[label(node.id), relation, terminal && copy.endNodeBadge, human && copy.humanReviewRequired].filter(Boolean).join(", ")}
                        onClick={() => setSelectedId(node.id)}
                      >
                        <span className="workflow-step-index">{indices.get(node.id)}</span>
                        <strong>{label(node.id)}</strong>
                        <span className="workflow-step-file">{files.join(", ") || node.type}</span>
                        {stacked && !start && <span className="workflow-step-relation">{relation}</span>}
                        {(start || terminal || human) && (
                          <span className="workflow-step-marker" data-human={human}>
                            {human ? copy.humanReviewLabel : start ? copy.startPointLabel : copy.endPointLabel}
                          </span>
                        )}
                      </ForgeButton>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
        <section className="workflow-step-detail" id={detailId} aria-live="polite">
          <header>
            <h3>{label(selected.id)}</h3>
            <span>{labels && `${selected.id} · `}{selected.type}</span>
            {selected.humanReview?.required && (
              <StatusBadge tone="warning" showBeacon={false}>{copy.humanReviewRequired}</StatusBadge>
            )}
          </header>
          {selected.description && <p>{selected.description}</p>}
          {selected.humanReview?.reason && <p>{selected.humanReview.reason}</p>}
          <dl>
            {values.map(([key, value]) => (
              <div key={key}><dt>{key}</dt><dd>{value || t.workspace.workflowRunNoNodeMetadata}</dd></div>
            ))}
          </dl>
          {!!exit?.criteria?.length && (
            <div className="workflow-step-criteria">
              <h4><WorkspaceIcon name="checklist" />{copy.exitCriteriaLabel}</h4>
              {exit.criteria.map((criterion, index) => (
                <p key={index}>{labels ? copy.builtinCriteria?.[criterion] ?? criterion : criterion}</p>
              ))}
            </div>
          )}
          {!!exit?.verifyCommands?.length && (
            <div><h4>{copy.verifyCommands}</h4>{exit.verifyCommands.map((command, i) => <code key={i}>{command}</code>)}</div>
          )}
        </section>
      </div>
      <WorkflowResources preview={preview} t={t} />
    </div>
  );
}
