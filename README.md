# FrameFlow AI – starter

Stack: React+Vite+React Flow (web) → Fastify (api) → BullMQ+Redis (worker); shared `packages/{contracts,engine,providers,media}`.

```bash
pnpm install
pnpm redis        # docker compose up -d redis
pnpm dev          # web :5173, api :3737, worker
```
Open http://localhost:5173 and click **Run workflow**; the worker logs each node in topological order.

Not yet wired: SQLite/Postgres persistence (api uses an in-memory Map), SSE progress, real providers, Remotion/ffmpeg.
