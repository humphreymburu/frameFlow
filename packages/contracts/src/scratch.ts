import type { NodeConfig, TypedHandlers } from "./nodes";
import type { RunEvent } from "./events";

function assertNever(x: never): never { throw new Error(JSON.stringify(x)); }

export function describe(c: NodeConfig) {
  switch (c.kind) {
    case "script": return c.targetSeconds;
    case "videoGenerate": return c.aspectRatio;
    case "voiceGenerate": return c.speed;
    case "compose": return c.resolution;
    case "export": return c.kind;
    default: return assertNever(c);
  }
}
export function log(e: RunEvent) {
  switch (e.type) {
    case "run_started": case "node_started": case "node_succeeded":
    case "node_failed": case "run_finished": return e.runId;
    default: return assertNever(e);
  }
}
export const h: TypedHandlers = {
  script: async () => ({ scenes: [] }),
  videoGenerate: async () => ({ clip: { id: "mock-video", sceneIndex: 0, url: "", durationSeconds: 1 } }),
  voiceGenerate: async () => ({ audio: { id: "mock-audio", sceneIndex: 0, url: "", durationSeconds: 1 } }),
  compose: async () => ({ url: "", durationSeconds: 1 }),
  export: async () => ({ filePath: "" }),
};
