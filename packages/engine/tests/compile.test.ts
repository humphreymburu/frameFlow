/**
 * `compile()` acceptance checks.
 *
 * `isWorkflow` checks *shape*; these tests check *meaning*. Each case starts from the intended
 * pipeline and breaks exactly one rule, so the expected diagnostic is unambiguous:
 *
 *   brief(external) -> script -> scenes --+--> videoGenerate -> video --+
 *                                         |                            +--> compose -> video -> export -> file
 *                                         +--> voiceGenerate -> audio --+
 *
 * The video -> video-list wire is the fan-in rule: a list port accepts many element values
 * (`video`), or one whole list, but not both at once.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  GraphWorkflow,
  NodeConfig,
  WorkflowEdge,
  WorkflowNode,
} from "@frameflow/contracts";
import { compile, type CompiledWorkflow, type CompileError, type CompileResult } from "../src/compiler";

const node = (id: string, config: NodeConfig): WorkflowNode => ({
  id,
  config,
  position: { x: 0, y: 0 },
});

const edge = (
  sourceNodeId: string,
  sourceHandle: string,
  targetNodeId: string,
  targetHandle: string,
): WorkflowEdge => ({ sourceNodeId, sourceHandle, targetNodeId, targetHandle });

const workflow = (nodes: WorkflowNode[], edges: WorkflowEdge[]): GraphWorkflow => ({
  id: "wf-1",
  name: "Brief to MP4",
  version: 1,
  createdAt: "2026-11-30T09:00:00.000Z",
  updatedAt: "2026-11-30T09:05:00.000Z",
  nodes,
  edges,
});

const script = node("script", { kind: "script", model: "mock-llm", targetSeconds: 30 });
const video = node("video", { kind: "videoGenerate", model: "mock-video", aspectRatio: "16:9" });
const voice = node("voice", { kind: "voiceGenerate", voice: "mock-voice", speed: 1 });
const compose = node("compose", { kind: "compose", resolution: "1080p" });
const exporter = node("export", { kind: "export" });

/** The wiring shown in the diagram above. `script.brief` is external, so it has no edge. */
const pipelineEdges = [
  edge("script", "scenes", "video", "scenes"),
  edge("script", "scenes", "voice", "scenes"),
  edge("video", "video", "compose", "clips"),
  edge("voice", "audio", "compose", "narration"),
  edge("compose", "video", "export", "video"),
];

const pipeline = () =>
  workflow([script, video, voice, compose, exporter], [...pipelineEdges]);

function errorsOf(result: CompileResult): readonly CompileError[] {
  return result.ok ? [] : result.errors;
}

function codesOf(result: CompileResult): string[] {
  return errorsOf(result).map((error) => error.code);
}

function compiled(result: CompileResult): CompiledWorkflow {
  assert.equal(result.ok, true, `expected success, got: ${JSON.stringify(errorsOf(result))}`);
  if (!result.ok) throw new Error("unreachable");
  return result.compiled;
}

describe("compile: a sound graph", () => {
  it("accepts the intended brief -> script -> video/voice -> compose -> export pipeline", () => {
    const result = compile(pipeline());

    assert.deepEqual(compiled(result).layers, [
      ["script"],
      ["video", "voice"],
      ["compose"],
      ["export"],
    ]);
    assert.deepEqual(compiled(result).order, ["script", "video", "voice", "compose", "export"]);
    assert.deepEqual(errorsOf(result), []);
  });

  it("treats an external required input as satisfied without a wire", () => {
    // The pipeline never wires `script.brief`; nothing here may report it as missing.
    assert.ok(!codesOf(compile(pipeline())).includes("missing-required-input"));
  });

  it("allows the optional narration input to be omitted", () => {
    const withoutNarration = pipeline();
    withoutNarration.edges = pipelineEdges.filter(
      (candidate) => candidate.targetHandle !== "narration",
    );

    assert.equal(compile(withoutNarration).ok, true);
  });

  it("accepts many video elements fanning into one video-list port", () => {
    const secondVideo = node("video-2", {
      kind: "videoGenerate",
      model: "mock-video",
      aspectRatio: "9:16",
    });

    const result = compile(
      workflow(
        [script, video, secondVideo, compose, exporter],
        [
          edge("script", "scenes", "video", "scenes"),
          edge("script", "scenes", "video-2", "scenes"),
          edge("video", "video", "compose", "clips"),
          edge("video-2", "video", "compose", "clips"),
          edge("compose", "video", "export", "video"),
        ],
      ),
    );

    // Two `video` elements aggregate into `clips: video-list`; the optional narration is omitted.
    assert.equal(result.ok, true);
  });
});

describe("compile: node identity", () => {
  it("rejects duplicate node ids and names the id", () => {
    const result = compile(
      workflow([script, video, voice, compose, exporter, script], [...pipelineEdges]),
    );

    assert.deepEqual(codesOf(result), ["duplicate-node-id"]);
    assert.equal(errorsOf(result)[0]?.nodeId, "script");
  });

  it("rejects a node kind the port table does not know", () => {
    const bogus = node("bogus", { kind: "bogus" } as unknown as NodeConfig);
    const result = compile(workflow([bogus], []));

    assert.ok(codesOf(result).includes("unknown-node-kind"));
  });
});

describe("compile: edges", () => {
  it("rejects an edge that starts at a missing node", () => {
    const result = compile(
      workflow(
        [script, video, voice, compose, exporter],
        [...pipelineEdges, edge("ghost", "scenes", "video", "scenes")],
      ),
    );

    assert.deepEqual(codesOf(result), ["unknown-node"]);
    assert.equal(errorsOf(result)[0]?.nodeId, "ghost");
  });

  it("rejects an edge that ends at a missing node", () => {
    const result = compile(
      workflow(
        [script, video, voice, compose, exporter],
        [...pipelineEdges, edge("script", "scenes", "ghost", "video")],
      ),
    );

    assert.deepEqual(codesOf(result), ["unknown-node"]);
    assert.equal(errorsOf(result)[0]?.nodeId, "ghost");
  });

  it("rejects an unknown output handle and lists the real ones", () => {
    const result = compile(
      workflow(
        [script, video, voice, compose, exporter],
        [...pipelineEdges, edge("script", "screns", "video", "scenes")],
      ),
    );

    assert.deepEqual(codesOf(result), ["unknown-handle"]);
    assert.equal(errorsOf(result)[0]?.nodeId, "script");
    assert.equal(errorsOf(result)[0]?.handle, "screns");
    assert.match(errorsOf(result)[0]?.message ?? "", /scenes/);
  });

  it("rejects an unknown input handle", () => {
    const result = compile(
      workflow(
        [script, video, voice, compose, exporter],
        [...pipelineEdges, edge("script", "scenes", "video", "scene")],
      ),
    );

    assert.deepEqual(codesOf(result), ["unknown-handle"]);
    assert.equal(errorsOf(result)[0]?.nodeId, "video");
    assert.equal(errorsOf(result)[0]?.handle, "scene");
  });

  it("rejects a wire whose value types do not agree", () => {
    const result = compile(
      workflow(
        [script, video, voice, compose, exporter],
        [...pipelineEdges, edge("video", "video", "voice", "scenes")],
      ),
    );

    assert.ok(codesOf(result).includes("port-type-mismatch"));
    assert.match(
      errorsOf(result).find((error) => error.code === "port-type-mismatch")?.message ?? "",
      /scene-list.*video|video.*scene-list/,
    );
  });

  it("rejects two non-list wires into the same input", () => {
    const secondVideo = node("video-2", {
      kind: "videoGenerate",
      model: "mock-video",
      aspectRatio: "9:16",
    });

    const result = compile(
      workflow(
        [script, video, secondVideo, exporter],
        [
          edge("script", "scenes", "video", "scenes"),
          edge("script", "scenes", "video-2", "scenes"),
          edge("video", "video", "export", "video"),
          edge("video-2", "video", "export", "video"),
        ],
      ),
    );

    assert.deepEqual(codesOf(result), ["multiple-connections"]);
    assert.equal(errorsOf(result)[0]?.nodeId, "export");
    assert.equal(errorsOf(result)[0]?.handle, "video");
    assert.equal(errorsOf(result)[0]?.edgeIndex, 3);
  });
});

describe("compile: required inputs and outputs", () => {
  it("rejects a required input with no wire", () => {
    const result = compile(
      workflow(
        [script, video, voice, compose, exporter],
        pipelineEdges.filter((candidate) => candidate.targetHandle !== "clips"),
      ),
    );

    assert.deepEqual(codesOf(result), ["missing-required-input"]);
    assert.equal(errorsOf(result)[0]?.nodeId, "compose");
    assert.equal(errorsOf(result)[0]?.handle, "clips");
  });

  it("rejects a workflow with no export node", () => {
    const result = compile(
      workflow(
        [script, video],
        [edge("script", "scenes", "video", "scenes")],
      ),
    );

    assert.deepEqual(codesOf(result), ["no-export"]);
  });

  it("rejects an export that no entry node can reach", () => {
    const result = compile(
      workflow([video, exporter], [edge("video", "video", "export", "video")]),
    );

    assert.ok(codesOf(result).includes("unreachable-export"));
    assert.ok(codesOf(result).includes("missing-required-input"));
    assert.equal(
      errorsOf(result).find((error) => error.code === "unreachable-export")?.nodeId,
      "export",
    );
  });
});

describe("compile: cycles", () => {
  it("rejects a self-loop and names the node", () => {
    const result = compile(
      workflow(
        [script, video, voice, compose, exporter],
        [...pipelineEdges, edge("compose", "video", "compose", "clips")],
      ),
    );

    assert.deepEqual(codesOf(result), ["cycle"]);
    assert.match(errorsOf(result)[0]?.message ?? "", /compose/);
  });

  it("reports a cycle even when its wires also fail the port-type check", () => {
    // `video` -> `scenes` is a type mismatch, but cycle detection runs on the graph shape, so
    // both diagnostics must appear rather than the type error hiding the cycle.
    const a = node("a", { kind: "videoGenerate", model: "m", aspectRatio: "16:9" });
    const b = node("b", { kind: "videoGenerate", model: "m", aspectRatio: "16:9" });

    const result = compile(
      workflow(
        [a, b, exporter],
        [
          edge("a", "video", "b", "scenes"),
          edge("b", "video", "a", "scenes"),
          edge("a", "video", "export", "video"),
          edge("b", "video", "export", "video"),
        ],
      ),
    );

    assert.ok(codesOf(result).includes("cycle"));
    assert.match(errorsOf(result).find((error) => error.code === "cycle")?.message ?? "", /a, b/);
  });
});
