# FrameFlow AI — 5-Day TypeScript Mastery Build

**Project:** Visual AI Video Workflow Automation Engine (mini-n8n for creative video production)  
**Duration:** 5 intensive build days (approximately 5–7 focused hours/day)  
**Goal:** A runnable vertical slice from a creative brief to an exported MP4, with a typed visual graph, durable async orchestration, provider adapters, retries, and tests.  
**Important:** Five days builds a substantial MVP and practices many TypeScript features, but is not sufficient to master 90% of the entire official Handbook or build a production-grade n8n replacement.

## 1. Product concept

FrameFlow AI lets a creator build and execute reusable video-generation workflows by connecting typed nodes. A sample workflow is:

```text
ManualTrigger(CreativeBrief)
  -> GenerateScript(ScenePlan)
  -> SplitScenes(Scene[])
  -> ForEachScene
      -> GenerateVideoClip(VideoAsset)
  -> GenerateNarration(AudioAsset)
  -> ComposeTimeline(MP4)
  -> ExportVideo(Asset URL)
```

**Supported MVP node types:** `manualTrigger`, `prompt`, `script`, `splitScenes`, `videoGenerate`, `voiceGenerate`, `condition`, `compose`, `export`. Additional nodes can be defined through a plugin registry. Providers are mocked by default; one paid provider can be plugged in optionally when credentials and budget are supplied. Audio generation can use mocked or user-provided audio in the initial slice.

**User stories:**
1. As a creator, I can place nodes on a canvas and connect compatible outputs to inputs.
2. As a creator, I can edit the prompt, model, aspect ratio, voice, and export resolution.
3. As a creator, I can save a workflow and run it from a creative brief.
4. As a creator, I can inspect progress, node logs, errors, and generated artifacts.
5. As a creator, I can retry a failed generation without repeating successful earlier nodes.
6. As a developer, I can add a provider/node adapter with compile-time-safe inputs and outputs.

**Non-goals for five days:** collaborative editing, subscriptions, user billing, multi-tenant isolation, high-scale GPU rendering, a full non-linear timeline editor, automatic prompt optimization, complete scheduling management, production-grade authorization, or guaranteed video-model quality.

## 2. Architecture

```text
apps/web (React + Vite + React Flow)
   | workflow JSON / run commands / SSE progress
   v
apps/api (Fastify)
   | validation + persistence
   v
packages/contracts (TypeScript + Zod)
packages/engine (typed DAG / topological scheduler / state machine)
   | enqueue runnable nodes
   v
apps/worker (BullMQ + Redis)
   | node handlers
   +--> packages/providers (mock / LLM / video / TTS)
   +--> packages/media (Remotion composition or ffmpeg)
   +--> storage (local files; optional object storage)
   v
SQLite/PostgreSQL (workflows, runs, node runs, assets, events)
```

**Core design decision:** React Flow owns graph *editing*, not execution. The backend validates and compiles graph definitions into an executable DAG. BullMQ queues individual node executions. A database holds authoritative run state; queue state is not the sole source of truth. Node completions enqueue newly unblocked downstream nodes. Execution is at-least-once, so effects and provider submissions require idempotency safeguards.

**Tech stack:** TypeScript `strict`, pnpm workspaces, Node.js supported LTS, React/Vite/React Flow, Fastify, Zod, BullMQ + Redis, SQLite via a lightweight ORM, Vitest, Remotion or FFmpeg, an SSE progress endpoint. Optional providers: a real text LLM, video-generation service, and TTS service through adapters. Never expose provider API keys in browser code.

### Suggested repository layout

```text
frameflow-ai/
  apps/
    web/src/{components/nodes,features/workflows,features/runs}
    api/src/{routes,services,db}
    worker/src/{consumers,handlers}
  packages/
    contracts/src/{nodes,workflow,events,schemas}
    engine/src/{registry,compiler,executor,state}
    providers/src/{interfaces,mock,video,llm,tts}
    media/src/{timeline,render}
  tests/{integration,type}
  docker-compose.yml
  pnpm-workspace.yaml
  tsconfig.base.json
  README.md
```

### Core data model

- `Workflow`: id, name, version, nodes, edges, createdAt, updatedAt.
- `WorkflowNode`: id, kind, config, position; parse with a discriminated union.
- `WorkflowEdge`: sourceNodeId, sourceHandle, targetNodeId, targetHandle.
- `WorkflowRun`: id, workflowVersion, status, createdAt, startedAt, finishedAt.
- `NodeRun`: runId, nodeId, attempt, status, inputs, outputs, providerJobId, error.
- `Asset`: id, type, storageKey, mimeType, duration, size, provider, metadata.
- `RunEvent`: monotonically sequenced run event persisted for replay and SSE.

**Runtime states:** `queued -> running -> succeeded | failed | cancelled`; `running -> waiting_external -> running` for external provider jobs. A retry creates a new attempt record instead of mutating history. Condition branches explicitly mark skipped nodes.

## 3. TypeScript architecture: typed node contracts

```ts
// packages/contracts/src/nodes.ts
export type AssetRef = { id: string; uri: string };

export interface NodeIO {
  script: {
    input: { brief: string; durationSeconds: number };
    output: { scenes: Array<{ prompt: string; seconds: number }> };
  };
  videoGenerate: {
    input: { prompt: string; aspectRatio: "16:9" | "9:16" };
    output: { video: AssetRef };
  };
  voiceGenerate: {
    input: { text: string; voiceId: string };
    output: { audio: AssetRef };
  };
  compose: {
    input: { clips: AssetRef[]; narration?: AssetRef };
    output: { video: AssetRef };
  };
}

export type NodeKind = keyof NodeIO;
export type NodeInput<K extends NodeKind> = NodeIO[K]["input"];
export type NodeOutput<K extends NodeKind> = NodeIO[K]["output"];

export interface ExecutionContext {
  runId: string;
  nodeId: string;
  signal: AbortSignal;
}

export type NodeHandler<K extends NodeKind> = (
  input: NodeInput<K>,
  ctx: ExecutionContext
) => Promise<NodeOutput<K>>;

export type TypedHandlers = {
  [K in NodeKind]: NodeHandler<K>;
};
```

*Why this matters:* A handler for `videoGenerate` cannot accidentally return an audio output. A mapped registry relates every node kind to its own input/output types. This code is a **learning starting point**; the fully implemented registry, schema-validated external inputs, graph port constraints, and executor are daily deliverables.

**Graph safety requirements:** Reject cycles (MVP DAG only), missing source nodes, duplicate IDs, invalid handles, mismatched port types, unreachable export nodes, and missing required config. Design `PortValueType = "text" | "scene-list" | "video" | "audio" | "video-list"`, with explicit fan-out/fan-in support. Static typing cannot prove a user-authored JSON graph is valid; validate it at runtime.

## 4. Five-day roadmap

### Day 1 — Strict TypeScript graph and registry

**Build:** Workspace, API contracts, typed node catalog, validation, DAG compiler with topological ordering, executable in-memory mock pipeline.

**Topics:** Type annotations and inference, primitive/literal types, interfaces vs aliases, optional/readonly properties, array and tuple types, unions, discriminated unions, narrowing, custom predicates, `never` exhaustiveness, generic functions, `keyof`, indexed access, `unknown` vs `any`, strict tsconfig.

**Work plan:**
1. Bootstrap workspaces and strict tsconfig; `npm`/pnpm commands documented.
2. Define node config and event unions; implement node `switch` exhaustiveness.
3. Build a generic `registerNode()` API and handler registry.
4. Implement graph validation and topological sort.
5. Run a CLI workflow with mocks, emitting typed events.

**Acceptance tests:** Compiler rejects handler result of wrong type; graph rejects cycle and invalid port connection; `unknown` JSON is parsed before use; end-to-end mock `brief -> script -> video -> export` runs from CLI.

**Retention exercise:** Without looking at code, explain why a discriminated union is preferable to a single object with optional fields, and rebuild one handler contract.

### Day 2 — Visual workflow editor

**Build:** React Flow canvas, typed custom node components, draggable palette, edge validation, settings inspector, import/export JSON, local workflow saves.

**Topics:** Function type expressions, callbacks, parameter destructuring, `Partial`, `Required`, `Pick`, `Omit`, `Record`, mapped types, `Readonly`, `typeof`, generics in React components, JSX, type-safe state updates, type assertions vs inference.

**Work plan:**
1. Create custom nodes: Trigger, Script, Video, Voice, Condition, Compose, Export.
2. Wire typed port metadata and connection validators.
3. Add node configuration panels driven by discriminated node kinds.
4. Persist graph JSON through API; load/edit existing workflows.
5. Surface compile errors directly in canvas (invalid edge, missing input, cycle).

**Acceptance tests:** Invalid text->video-list edge visibly rejected; save/reload retains graph; editable node settings remain typed; no `as any` in UI components.

**Retention exercise:** Refactor one inspector to use inferred discriminated union state instead of manual casts.

### Day 3 — Async generation adapters and queued execution

**Build:** API run endpoint, durable run records, queue worker, mock LLM/video/TTS adapters, progress SSE stream, status polling for long-running providers.

**Topics:** Generic interfaces, interface implementation, classes, constructors, access modifiers, abstract classes where justified, `Promise`, `Awaited`, function overloads where beneficial, async iterators, error narrowing, `unknown`, type guards, module boundaries.

**Work plan:**
1. Implement a provider interface with `submit()` and `getStatus()` (typed job IDs and result states).
2. Write deterministic mock video/voice adapters returning local demo files or test fixtures.
3. Add BullMQ worker with bounded concurrency and exponential-backoff retries.
4. Persist external generation job ID before waiting; resume via polling.
5. Emit events from database-backed run state to SSE clients.

**Acceptance tests:** Async provider returns pending then success; worker restarts and resumes pending job; duplicate completion does not produce duplicate assets; provider 429 and network errors are categorized and retryable only when appropriate.

**Cost guardrails:** Mock mode by default; explicit approval before real paid provider calls; configured per-run budget, allowed duration/resolution, concurrency caps, timeout caps; no secrets in frontend.

**Retention exercise:** Explain why queues and persistence are separate concerns, and why provider response types must be validated at runtime.

### Day 4 — Reliable graph orchestration and composition

**Build:** Fan-out scene generation, fan-in dependency handling, condition branches, retry-from-failed-node, cancellation, timeline composer and MP4 export.

**Topics:** Conditional types, `infer`, mapped types with key remapping, template literal types, utility types, control-flow analysis, structural compatibility, covariance/contravariance through handler assignments, async generators, exhaustiveness and error/result unions.

**Work plan:**
1. Implement run scheduler: enqueue a node only when dependencies are resolved.
2. Add conditions and `skipped` states; define outputs for each branch.
3. Support a scene list fan-out followed by a join into a composer.
4. Add per-node retry policies and idempotency keys to prevent repeated provider submissions.
5. Assemble local clips plus narration, render a playable MP4, store artifact metadata.

**Acceptance tests:** Video and voice branches may finish in either order; compose starts exactly once after both; failed single scene can retry without regenerating all successful scenes; cancellation stops scheduling downstream steps; output MP4 plays.

**Retention exercise:** Write a conditional type that extracts a node's output payload from its handler type, then explain when a simpler indexed access type is preferable.

### Day 5 — Full product integration and TypeScript mastery assessment

**Build:** End-to-end UI-to-render workflow, run history, event replay, integration tests, generated declarations, README, deployment-ready local Docker Compose stack.

**Topics:** Project references where useful, declaration files (`.d.ts`), type-only imports and exports, Node ESM module handling, JSDoc for JS consumers, `ReturnType`, `Parameters`, `NonNullable`, type compatibility, module organization, compile-time type testing, optional small extension with symbols/iterators.

**Work plan:**
1. Run a real example from UI: creative brief -> script -> 2 scenes -> video clips -> voice -> compose -> export.
2. Provide run timeline with per-node status, outputs, retry, and failure details.
3. Add compile-time negative tests (`@ts-expect-error`) and runtime validation tests.
4. Produce a package build with declaration output; test use from a separate consumer package.
5. Perform independent challenge: add an `imageGenerate` node and connect it to the video node with correct port types, runtime validation, queue handling, and tests.

**Acceptance tests:** Fresh `pnpm install`, `docker compose up -d`, `pnpm build`, `pnpm test`, `pnpm dev`; successful mock workflow exports playable MP4; bad edges/config fail safely; the independent node extension passes both static and runtime tests.

**Retention exercise:** Explain where TypeScript prevents errors and where Zod, execution state, and idempotency are still required.

## 5. Topic coverage matrix

This matrix covers 28 practical topic groups (some group multiple closely related Handbook subsections). Target at least 26/28 *demonstrated* by code + a test + explanation. It does **not** mean 90% of every official documentation page.

| # | Topic group | Feature / evidence | Day |
|---|---|---|---|
| 1 | Basics: compiler, strictness, annotations | strict monorepo, `tsc --noEmit` | 1 |
| 2 | Everyday primitives, literals and arrays | node configs, status literals, scene arrays | 1 |
| 3 | Interfaces and type aliases | NodeIO, provider contracts | 1 |
| 4 | Object types, optional/readonly, index signatures | configs, metadata | 1–2 |
| 5 | Unions and intersections | node/event unions | 1 |
| 6 | Narrowing, guards, control flow | JSON parsing, provider states | 1,3 |
| 7 | `never` and exhaustiveness | node state / event switches | 1,4 |
| 8 | Function parameters, callbacks, destructuring | handlers, React callbacks | 1–2 |
| 9 | Rest arguments, optional params, overloads | event dispatch + helpers | 2–3 |
| 10 | Generic functions, interfaces and constraints | handler registry | 1,3 |
| 11 | `keyof`, `typeof`, indexed access | NodeIO indexed operations | 1–2 |
| 12 | Utility types | inspector config patching | 2,5 |
| 13 | Mapped types, modifiers, key remapping | typed registry and event map | 2,4 |
| 14 | Conditional types | output inference | 4 |
| 15 | `infer` | extract async handler result | 4 |
| 16 | Template literal types | typed event names | 4 |
| 17 | Classes and access modifiers | service/provider adapter | 3 |
| 18 | Abstract classes, inheritance and implements | optional base provider class | 3 |
| 19 | Async, Promise, Awaited | provider lifecycle | 3 |
| 20 | Type compatibility and variance | handler assignability tests | 4–5 |
| 21 | `unknown`, assertions, safe boundaries | external JSON guard | 1,3 |
| 22 | JSX and React types | custom React Flow nodes | 2 |
| 23 | Modules and ESM import/export | workspace packages | 1,5 |
| 24 | Declaration files / public types | packages/contracts build | 5 |
| 25 | `tsconfig` and compiler CLI | strict modes and check scripts | 1,5 |
| 26 | Iterators and async generators | progress/event stream | 3–4 |
| 27 | Symbols / iterable protocol | optional custom event iterator | 4–5 |
| 28 | JavaScript integration / JSDoc | minimal JS consumer | 5 |

**Optional/reference-only topics (do not artificially force into product):** legacy namespaces, triple-slash directives, legacy decorators, declaration merging, UMD and obsolete module strategies, specialized build-system integrations. Cover these in a brief reading/comparison appendix after Day 5 if needed. Modern decorator syntax can be a follow-on plugin exercise, but is not necessary for MVP.

## 6. Evaluation and mastery rubric (100 points)

- **Type safety (25):** rich discriminated unions; no `any` escapes; good inferred types; expected compile errors caught.
- **Functional completeness (20):** draw/save/run a graph; multi-scene generation; compose/export playable MP4.
- **Engine correctness (20):** DAG validation, dependencies, branches, retries, cancellation, idempotent run handling.
- **Reliability and security (15):** runtime schema validation, bounded provider calls, protected secrets, safe artifact handling.
- **Testing (10):** unit, integration, negative compile-time assertions, failure simulations.
- **Independent reasoning (10):** add new node without copy-pasting existing full implementation; explain design choices.

**Pass thresholds:** 80+/100 plus all must-pass: strict compiler green; one reproducible end-to-end MP4; invalid edges rejected; failed jobs can retry safely; secrets only on backend.

**Follow-up after five days:** production hardening, provider webhooks, caching, scheduling, human approval nodes, storage retention, observability, deployment, auth, usage accounting, and more advanced TypeScript library packaging.

## 7. Execution rules for learning

- Each day starts from the previous day's working source code, never a disconnected demo.
- First attempt the requirement independently; ask for focused hints before full code when stuck.
- Every day ends with a real Git commit, a passing build, working tests, and a concise explanation of one design trade-off.
- Maintain `TYPE_MISTAKES.md`: error, compiler reason, corrected approach, regression test.
- Revisit Day 1 graph typing on Day 3 and Day 5; revisit Day 2 frontend inference on Day 4.
- If a media provider is unavailable, the mock workflow still produces a demonstrable export from local fixture clips.

## 8. Documentation references

- React Flow custom nodes and TypeScript: https://reactflow.dev/learn/advanced-use/typescript and https://reactflow.dev/examples/nodes/custom-node
- BullMQ workers and retries: https://docs.bullmq.io/guide/workers/ and https://docs.bullmq.io/guide/retrying-failing-jobs
- Remotion rendering: https://www.remotion.dev/docs/render
- Runway API reference: https://docs.dev.runwayml.com/api/
- Luma AI API: https://docs.lumalabs.ai/docs/api
- Official TypeScript Handbook: https://www.typescriptlang.org/docs/handbook/

*Provider capability and pricing should be checked again at the time of live integration. Do not assume any paid API has free availability.*
