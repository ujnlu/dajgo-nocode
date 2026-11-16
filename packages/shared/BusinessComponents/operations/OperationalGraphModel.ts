import type {
  OperationalGraphEdge,
  OperationalGraphNode,
} from "./types";

export interface OperationalGraphModel {
  readonly nodes: readonly OperationalGraphNode[];
  readonly edges: readonly OperationalGraphEdge[];
}

export function createOperationalGraphModel(
  nodes: readonly OperationalGraphNode[],
  edges: readonly OperationalGraphEdge[],
): OperationalGraphModel {
  const nodeIds = new Set(nodes.map((node) => node.id));
  for (const edge of edges) {
    if (!nodeIds.has(edge.sourceId) || !nodeIds.has(edge.targetId)) {
      throw new Error(`${edge.id} references a missing node`);
    }
  }
  return Object.freeze({
    nodes: Object.freeze(nodes.map((node) => Object.freeze({ ...node }))),
    edges: Object.freeze(edges.map((edge) => Object.freeze({ ...edge }))),
  });
}
