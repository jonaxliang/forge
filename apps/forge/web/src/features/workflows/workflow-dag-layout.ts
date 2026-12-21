import type { WorkflowFile } from "@forge/sdk";

type WorkflowPreviewNode = WorkflowFile["nodes"][number];
type WorkflowDagCardKind = "start" | "node" | "end";
type WorkflowDagCard = {
  childCount: number;
  dependencyCount: number;
  id: string;
  isEntry: boolean;
  isTerminal: boolean;
  kind: WorkflowDagCardKind;
  node?: WorkflowPreviewNode;
  x: number;
  y: number;
};
type WorkflowDagEdge = {
  from: string;
  to: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
};
type WorkflowDagLayout = {
  cards: WorkflowDagCard[];
  edges: WorkflowDagEdge[];
  height: number;
  width: number;
};

const workflowDagCardWidth = 246;
const workflowDagCardHeight = 260;
const workflowDagColumnGap = 48;
const workflowDagRowGap = 14;
const workflowDagPadding = 18;

export function createWorkflowDagLayout(workflow: WorkflowFile): WorkflowDagLayout {
  const nodesById = new Map(workflow.nodes.map((node) => [node.id, node]));
  const childrenByNodeId = new Map<string, string[]>(
    workflow.nodes.map((node) => [node.id, []])
  );

  for (const node of workflow.nodes) {
    for (const dependency of node.dependsOn ?? []) {
      childrenByNodeId.get(dependency)?.push(node.id);
    }
  }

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

  for (const node of workflow.nodes) {
    getNodeLevel(node);
  }

  const maxWorkflowLevel = Math.max(...levelByNodeId.values(), 0);
  const workflowLayers = Array.from(
    { length: maxWorkflowLevel + 1 },
    () => [] as WorkflowPreviewNode[]
  );

  for (const node of workflow.nodes) {
    workflowLayers[getNodeLevel(node)]?.push(node);
  }

  const layoutLayers: Array<
    Array<{ id: string; kind: WorkflowDagCardKind; node?: WorkflowPreviewNode }>
  > = [
    [{ id: "__start", kind: "start" }],
    ...workflowLayers.map((layer) =>
      layer.map((node) => ({ id: node.id, kind: "node" as const, node }))
    ),
    [{ id: "__end", kind: "end" }]
  ];
  const maxRows = Math.max(...layoutLayers.map((layer) => layer.length), 1);
  const contentHeight =
    maxRows * workflowDagCardHeight + (maxRows - 1) * workflowDagRowGap;
  const height = workflowDagPadding * 2 + contentHeight;
  const width =
    workflowDagPadding * 2 +
    layoutLayers.length * workflowDagCardWidth +
    (layoutLayers.length - 1) * workflowDagColumnGap;
  const cards: WorkflowDagCard[] = [];

  layoutLayers.forEach((layer, columnIndex) => {
    const layerHeight =
      layer.length * workflowDagCardHeight +
      Math.max(layer.length - 1, 0) * workflowDagRowGap;
    const startY = workflowDagPadding + (contentHeight - layerHeight) / 2;

    layer.forEach((item, rowIndex) => {
      const dependencyCount =
        item.kind === "node" ? item.node?.dependsOn?.length ?? 0 : 0;
      const childCount =
        item.kind === "node"
          ? childrenByNodeId.get(item.id)?.length ?? 0
          : item.kind === "start"
            ? workflow.nodes.filter(
                (node) => (node.dependsOn ?? []).length === 0
              ).length
            : 0;

      cards.push({
        childCount,
        dependencyCount,
        id: item.id,
        isEntry: item.kind === "node" && dependencyCount === 0,
        isTerminal: item.kind === "node" && childCount === 0,
        kind: item.kind,
        node: item.node,
        x:
          workflowDagPadding +
          columnIndex * (workflowDagCardWidth + workflowDagColumnGap),
        y: startY + rowIndex * (workflowDagCardHeight + workflowDagRowGap)
      });
    });
  });

  const cardsById = new Map(cards.map((card) => [card.id, card]));
  const edges: WorkflowDagEdge[] = [];

  function addEdge(from: string, to: string) {
    const fromCard = cardsById.get(from);
    const toCard = cardsById.get(to);

    if (!fromCard || !toCard) {
      return;
    }

    edges.push({
      from,
      fromX: fromCard.x + workflowDagCardWidth,
      fromY: fromCard.y + workflowDagCardHeight / 2,
      to,
      toX: toCard.x,
      toY: toCard.y + workflowDagCardHeight / 2
    });
  }

  for (const node of workflow.nodes) {
    const dependencies = node.dependsOn ?? [];

    if (dependencies.length === 0) {
      addEdge("__start", node.id);
    } else {
      for (const dependency of dependencies) {
        addEdge(dependency, node.id);
      }
    }

    if ((childrenByNodeId.get(node.id)?.length ?? 0) === 0) {
      addEdge(node.id, "__end");
    }
  }

  return { cards, edges, height, width };
}
