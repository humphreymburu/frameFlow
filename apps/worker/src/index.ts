import { Worker } from "bullmq";
import { QUEUE_NAME, type RunJob } from "@frameflow/contracts";
import { mockProvider } from "@frameflow/providers";

const connection = { host: process.env.REDIS_HOST ?? "127.0.0.1", port: 6379, maxRetriesPerRequest: null };

const worker = new Worker<RunJob>(
  QUEUE_NAME,
  async (job) => {
    const out = await mockProvider.run({ type: job.data.type });
    console.log(`[run ${job.data.runId.slice(0, 8)}] ${job.data.nodeId} ->`, out.output);
    return out;
  },
  { connection },
);
worker.on("failed", (job, err) => console.error("failed", job?.id, err.message));
console.log("worker listening on", QUEUE_NAME);
