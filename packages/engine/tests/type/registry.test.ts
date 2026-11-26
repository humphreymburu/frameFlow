/**
 * Part C acceptance checks for the node handler registry.
 *
 * Two kinds of check live here:
 *   - compile-time: calls marked (later) with @ts-expect-error must NOT compile. If one starts
 *     compiling, tsc fails with "Unused '@ts-expect-error' directive", so the check is enforced
 *     by the build rather than by comment.
 *   - run time: node:test cases for duplicate registration and missing lookups.
 *
 * Run the type half with `pnpm exec tsc --noEmit` in packages/engine, and the run-time half with
 * `pnpm exec tsx --test tests/type/registry.test.ts`.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import type {
  ExecutionContext,
  NodeInput,
  NodeOutput,
  TypedHandlers,
} from "@frameflow/contracts";
import { clearRegistry, getHandler, registerNode } from "../../src/registry";

const ctx: ExecutionContext = {
  runId: "run-1",
  nodeId: "node-1",
  signal: new AbortController().signal,
};

/** Mock catalog, carried over from the deleted src/scratch.ts. */
export const catalog: TypedHandlers = {
  script: async () => ({ scenes: [] }),
  videoGenerate: async ({ scene }) => ({
    clip: {
      id: `clip-${scene.index}`,
      sceneIndex: scene.index,
      url: "",
      durationSeconds: scene.durationSeconds,
    },
  }),
  voiceGenerate: async ({ scene }) => ({
    audio: {
      id: `audio-${scene.index}`,
      sceneIndex: scene.index,
      url: "",
      durationSeconds: scene.durationSeconds,
    },
  }),
  compose: async ({ clips }) => ({
    url: "file:///out.mp4",
    durationSeconds: clips.reduce((total, clip) => total + clip.durationSeconds, 0),
  }),
  export: async ({ clip }) => ({ filePath: `/out/${clip.id}.mp4` }),
};

/**
 * Never called - exists only so tsc checks the two registerNode calls below. Keeping them out of
 * a test body means a wrong registration can never touch the shared store at run time.
 */
function compileTimeOnly(): void {
  // @ts-expect-error videoGenerate must return { clip: VideoClip }; an audio-shaped output is rejected
  registerNode("videoGenerate", async () => ({
    audio: { id: "mock-audio", sceneIndex: 0, url: "", durationSeconds: 1 },
  }));

  // @ts-expect-error "nope" is not a key of NodeIOTable, so it cannot satisfy K extends NodeKind
  registerNode("nope", async () => ({}));
}
void compileTimeOnly;

describe("registry: types", () => {
  it("getHandler(\"script\") is exactly NodeHandler<\"script\">, with no cast", async () => {
    registerNode("script", catalog.script);

    // Assigning to the explicit handler type fails if getHandler widens to a union of handlers.
    const handler: (
      input: NodeInput<"script">,
      ctx: ExecutionContext,
    ) => Promise<NodeOutput<"script">> = getHandler("script");

    const output = await handler({ topic: "a fox in the snow" }, ctx);
    const scenes: NodeOutput<"script">["scenes"] = output.scenes;

    assert.ok(Array.isArray(scenes));
  });
});

describe("registry: run time", () => {
  beforeEach(() => {
    clearRegistry();
  });

  it("registers the whole catalog and hands each handler back", () => {
    registerNode("script", catalog.script);
    registerNode("videoGenerate", catalog.videoGenerate);
    registerNode("voiceGenerate", catalog.voiceGenerate);
    registerNode("compose", catalog.compose);
    registerNode("export", catalog.export);

    assert.equal(getHandler("script"), catalog.script);
    assert.equal(getHandler("export"), catalog.export);
  });

  it("throws when the same kind is registered twice, naming the kind", () => {
    registerNode("script", catalog.script);

    assert.throws(
      () => registerNode("script", catalog.script),
      /Node kind "script" is already registered/,
    );
  });

  it("throws for a kind that was never registered, naming the kind", () => {
    assert.throws(() => getHandler("compose"), /Node kind "compose" is not registered/);
  });
});
