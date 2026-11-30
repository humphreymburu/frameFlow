/**
 * Part 4a acceptance checks for the node port table.
 *
 * The table answers a different question from `NodeIOTable` in @frameflow/contracts:
 *   - `NodeIOTable` types the *values a handler receives and returns* at run time.
 *   - `nodePorts` describes the *handles a canvas edge may connect*, which is what the
 *     compiler validates before anything runs.
 * That is why script takes `brief: text` here but `{ topic: string }` there: the port table
 * names wires, not function arguments.
 *
 * Two kinds of check live here, same pattern as registry.test.ts:
 *   - compile-time: calls marked @ts-expect-error must NOT compile. If one starts compiling,
 *     tsc fails with "Unused '@ts-expect-error' directive", so the build enforces the check.
 *   - run time: node:test cases pinning the literal contents of the table.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { NodeKind, PortValueType } from "@frameflow/contracts";
import { getPorts, nodePorts, type NodePorts } from "../../src/compiler";

/** Every node kind, spelled out so a kind added to `NodeKind` shows up as a diff here. */
const ALL_KINDS = [
  "script",
  "videoGenerate",
  "voiceGenerate",
  "compose",
  "export",
] as const satisfies readonly NodeKind[];

/** The closed union, listed at run time so the table can be checked against it. */
const ALL_VALUE_TYPES = [
  "text",
  "scene-list",
  "video",
  "audio",
  "video-list",
] as const satisfies readonly PortValueType[];

/**
 * Never called - exists only so tsc checks the type-level assertions below. Keeping them out
 * of a test body means a broken assertion can never become a run-time failure.
 */
function compileTimeOnly(): void {
  type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
  type Expect<T extends true> = T;

  // The table covers exactly the five kinds: no kind missing, no stray key.
  type _CoversEveryKind = Expect<Equal<keyof typeof nodePorts, NodeKind>>;

  // `as const` keeps each port's literal name and literal value type, so the compiler can
  // reason about a single handle instead of the whole union.
  type _BriefIsText = Expect<
    Equal<(typeof nodePorts)["script"]["inputs"]["brief"]["valueType"], "text">
  >;
  type _ScenesIsSceneList = Expect<
    Equal<(typeof nodePorts)["script"]["outputs"]["scenes"]["valueType"], "scene-list">
  >;

  // A node read out of a workflow carries the whole union, not one literal. The lookup has to
  // stay usable there as well, even though it cannot narrow to a single node's handles.
  const anyKind: NodeKind = "videoGenerate";
  const unionValues: PortValueType[] = Object.values(getPorts(anyKind).inputs).map(
    (port) => port.valueType,
  );

  // @ts-expect-error the scenes port really is "scene-list"; it is not assignable to "video"
  const notVideo: "video" = nodePorts.script.outputs.scenes.valueType;

  // @ts-expect-error "manualTrigger" exists in NodeDef["type"] but is not a NodeKind
  nodePorts.manualTrigger;

  // @ts-expect-error compose has no "music" input handle
  nodePorts.compose.inputs.music;

  // @ts-expect-error a value type must be one of PortValueType; "scenes" is a typo
  const badSpec: NodePorts = { inputs: {}, outputs: { scenes: { valueType: "scenes" } } };

  void unionValues;
  void notVideo;
  void badSpec;
}
void compileTimeOnly;

describe("compiler: port table shape", () => {
  it("has an entry for every node kind, and nothing else", () => {
    assert.deepEqual(Object.keys(nodePorts).sort(), [...ALL_KINDS].sort());
  });

  it("gives every kind at least one output, and every port a known value type", () => {
    for (const kind of ALL_KINDS) {
      const ports = getPorts(kind);
      assert.ok(Object.keys(ports.outputs).length >= 1, `${kind} has no output port`);
      for (const spec of [...Object.values(ports.inputs), ...Object.values(ports.outputs)]) {
        assert.ok(
          ALL_VALUE_TYPES.includes(spec.valueType),
          `${kind} uses unknown value type "${spec.valueType}"`,
        );
      }
    }
  });

  it("hands back the exact table entry for the kind that was asked for", () => {
    assert.equal(getPorts("script"), nodePorts.script);
    assert.equal(getPorts("export"), nodePorts.export);
  });
});

describe("compiler: port table contents", () => {
  it("wires script brief(text) -> scenes(scene-list)", () => {
    assert.equal(getPorts("script").inputs.brief.valueType, "text");
    assert.equal(getPorts("script").outputs.scenes.valueType, "scene-list");
  });

  it("feeds the scene list into videoGenerate and voiceGenerate", () => {
    assert.equal(getPorts("videoGenerate").inputs.scenes.valueType, "scene-list");
    assert.equal(getPorts("videoGenerate").outputs.video.valueType, "video");

    assert.equal(getPorts("voiceGenerate").inputs.scenes.valueType, "scene-list");
    assert.equal(getPorts("voiceGenerate").outputs.audio.valueType, "audio");
  });

  it("composes a video list with an optional narration track", () => {
    assert.equal(getPorts("compose").inputs.clips.valueType, "video-list");
    assert.equal(getPorts("compose").inputs.narration.valueType, "audio");
    assert.equal(getPorts("compose").inputs.narration.optional, true);
    assert.equal(getPorts("compose").outputs.video.valueType, "video");
  });

  it("leaves every other input required, so only narration is skippable", () => {
    for (const kind of ALL_KINDS) {
      for (const [handle, spec] of Object.entries(getPorts(kind).inputs)) {
        const expected = kind === "compose" && handle === "narration";
        assert.equal(spec.optional ?? false, expected, `${kind}.${handle} optionality`);
      }
    }
  });

  it("exports video(video) -> file(video)", () => {
    assert.equal(getPorts("export").inputs.video.valueType, "video");
    assert.equal(getPorts("export").outputs.file.valueType, "video");
  });
});
