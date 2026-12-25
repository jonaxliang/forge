import type { WorkflowFile } from "@forge/sdk";

type WorkflowPreviewNode = WorkflowFile["nodes"][number];

export function workflowLayers(workflow: WorkflowFile): WorkflowPreviewNode[][] {
  const nodesById = new Map(workflow.nodes.map((node) => [node.id, node]));
  const levelByNodeId = new Map<string, number>();
  const resolving = new Set<string>();

  function getNodeLevel(node: WorkflowPreviewNode): number {
    const currentLevel = levelByNodeId.get(node.id);

    if (currentLevel !== undefined) {
      return currentLevel;
    }

    if (resolving.has(node.id)) {
      return 0;
    }

    resolving.add(node.id);

    const dependencyLevels = (node.dependsOn ?? [])
      .map((dependency) => nodesById.get(dependency))
      .filter((dependencyNode): dependencyNode is WorkflowPreviewNode =>
        Boolean(dependencyNode)
      )
      .map((dependencyNode) => getNodeLevel(dependencyNode) + 1);
    const nextLevel =
      dependencyLevels.length > 0 ? Math.max(...dependencyLevels) : 0;

    resolving.delete(node.id);
    levelByNodeId.set(node.id, nextLevel);

    return nextLevel;
  }

  const layers: WorkflowPreviewNode[][] = [];
  for (const node of workflow.nodes) {
    const level = getNodeLevel(node);
    (layers[level] ??= []).push(node);
  }
  return layers;
}

export function workflowStepSummary(workflow: WorkflowFile, labels?: Record<string, string>) {
  return workflowLayers(workflow).map(layer =>
    layer.map(node => labels?.[node.id] ?? node.id).join(" ∥ ")
  ).join(" → ");
}
