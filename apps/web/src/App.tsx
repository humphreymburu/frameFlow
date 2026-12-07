import { useState } from "react";
import { ReactFlow, Background, Controls, type Node, type Edge } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { sampleWorkflow } from "@frameflow/contracts";
import { topoLayers } from "@frameflow/engine";

const API = "http://localhost:3737";
const layers = topoLayers(sampleWorkflow.nodes, sampleWorkflow.edges);
const nodes: Node[] = layers.flatMap((layer, x) =>
  layer.map((id, y) => ({ id, position: { x: x * 200, y: y * 100 }, data: { label: sampleWorkflow.nodes.find((n) => n.id === id)!.type } })));
const edges: Edge[] = sampleWorkflow.edges.map((e) => ({ id: `${e.source}-${e.target}`, ...e }));

export function App() {
  const [status, setStatus] = useState("");
  const run = async () => {
    try {
      const r = await fetch(`${API}/workflows/sample/run`, { method: "POST" });
      setStatus(`run started: ${(await r.json()).runId}`);
    } catch (e) { setStatus(`API unreachable: ${e}`); }
  };
  return (
    <div style={{ height: "100vh", display: "flex", flexDirection: "column", fontFamily: "sans-serif" }}>
      <header style={{ padding: 8, display: "flex", gap: 12, alignItems: "center" }}>
        <b>FrameFlow</b><button onClick={run}>Run workflow</button><span>{status}</span>
      </header>
      <div style={{ flex: 1 }}><ReactFlow nodes={nodes} edges={edges} fitView><Background /><Controls /></ReactFlow></div>
    </div>
  );
}
