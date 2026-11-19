
export type RunEvent =
  | {
      type: "run_started";
      runId: string;
    }
  | {
      type: "node_started";
      runId: string;
      nodeId: string;
    }
  | {
      type: "node_succeeded";
      runId: string;
      nodeId: string;
      output: unknown;
    }
  | {
      type: "node_failed";
      runId: string;
      nodeId: string;
      error: string;
    }
  | {
      type: "run_finished";
      runId: string;
      status: "succeeded" | "failed";
    };