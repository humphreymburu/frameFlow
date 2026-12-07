import Fastify from "fastify";
import cors from "@fastify/cors";
import { Queue } from "bullmq";
import { QUEUE_NAME, WorkflowSchema, sampleWorkflow, type Workflow, type RunJob } from "@frameflow/contracts";
import { topoLayers } from "@frameflow/engine";

const app = Fastify({ logger: true });
await app.register(cors, { origin: true });

const connection = { host: process.env.REDIS_HOST ?? "127.0.0.1", port: 6379 };
const queue = new Queue<RunJob>(QUEUE_NAME, { connection });
const workflows = new Map<string, Workflow>([[sampleWorkflow.id, sampleWorkflow]]); // swap for SQLite later

app.get("/health", async () => ({ ok: true }));
app.get("/workflows", async () => [...workflows.values()]);
app.get<{ Params: { id: string } }>("/workflows/:id", async (req, reply) =>
  workflows.get(req.params.id) ?? reply.code(404).send({ error: "not found" }));
app.put("/workflows", async (req) => {
  const wf = WorkflowSchema.parse(req.body);
  topoLayers(wf.nodes, wf.edges); // validates no cycles
  workflows.set(wf.id, wf);
  return wf;
});

app.post<{ Params: { id: string } }>("/workflows/:id/run", async (req, reply) => {
  const wf = workflows.get(req.params.id);
  if (!wf) return reply.code(404).send({ error: "not found" });
  const runId = crypto.randomUUID();
  // MVP: enqueue everything in topological order; real scheduler enqueues as dependencies finish.
  for (const layer of topoLayers(wf.nodes, wf.edges))
    for (const nodeId of layer) {
      const node = wf.nodes.find((n) => n.id === nodeId)!;
      await queue.add("node", { runId, workflowId: wf.id, nodeId, type: node.type });
    }
  return { runId };
});

await app.listen({ port: 3737, host: "0.0.0.0" });
