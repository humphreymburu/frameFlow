import type { Workflow } from "@frameflow/contracts";

/** Kahn's algorithm: returns nodes grouped in layers that can run in parallel. */
export function topoLayers(wf: Workflow): string[][] {
  const indeg = new Map(wf.nodes.map((n) => [n.id, 0]));
  for (const e of wf.edges) indeg.set(e.target, (indeg.get(e.target) ?? 0) + 1);
  const layers: string[][] = [];
  let ready = [...indeg].filter(([, d]) => d === 0).map(([id]) => id);
  let seen = 0;
  while (ready.length) {
    layers.push(ready);
    seen += ready.length;
    const next: string[] = [];
    for (const id of ready)
      for (const e of wf.edges)
        if (e.source === id && indeg.set(e.target, indeg.get(e.target)! - 1).get(e.target) === 0)
          next.push(e.target);
    ready = next;
  }
  if (seen !== wf.nodes.length) throw new Error("Workflow contains a cycle");
  return layers;
}
