import { assertNever } from "@frameflow/contracts";
import type {
  GraphWorkflow,
  NodeConfig,
  NodeKind,
  PortValueType,
  WorkflowEdge,
  WorkflowNode,
} from "@frameflow/contracts";
import { GraphCycleError, topoLayers } from "./topology";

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
  /**
   * `true` when the value comes from outside the graph (the run request) instead of an edge.
   * `script.brief` is the only external input: a run starts with a creative brief, so no node
   * has to produce it. External inputs satisfy the "required input" rule without a wire, but
   * they are not optional - the caller still has to supply them.
   */
  readonly external?: boolean;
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
    outputs: { scenes: { valueType: "scene-list" } },
    inputs: { brief: { valueType: "text", external: true } },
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

/* ------------------------------------------------------------------------------------------------
 * compile(): graph-level validation
 *
 * `isWorkflow` answers "is this JSON shaped like a workflow?". `compile` answers "does this
 * workflow make sense?" - ids are unique, every edge lands on a real handle, the values on both
 * ends of a wire agree, every required input has a source, and the graph is an acyclic pipeline
 * that actually reaches an export.
 *
 * It returns diagnostics instead of throwing because the editor wants to show every problem at
 * once, not just the first one. `compile` succeeds only when the error list is empty.
 * ---------------------------------------------------------------------------------------------- */

/** A list port accepts many element values, or exactly one whole list. */
const LIST_ELEMENT: Partial<Record<PortValueType, PortValueType>> = {
  "video-list": "video",
};

export type CompileErrorCode =
  | "duplicate-node-id"
  | "unknown-node-kind"
  | "unknown-node"
  | "unknown-handle"
  | "port-type-mismatch"
  | "multiple-connections"
  | "missing-required-input"
  | "cycle"
  | "no-export"
  | "unreachable-export";

export interface CompileError {
  readonly code: CompileErrorCode;
  readonly message: string;
  /** Node the error is about, when there is one. */
  readonly nodeId?: string;
  /** Handle the error is about, when there is one. */
  readonly handle?: string;
  /** Index into `workflow.edges`, so the editor can highlight the offending wire. */
  readonly edgeIndex?: number;
}

export interface CompiledWorkflow {
  /** Nodes that can run in parallel, one array per dependency level. */
  readonly layers: readonly (readonly string[])[];
  /** All node ids in a valid execution order (`layers.flat()`). */
  readonly order: readonly string[];
}

export type CompileResult =
  | { readonly ok: true; readonly compiled: CompiledWorkflow }
  | { readonly ok: false; readonly errors: readonly CompileError[] };

/** The handle table for one kind, indexed by handle name so a wire's handle can be looked up. */
type PortMap = Readonly<Record<string, PortSpec>>;
interface PortLookup {
  readonly inputs: PortMap;
  readonly outputs: PortMap;
}

function portsOf(kind: NodeKind): PortLookup {
  return getPorts(kind);
}

interface NodeInfo {
  readonly id: string;
  /** `undefined` only for a kind that arrived through a cast or unvalidated JSON. */
  readonly kind: NodeKind | undefined;
}

interface IncomingEdge {
  readonly edgeIndex: number;
  readonly sourceType: PortValueType;
}

interface IncomingHandle {
  readonly nodeId: string;
  readonly handle: string;
  readonly valueType: PortValueType;
  readonly edges: IncomingEdge[];
}

const HANDLE_SEP = "\u0000";
function handleKey(nodeId: string, handle: string): string {
  return `${nodeId}${HANDLE_SEP}${handle}`;
}

/**
 * Validate a workflow and, when it is sound, return its execution layers.
 *
 * Checks, in order:
 *  1. node ids are unique;
 *  2. every node kind has a port-table entry;
 *  3. every edge names nodes that exist and handles those nodes really expose;
 *  4. source and target value types agree, remembering that a list port accepts its element type;
 *  5. only list ports may receive more than one edge;
 *  6. every required, non-external input has at least one edge;
 *  7. the graph has an export, and that export is reachable from an entry node;
 *  8. the graph is acyclic.
 *
 * Checks 3-6 are skipped for edges with a missing endpoint or handle, so one broken wire does not
 * cascade into a dozen misleading diagnostics.
 */
export function compile(workflow: GraphWorkflow): CompileResult {
  const errors: CompileError[] = [];

  // 1. Unique ids. The map keeps the first occurrence so later passes stay deterministic.
  const nodesById = new Map<string, NodeInfo>();
  for (const node of workflow.nodes) {
    if (nodesById.has(node.id)) {
      errors.push({
        code: "duplicate-node-id",
        nodeId: node.id,
        message: `Node id "${node.id}" is used more than once.`,
      });
      continue;
    }

    // 2. Defensive kind check: the type says this cannot happen, but unvalidated JSON can.
    const kind: unknown = node.config.kind;
    if (!isNodeKind(kind)) {
      errors.push({
        code: "unknown-node-kind",
        nodeId: node.id,
        message: `Node "${node.id}" has unknown kind ${JSON.stringify(kind)}.`,
      });
      nodesById.set(node.id, { id: node.id, kind: undefined });
      continue;
    }

    nodesById.set(node.id, { id: node.id, kind });
  }

  const incoming = new Map<string, IncomingHandle>();

  for (const [edgeIndex, edge] of workflow.edges.entries()) {
    const source = nodesById.get(edge.sourceNodeId);
    const target = nodesById.get(edge.targetNodeId);

    if (!source) {
      errors.push({
        code: "unknown-node",
        nodeId: edge.sourceNodeId,
        edgeIndex,
        message: `Edge ${edgeIndex} starts at missing node "${edge.sourceNodeId}".`,
      });
    }
    if (!target) {
      errors.push({
        code: "unknown-node",
        nodeId: edge.targetNodeId,
        edgeIndex,
        message: `Edge ${edgeIndex} ends at missing node "${edge.targetNodeId}".`,
      });
    }
    if (!source || !target) continue;

    const sourcePort =
      source.kind === undefined ? undefined : portsOf(source.kind).outputs[edge.sourceHandle];
    const targetPort =
      target.kind === undefined ? undefined : portsOf(target.kind).inputs[edge.targetHandle];

    if (source.kind !== undefined && !sourcePort) {
      errors.push({
        code: "unknown-handle",
        nodeId: source.id,
        handle: edge.sourceHandle,
        edgeIndex,
        message:
          `Node "${source.id}" (${source.kind}) has no output handle "${edge.sourceHandle}". ` +
          `Available: ${Object.keys(portsOf(source.kind).outputs).join(", ") || "(none)"}.`,
      });
    }
    if (target.kind !== undefined && !targetPort) {
      errors.push({
        code: "unknown-handle",
        nodeId: target.id,
        handle: edge.targetHandle,
        edgeIndex,
        message:
          `Node "${target.id}" (${target.kind}) has no input handle "${edge.targetHandle}". ` +
          `Available: ${Object.keys(portsOf(target.kind).inputs).join(", ") || "(none)"}.`,
      });
    }
    if (!sourcePort || !targetPort) continue;

    const key = handleKey(target.id, edge.targetHandle);
    const bucket = incoming.get(key);
    if (bucket) {
      bucket.edges.push({ edgeIndex, sourceType: sourcePort.valueType });
    } else {
      incoming.set(key, {
        nodeId: target.id,
        handle: edge.targetHandle,
        valueType: targetPort.valueType,
        edges: [{ edgeIndex, sourceType: sourcePort.valueType }],
      });
    }

    if (!portsCompatible(sourcePort.valueType, targetPort.valueType)) {
      errors.push({
        code: "port-type-mismatch",
        nodeId: target.id,
        handle: edge.targetHandle,
        edgeIndex,
        message:
          `Handle "${edge.targetHandle}" of "${target.id}" expects ${targetPort.valueType}, ` +
          `but "${source.id}" supplies ${sourcePort.valueType}.`,
      });
    }
  }

  // 5. Fan-in: only a list port may receive several wires, and a whole list cannot be mixed with
  // individual elements (that would be two different aggregation semantics on one port).
  for (const { nodeId, handle, valueType, edges } of incoming.values()) {
    if (edges.length <= 1) continue;

    const elementType = LIST_ELEMENT[valueType];
    if (elementType === undefined) {
      for (const extra of edges.slice(1)) {
        errors.push({
          code: "multiple-connections",
          nodeId,
          handle,
          edgeIndex: extra.edgeIndex,
          message:
            `Input "${handle}" of "${nodeId}" already has a wire; ` +
            `only list ports (${Object.keys(LIST_ELEMENT).join(", ")}) can fan in.`,
        });
      }
      continue;
    }

    const wholeLists = edges.filter((e) => e.sourceType === valueType);
    const elements = edges.filter((e) => e.sourceType === elementType);

    for (const extra of wholeLists.slice(1)) {
      errors.push({
        code: "multiple-connections",
        nodeId,
        handle,
        edgeIndex: extra.edgeIndex,
        message: `Input "${handle}" of "${nodeId}" accepts at most one whole ${valueType}.`,
      });
    }

    if (wholeLists.length > 0 && elements.length > 0) {
      errors.push({
        code: "port-type-mismatch",
        nodeId,
        handle,
        edgeIndex: wholeLists[0]!.edgeIndex,
        message:
          `Input "${handle}" of "${nodeId}" cannot mix a whole ${valueType} ` +
          `with individual ${elementType} wires.`,
      });
    }
  }

  // 6. Required inputs. External ports (`script.brief`) are supplied by the run request, so they
  // are allowed to have no wire; optional ports may simply be omitted.
  for (const info of nodesById.values()) {
    if (info.kind === undefined) continue;

    for (const [handle, spec] of Object.entries(portsOf(info.kind).inputs)) {
      if (spec.optional || spec.external) continue;
      if (!incoming.has(handleKey(info.id, handle))) {
        errors.push({
          code: "missing-required-input",
          nodeId: info.id,
          handle,
          message: `Required input "${handle}" of "${info.id}" is not connected.`,
        });
      }
    }
  }

  // 7. The run has to end somewhere: there must be an export, reachable from an entry node.
  // An entry is a node whose required inputs are all supplied from outside the graph.
  const exports = [...nodesById.values()].filter((info) => info.kind === "export");
  if (exports.length === 0) {
    errors.push({
      code: "no-export",
      message: "Workflow has no export node, so a run would produce no artifact.",
    });
  } else {
    const entries = [...nodesById.values()].filter(
      (info) =>
        info.kind !== undefined &&
        Object.entries(portsOf(info.kind).inputs).every(
          ([, spec]) => spec.optional === true || spec.external === true,
        ),
    );

    const adjacency = new Map<string, string[]>();
    for (const edge of workflow.edges) {
      if (!nodesById.has(edge.sourceNodeId) || !nodesById.has(edge.targetNodeId)) continue;
      const next = adjacency.get(edge.sourceNodeId);
      if (next) next.push(edge.targetNodeId);
      else adjacency.set(edge.sourceNodeId, [edge.targetNodeId]);
    }

    const reachable = new Set<string>();
    const queue = entries.map((info) => info.id);
    while (queue.length > 0) {
      const id = queue.pop()!;
      if (reachable.has(id)) continue;
      reachable.add(id);
      queue.push(...(adjacency.get(id) ?? []));
    }

    for (const info of exports) {
      if (!reachable.has(info.id)) {
        errors.push({
          code: "unreachable-export",
          nodeId: info.id,
          message:
            `Export "${info.id}" is not reachable from any entry node ` +
            `(a node whose required inputs are all external).`,
        });
      }
    }
  }

  // 8. Cycles, plus the execution layers the worker needs. Edges with unknown endpoints were
  // already reported; the ordering ignores them so it can still describe the rest of the graph.
  let layers: string[][] = [];
  try {
    layers = topoLayers(
      workflow.nodes.map((node) => ({ id: node.id })),
      workflow.edges.map((edge) => ({
        source: edge.sourceNodeId,
        target: edge.targetNodeId,
      })),
    );
  } catch (error) {
    if (!(error instanceof GraphCycleError)) throw error;
    errors.push({ code: "cycle", message: error.message });
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    compiled: {
      layers,
      order: layers.flat(),
    },
  };
}

/** Exact type match, or the element type feeding its list port (`video` -> `video-list`). */
function portsCompatible(source: PortValueType, target: PortValueType): boolean {
  return source === target || LIST_ELEMENT[target] === source;
}
