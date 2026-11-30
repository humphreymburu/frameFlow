/**
 * Part 4b acceptance checks for `isWorkflow`.
 *
 * The guard exists because a workflow arrives as `unknown`: either `JSON.parse` output from an
 * import, or a request body. TypeScript cannot prove a user-authored graph is valid, so the
 * boundary narrows it once, here, and everything downstream can trust `GraphWorkflow`.
 *
 * Only the *shape* is checked - that ids are strings, that `nodes` is an array, that each
 * `config.kind` is a real node kind. Whether the edges connect ports that actually exist, and
 * whether the graph is acyclic, is the compiler's job and is not tested here.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  GraphWorkflow,
  WorkflowEdge,
  WorkflowNode,
} from "@frameflow/contracts";
import { isWorkflow } from "../src/compiler";

const scriptNode: WorkflowNode = {
  id: "n-script",
  config: { kind: "script", model: "mock-llm", targetSeconds: 30 },
  position: { x: 0, y: 0 },
};
const videoNode: WorkflowNode = {
  id: "n-video",
  config: { kind: "videoGenerate", model: "mock-video", aspectRatio: "16:9" },
  position: { x: 200, y: 0 },
};
const voiceNode: WorkflowNode = {
  id: "n-voice",
  config: { kind: "voiceGenerate", voice: "mock-voice", speed: 1 },
  position: { x: 200, y: 100 },
};
const composeNode: WorkflowNode = {
  id: "n-compose",
  config: { kind: "compose", resolution: "1080p" },
  position: { x: 400, y: 0 },
};
const exportNode: WorkflowNode = {
  id: "n-export",
  config: { kind: "export" },
  position: { x: 600, y: 0 },
};

const scriptToVideo: WorkflowEdge = {
  sourceNodeId: "n-script",
  sourceHandle: "scenes",
  targetNodeId: "n-video",
  targetHandle: "scenes",
};

/** A complete, type-checked workflow. Every negative case below is a copy of this one. */
const validWorkflow: GraphWorkflow = {
  id: "wf-1",
  name: "Brief to MP4",
  version: 1,
  createdAt: "2026-11-30T09:00:00.000Z",
  updatedAt: "2026-11-30T09:05:00.000Z",
  nodes: [scriptNode, videoNode, voiceNode, composeNode, exportNode],
  edges: [
    scriptToVideo,
    {
      sourceNodeId: "n-video",
      sourceHandle: "video",
      targetNodeId: "n-compose",
      targetHandle: "clips",
    },
    {
      sourceNodeId: "n-compose",
      sourceHandle: "video",
      targetNodeId: "n-export",
      targetHandle: "video",
    },
  ],
};

describe("isWorkflow: what it accepts", () => {
  it("accepts a workflow that has been through JSON.parse", () => {
    // The real input is `unknown`, exactly like the string that came off the wire.
    const parsed: unknown = JSON.parse(JSON.stringify(validWorkflow));

    assert.equal(isWorkflow(parsed), true);
  });

  it("accepts a config that needs no settings beyond its kind", () => {
    assert.equal(isWorkflow({ ...validWorkflow, nodes: [exportNode] }), true);
  });
});

describe("isWorkflow: top-level shape", () => {
  it("rejects values that are not objects at all", () => {
    for (const value of [null, undefined, "workflow", 42, true, []]) {
      assert.equal(isWorkflow(value), false, `accepted ${JSON.stringify(value)}`);
    }
  });

  it("rejects a workflow that is missing a field", () => {
    const fields = ["id", "name", "version", "createdAt", "updatedAt", "nodes", "edges"];

    for (const field of fields) {
      const incomplete: Record<string, unknown> = { ...validWorkflow };
      delete incomplete[field];

      assert.equal(isWorkflow(incomplete), false, `accepted a workflow without ${field}`);
    }
  });

  it("rejects a field holding the wrong type", () => {
    for (const [field, wrong] of Object.entries({
      id: 42,
      name: null,
      version: "1",
      createdAt: 0,
      updatedAt: false,
    })) {
      const mutated: Record<string, unknown> = { ...validWorkflow, [field]: wrong };

      assert.equal(isWorkflow(mutated), false, `accepted ${field} = ${JSON.stringify(wrong)}`);
    }
  });

  it("rejects nodes or edges that are not arrays", () => {
    for (const field of ["nodes", "edges"]) {
      const mutated: Record<string, unknown> = { ...validWorkflow, [field]: { length: 0 } };

      assert.equal(isWorkflow(mutated), false, `accepted ${field} as an object`);
    }
  });
});

describe("isWorkflow: node shape", () => {
  it("rejects a node that is not an object", () => {
    for (const node of [42, null, "n-script", []]) {
      assert.equal(
        isWorkflow({ ...validWorkflow, nodes: [node] }),
        false,
        `accepted node ${JSON.stringify(node)}`,
      );
    }
  });

  it("rejects a node whose id is not a string", () => {
    assert.equal(isWorkflow({ ...validWorkflow, nodes: [{ ...scriptNode, id: 7 }] }), false);
  });

  it("rejects a node with a position that is not a pair of numbers", () => {
    for (const position of [{ x: 0 }, { x: 0, y: "0" }, "0,0", { x: Number.NaN, y: 0 }]) {
      assert.equal(
        isWorkflow({ ...validWorkflow, nodes: [{ ...scriptNode, position }] }),
        false,
        `accepted position ${JSON.stringify(position)}`,
      );
    }
  });

  it("rejects a config.kind that is not one of the real node kinds", () => {
    // "manualTrigger" ships in `NodeDef["type"]` but no handler or port table entry exists for it.
    for (const kind of ["manualTrigger", "nope", 42, undefined, ""]) {
      assert.equal(
        isWorkflow({ ...validWorkflow, nodes: [{ ...scriptNode, config: { kind } }] }),
        false,
        `accepted config.kind ${JSON.stringify(kind)}`,
      );
    }
  });

  it("rejects a config missing a field its kind requires", () => {
    const incompleteConfigs = [
      { kind: "script" },
      { kind: "script", model: "mock-llm" },
      { kind: "script", model: "mock-llm", targetSeconds: "30" },
      { kind: "videoGenerate", model: "mock-video", aspectRatio: "4:3" },
      { kind: "videoGenerate", aspectRatio: "16:9" },
      { kind: "voiceGenerate", voice: "mock-voice" },
      { kind: "compose", resolution: "4k" },
    ];

    for (const config of incompleteConfigs) {
      assert.equal(
        isWorkflow({ ...validWorkflow, nodes: [{ ...scriptNode, config }] }),
        false,
        `accepted config ${JSON.stringify(config)}`,
      );
    }
  });

  it("rejects a config that is not an object", () => {
    for (const config of ["script", 42, null]) {
      assert.equal(
        isWorkflow({ ...validWorkflow, nodes: [{ ...scriptNode, config }] }),
        false,
        `accepted config ${JSON.stringify(config)}`,
      );
    }
  });
});

describe("isWorkflow: edge shape", () => {
  it("rejects an edge that is not an object", () => {
    for (const edge of [42, null, "n-script -> n-video"]) {
      assert.equal(
        isWorkflow({ ...validWorkflow, edges: [edge] }),
        false,
        `accepted edge ${JSON.stringify(edge)}`,
      );
    }
  });

  it("rejects an edge missing a handle", () => {
    const { targetHandle: _dropped, ...withoutTarget } = scriptToVideo;

    assert.equal(isWorkflow({ ...validWorkflow, edges: [withoutTarget] }), false);
  });

  it("rejects an edge whose endpoints are not strings", () => {
    for (const field of ["sourceNodeId", "sourceHandle", "targetNodeId", "targetHandle"]) {
      assert.equal(
        isWorkflow({ ...validWorkflow, edges: [{ ...scriptToVideo, [field]: 7 }] }),
        false,
        `accepted ${field} = 7`,
      );
    }
  });
});
