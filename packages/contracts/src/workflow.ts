import type { NodeConfig } from "./nodes"

export type PortValueType = "text" | "scene-list" | "video" | "audio" | "video-list";

export interface WorkflowNode {
    readonly id: string;
    config: NodeConfig;
    position: {x: number; y: number };
}

export interface WorkflowEdge {
    sourceNodeId: string;
    sourceHandle: string;
    targetNodeId: string;
    targetHandle: string;
}

export interface Workflow {
    readonly id: string;
    name: string;
    version: number;
    edges: WorkflowEdge[];
    nodes: WorkflowNode[];
    createdAt: string;
    updatedAt: string;
}

