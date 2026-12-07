export interface Scene {
    index: number;
    text: string;
    visualPrompt: string;
    durationSeconds: number;
}

export interface VideoClip {
    readonly id: string;
    sceneIndex: number;
    url: string;
    durationSeconds: number;
}

export interface AudioClip {
    readonly id: string;
    sceneIndex: number;
    url: string;
    durationSeconds: number;
}

export type AssetRef = { id: string; uri: string }


export interface NodeIOTable {
    script: {
        input: { topic: string };
        output: { scenes: Scene[] };
    };

    videoGenerate: {
        input: { scene: Scene };
        output: {clip: VideoClip };
    };

    voiceGenerate: {
        input: {scene: Scene };
        output: { audio: AudioClip };
    };

    compose: {
        input: { clips: VideoClip[]; audio: AudioClip[] };
        output: { url: string; durationSeconds: number };
    };

    export: {
        input: { clip: VideoClip };
        output: { filePath: string };
    };
}

export type NodeKind = keyof NodeIOTable;

//export type NodeIO<K extends NodeKind = NodeKind> = {
//    kind: K;
//   input: NodeIOTable[K]['input'];
//    output: NodeIOTable[K]['output'];
//};

export interface ScriptConfig {
    readonly kind: 'script';
    model: string;
    targetSeconds: number;
}

export interface VideoGenerateConfig {
    readonly kind: 'videoGenerate';
    model: string;
    aspectRatio: '16:9' | '9:16';
}

export interface VoiceGenerateConfig {
  readonly kind: 'voiceGenerate';
  voice: string;
  speed: number;
}

export interface ComposeConfig {
  readonly kind: 'compose';
  resolution: '720p' | '1080p';
}

export interface ExportConfig {
    readonly kind: "export";
}

export type NodeConfig = 
  | ScriptConfig 
  | VideoGenerateConfig 
  | VoiceGenerateConfig 
  | ComposeConfig
  | ExportConfig;


export interface ExecutionContext {
    runId: string;
    signal: AbortSignal;
    nodeId: string;
}

export type NodeInput<K extends NodeKind> = NodeIOTable[K]['input'];
export type NodeOutput<K extends NodeKind> = NodeIOTable[K]['output'];


export type NodeHandler<K extends NodeKind> = (input: NodeInput<K>, ctx: ExecutionContext) => Promise<NodeOutput<K>>

export type TypedHandlers = {
    [K in NodeKind]: NodeHandler<K>;
}

export function assertNever(x: never): never {
  throw new Error(`Unexpected object: ${JSON.stringify(x)}`);
}