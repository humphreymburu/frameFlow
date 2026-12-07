/** The minimum a node must expose to be ordered. */
export interface TopologyNode {
  readonly id: string;
}

export interface TopologyEdge {
  readonly source: string;
  readonly target: string;
}


export class GraphCycleError extends Error {
  readonly nodeIds: readonly string[];

  constructor(nodeIds: readonly string[]) {
    super(`Workflow contains a cycle involving: ${nodeIds.join(", ")}`);
    this.name = "GraphCycleError";
    this.nodeIds = nodeIds;
  }
}

export function topoLayers(
  nodes: readonly TopologyNode[],
  edges: readonly TopologyEdge[],
): string[][] {
  const ids: string[] = [];
  const index = new Map<string, number>();

  for (const node of nodes) {
    if (index.has(node.id)) continue;
    index.set(node.id, ids.length);
    ids.push(node.id);
  }

  const indegree = new Array<number>(ids.length).fill(0);
  const outgoing: number[][] = ids.map(() => []);

  for (const edge of edges) {
    const source = index.get(edge.source);
    const target = index.get(edge.target);
    if (source === undefined || target === undefined) continue;

    outgoing[source]!.push(target);
    indegree[target] = (indegree[target] ?? 0) + 1;
  }

  const remaining = new Set<number>(ids.map((_, i) => i));
  const layers: string[][] = [];

  while (remaining.size > 0) {
    const layer: number[] = [];
    for (const i of [...remaining].sort((a, b) => a - b)) {
      if ((indegree[i] ?? 0) === 0) layer.push(i);
    }

    // Every remaining node still has an unmet dependency, so the unmet dependencies form a cycle.
    if (layer.length === 0) {
      const stuck = [...remaining].sort((a, b) => a - b).map((i) => ids[i]!);
      throw new GraphCycleError(stuck);
    }

    layers.push(layer.map((i) => ids[i]!));

    for (const i of layer) {
      remaining.delete(i);
      for (const target of outgoing[i]!) {
        indegree[target] = (indegree[target] ?? 0) - 1;
      }
    }
  }

  return layers;
}
