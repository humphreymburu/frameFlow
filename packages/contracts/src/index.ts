import { z } from "zod";

export const NodeSchema = z.object({
  id: z.string(),
  type: z.enum(["manualTrigger", "script", "videoGenerate", "voiceGenerate", "compose", "export"]),
  params: z.record(z.string(), z.unknown()).default({}),
});
export const EdgeSchema = z.object({ source: z.string(), target: z.string() });
export const WorkflowSchema = z.object({
  id: z.string(),
  name: z.string(),
  nodes: z.array(NodeSchema),
  edges: z.array(EdgeSchema),
});

export type NodeDef = z.infer<typeof NodeSchema>;
export type Workflow = z.infer<typeof WorkflowSchema>;
export type RunJob = {
  runId: string;
  workflowId: string;
  nodeId: string;
  type: NodeDef["type"];
};

export const QUEUE_NAME = "frameflow-nodes";

export const sampleWorkflow: Workflow = {
  id: "sample",
  name: "Brief to MP4",
  nodes: [
    { id: "trigger", type: "manualTrigger", params: {} },
    { id: "script", type: "script", params: {} },
    { id: "video", type: "videoGenerate", params: {} },
    { id: "voice", type: "voiceGenerate", params: {} },
    { id: "compose", type: "compose", params: {} },
    { id: "export", type: "export", params: {} },
  ],
  edges: [
    { source: "trigger", target: "script" },
    { source: "script", target: "video" },
    { source: "script", target: "voice" },
    { source: "video", target: "compose" },
    { source: "voice", target: "compose" },
    { source: "compose", target: "export" },
  ],
};

export type {
  NodeKind,
  NodeInput,
  NodeOutput,
  NodeHandler,
  TypedHandlers,
  NodeConfig,
  ExecutionContext,
} from "./nodes";
export { assertNever } from "./nodes";
export type { RunEvent } from "./events";
export type {
  Workflow as GraphWorkflow,
  WorkflowNode,
  WorkflowEdge,
  PortValueType,
} from "./workflow";
