/**
 * Topological layering for a directed acyclic graph.
 *
 * A layer is every node that becomes runnable at the same time: first the nodes with no
 * dependencies, then the nodes whose dependencies were all in earlier layers, and so on.
 * `compile()` uses this both to reject cycles and to hand the worker a schedule where each
 * layer may run in parallel and `layers.flat()` is a valid node order.
 */

/** The minimum a node must expose to be ordered. */
export interface TopologyNode {
  readonly id: string;
}

/** A directed edge, written in the shape the ordering does not care about the rest of. */
export interface TopologyEdge {
  readonly source: string;
  readonly target: string;
}

/**
 * Thrown when the graph cannot be completely ordered. The nodes left over are exactly the
 * nodes that participate in (or are blocked behind) a cycle, which is what a user needs to see.
 */
export class GraphCycleError extends Error {
  readonly nodeIds: readonly string[];

  constructor(nodeIds: readonly string[]) {
    super(`Workflow contains a cycle involving: ${nodeIds.join(", ")}`);
    this.name = "GraphCycleError";
    this.nodeIds = nodeIds;
  }
}

/**
 * Layered topological sort (Kahn's algorithm).
 *
 * - Declaration order breaks ties, so the same workflow always produces the same layers.
 * - Duplicate node ids are collapsed to their first occurrence; `compile()` reports the
 *   duplicate before it gets here, so this function only needs a deterministic order.
 * - Edges whose endpoints are not in `nodes` are ignored. Shape and endpoint errors belong to
 *   `compile()`; this function only answers "what can run when".
 *
 * @throws {GraphCycleError} when not every node can be ordered.
 */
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
