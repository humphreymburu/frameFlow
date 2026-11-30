import type { NodeKind, PortValueType } from "@frameflow/contracts";

/**
 * One port on a node, i.e. one handle an edge can attach to.
 *
 * A port says *what kind of value travels over the wire*, not what shape the handler sees.
 * `PortValueType` is deliberately coarse ("video", not "VideoClip") so a saved workflow stays
 * valid when the runtime keeps the same medium but changes the payload shape.
 */
export interface PortSpec {
  readonly valueType: PortValueType;
  /**
   * `true` when an edge may be omitted and the node still runs; `undefined` means required.
   * Only `compose.narration` is optional in the MVP - a silent video still exports.
   */
  readonly optional?: boolean;
}

export interface NodePorts {
  readonly inputs: { readonly [handle: string]: PortSpec };
  readonly outputs: { readonly [handle: string]: PortSpec };
}

/**
 * The table must cover every `NodeKind` and nothing else. Writing it as a mapped type means
 * adding a kind to `NodeIOTable` breaks the build here until this table is updated, instead of
 * failing later inside the compiler with a `undefined` port lookup.
 */
export type NodePortTable = { readonly [K in NodeKind]: NodePorts };

/**
 * The static wiring of the graph: which handles each node kind offers, and what flows through.
 *
 * The graph shape is:
 *
 *   brief -> script -> scenes --+--> videoGenerate -> video --+
 *                               |                             +--> compose -> video -> export -> file
 *                               +--> voiceGenerate -> audio --+
 *
 * `as const` keeps every port name and value type as a literal, so `getPorts("script").inputs`
 * is keyed by `"brief"` rather than by `string`; `satisfies` still checks the whole table
 * against `NodePortTable`. Without the assertion, a typo like `valueType: "vidoe"` would widen
 * to `string` and pass unnoticed.
 */
export const nodePorts = {
  script: {
    inputs: { brief: { valueType: "text" } },
    outputs: { scenes: { valueType: "scene-list" } },
  },
  videoGenerate: {
    // Fan-out happens here: one scenes port feeds every scene to this node.
    inputs: { scenes: { valueType: "scene-list" } },
    outputs: { video: { valueType: "video" } },
  },
  voiceGenerate: {
    inputs: { scenes: { valueType: "scene-list" } },
    outputs: { audio: { valueType: "audio" } },
  },
  compose: {
    // Fan-in happens here: many clips plus an optional narration track.
    inputs: {
      clips: { valueType: "video-list" },
      narration: { valueType: "audio", optional: true },
    },
    outputs: { video: { valueType: "video" } },
  },
  export: {
    inputs: { video: { valueType: "video" } },
    // "file" is still a video value; the path/URL lives in the handler's output, not the port.
    outputs: { file: { valueType: "video" } },
  },
} as const satisfies NodePortTable;

/**
 * Look up one kind's ports. The generic keeps the narrow type: `getPorts("script")` is the
 * script entry, not the union of all five, so callers can name a single handle without casts.
 */
export function getPorts<K extends NodeKind>(kind: K): (typeof nodePorts)[K] {
  return nodePorts[kind];
}
