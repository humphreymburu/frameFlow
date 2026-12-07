import { assertNever } from "@frameflow/contracts";
import type {
  GraphWorkflow,
  NodeConfig,
  NodeKind,
  PortValueType,
  WorkflowEdge,
  WorkflowNode,
} from "@frameflow/contracts";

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
  readonly inputs: { 
    readonly [handle: string]: PortSpec };
  readonly outputs: { 
    readonly [handle: string]: PortSpec };
}

/**
 * The table must cover every `NodeKind` and nothing else. Writing it as a mapped type means
 * adding a kind to `NodeIOTable` breaks the build here until this table is updated, instead of
 * failing later inside the compiler with a `undefined` port lookup.
 */
export type NodePortTable = {
  readonly [K in NodeKind]: NodePorts;
};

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

/**
 * The kinds the port table defines, as a set. Typed over `unknown` so a string read out of JSON
 * can be tested without a cast, and derived from the table so a new kind cannot be forgotten.
 */
const NODE_KINDS: ReadonlySet<unknown> = new Set(Object.keys(nodePorts));

/** Is this a real node kind? Narrows `unknown`, which is all a parsed workflow gives us. */
export function isNodeKind(value: unknown): value is NodeKind {
  return NODE_KINDS.has(value);
}

/** `typeof x === "object"` also matches `null` and arrays; neither is a workflow. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

/** `NaN` and `Infinity` pass `typeof`, but never a real version number or canvas coordinate. */
function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Narrow `unknown` input to a workflow. Everything downstream (validation, topo sort, executor)
 * takes `GraphWorkflow`; this is the single boundary where user-authored JSON becomes one.
 *
 * Only shape is checked. Whether an edge points at a node that exists, whether its handles carry
 * matching value types, and whether the graph has a cycle are graph-level rules that run later.
 */
export function isWorkflow(value: unknown): value is GraphWorkflow {
  if (!isRecord(value)) return false;

  const { id, name, version, createdAt, updatedAt, nodes, edges } = value;

  return (
    isString(id) &&
    isString(name) &&
    isNumber(version) &&
    isString(createdAt) &&
    isString(updatedAt) &&
    Array.isArray(nodes) &&
    nodes.every(isWorkflowNode) &&
    Array.isArray(edges) &&
    edges.every(isWorkflowEdge)
  );
}

function isWorkflowNode(value: unknown): value is WorkflowNode {
  return (
    isRecord(value) &&
    isString(value.id) &&
    isPosition(value.position) &&
    isNodeConfig(value.config)
  );
}

/** Canvas coordinates. Both are numbers, so the node can be drawn where it was saved. */
function isPosition(value: unknown): value is WorkflowNode["position"] {
  return isRecord(value) && isNumber(value.x) && isNumber(value.y);
}

/**
 * Narrows `config` to the `NodeConfig` union. The discriminant is checked once, then the switch
 * checks only the settings that kind needs: `export` has none, `script` needs a model.
 *
 * The switch is exhaustive over `NodeKind`, so `assertNever` turns a newly added kind into a
 * compile error here instead of a guard that quietly rejects every config of that kind.
 */
function isNodeConfig(value: unknown): value is NodeConfig {
  if (!isRecord(value)) return false;

  const { kind } = value;
  if (!isNodeKind(kind)) return false;

  switch (kind) {
    case "script":
      return isString(value.model) && isNumber(value.targetSeconds);
    case "videoGenerate":
      return (
        isString(value.model) &&
        (value.aspectRatio === "16:9" || value.aspectRatio === "9:16")
      );
    case "voiceGenerate":
      return isString(value.voice) && isNumber(value.speed);
    case "compose":
      return value.resolution === "720p" || value.resolution === "1080p";
    case "export":
      return true;
    default:
      return assertNever(kind);
  }
}

/**
 * An edge only has to *name* its endpoints here. Whether those ids exist, and whether the
 * source and target handles carry the same value type, is port validation and runs later.
 */
function isWorkflowEdge(value: unknown): value is WorkflowEdge {
  return (
    isRecord(value) &&
    isString(value.sourceNodeId) &&
    isString(value.sourceHandle) &&
    isString(value.targetNodeId) &&
    isString(value.targetHandle)
  );
}
