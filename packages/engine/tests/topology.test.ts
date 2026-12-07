/**
 * Layered topological sort.
 *
 * `topoLayers` is the scheduling primitive: one array per dependency level, each level sorted by
 * declaration order so the same workflow always compiles to the same schedule. It deliberately
 * ignores edges with unknown endpoints (that is a `compile()` diagnostic) and throws only for
 * the one problem it cannot represent: a cycle.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GraphCycleError, topoLayers } from "../src/topology";

const nodes = (...ids: string[]) => ids.map((id) => ({ id }));
const edge = (source: string, target: string) => ({ source, target });

describe("topoLayers", () => {
  it("returns one layer per dependency level", () => {
    assert.deepEqual(
      topoLayers(nodes("a", "b", "c", "d"), [edge("a", "b"), edge("b", "c"), edge("c", "d")]),
      [["a"], ["b"], ["c"], ["d"]],
    );
  });

  it("groups independent nodes into the same layer, in declaration order", () => {
    assert.deepEqual(
      topoLayers(nodes("script", "video", "voice", "compose"), [
        edge("script", "video"),
        edge("script", "voice"),
        edge("video", "compose"),
        edge("voice", "compose"),
      ]),
      [["script"], ["video", "voice"], ["compose"]],
    );
  });

  it("puts nodes with no edges in the first layer", () => {
    assert.deepEqual(topoLayers(nodes("a", "b"), []), [["a", "b"]]);
  });

  it("throws GraphCycleError naming the nodes that cannot be ordered", () => {
    assert.throws(
      () => topoLayers(nodes("a", "b", "c"), [edge("a", "b"), edge("b", "a")]),
      (error: unknown) =>
        error instanceof GraphCycleError && error.nodeIds.join(",") === "a,b",
    );
  });

  it("treats a self-loop as a cycle", () => {
    assert.throws(() => topoLayers(nodes("a"), [edge("a", "a")]), GraphCycleError);
  });

  it("ignores edges that reference unknown nodes", () => {
    assert.deepEqual(topoLayers(nodes("a"), [edge("a", "ghost"), edge("ghost", "a")]), [["a"]]);
  });

  it("collapses duplicate node ids to the first occurrence", () => {
    assert.deepEqual(topoLayers(nodes("a", "a", "b"), [edge("a", "b")]), [["a"], ["b"]]);
  });
});
