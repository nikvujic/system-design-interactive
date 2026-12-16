# 4. Technical Architecture

The proposed client uses React. The simulation engine and shared design and problem schemas use strict
TypeScript. If server-side grading is introduced, Node.js can run the same engine package.

The initial prototype runs simulations in the browser and stores designs locally. The backend architecture
below describes a possible later phase if server-side grading or account-backed features are introduced.

---

## 4.1 High-level architecture

```
┌──────────────────────────── Browser ─────────────────────────────┐
│                                                                  │
│  React App (Vite)                                                │
│   ├── Editor canvas (React Flow)  ◄── design state (Zustand)     │
│   ├── Traffic on connections (animated edges, live store)        │
│   ├── Inspector panels, config forms (zod-driven)                │
│   └── Metrics dashboards (uPlot)                                 │
│            ▲  metrics (1 Hz)                 │ commands          │
│            │                                  ▼                  │
│  Web Worker: @sdi/engine  (same package the server uses)         │
└──────────────────────────────┬───────────────────────────────────┘
                               │ HTTPS (REST / tRPC)
┌──────────────────────────────▼───────────────────────────────────┐
│  API (Node, Fastify)                                             │
│   ├── Auth, users, progress                                      │
│   ├── Problems & content (read-mostly)                           │
│   ├── Designs (save/load/share)                                  │
│   └── Submissions ──► Job queue (BullMQ on Redis)                │
│                              │                                   │
│  Grader workers (Node worker_threads) ── @sdi/engine (headless)  │
│                              │                                   │
│  PostgreSQL ◄────────────────┘          Object storage (replays) │
└──────────────────────────────────────────────────────────────────┘
```

Key idea: **the engine is an isomorphic library.** The browser runs it for instant feedback; the server
runs the exact same version for authoritative grading. The client is never trusted for a score.

---

## 4.2 Monorepo layout

**pnpm workspaces + Turborepo.**

```
system-design-interactive/
├── apps/
│   ├── web/                 # React app (Vite)
│   └── api/                 # Node API + grader worker entrypoints
├── packages/
│   ├── engine/              # Simulation engine: pure TS, zero deps on DOM/Node
│   ├── schema/              # zod schemas: Design, Component configs, Problem, Scenario, Results
│   ├── catalog/             # Component definitions: config schema, defaults, tiers, pricing, icons metadata
│   ├── content/             # Problems (YAML/MDX) + learn cards, validated at build time
│   └── ui/                  # Shared UI primitives (design system)
├── docs/                    # These planning docs, then ADRs
├── tsconfig.base.json       # Shared compiler settings, extended by each package
├── biome.json               # Lint and format rules for the whole repository
└── turbo.json
```

Why this split:
- `engine` depends only on `schema`. It can be tested, benchmarked and versioned independently.
- `catalog` is **data-driven**: adding a new component = adding a definition (config schema + engine behavior
  + UI metadata), not touching editor code. The inspector forms are generated from the zod schemas.
- `content` lives in git: problems are code-reviewed, versioned and validated in CI (every problem's
  reference solution must pass, and its starting design must fail. See doc 05).

**Implemented so far:** `apps/web`, `apps/cli`, `packages/engine`, `packages/schema` and `packages/content`.
`content` holds learning content as typed data: the problems, the explanation of each metric, and a
glossary. Content text marks glossary terms with `[[id]]` (or `[[id|other words]]`) and emphasis with
`**text**`; the web app shows a marked term with a dotted underline and its definition on hover or keyboard
focus. Tests check each entry's shape and that every marked term exists in the glossary.
The catalog and UI packages do not exist yet: component definitions live in the schema and the web app.

---

## 4.3 Frontend

| Concern | Choice | Reasoning |
|---|---|---|
| Build | **Vite** | Fast, first-class worker support |
| Routing | **TanStack Router** (or React Router v7) | Type-safe routes |
| Graph editor | **React Flow (@xyflow/react)** | Industry standard for node editors; custom nodes are plain React components; handles pan/zoom/selection/minimap |
| Traffic on connections | **CSS-animated dashes inside a custom React Flow edge**, with a label for the numbers | Follows React Flow's own edge path, runs in the browser's animation engine rather than per-frame JavaScript, and costs the same at any traffic. A canvas overlay remains an option for a later per-request trace view. See [ADR 0002](adr/0002-traffic-shown-on-connections.md). |
| App state | **Zustand** (+ Immer) | Simple, fast, works with React Flow's own store patterns |
| Undo/redo | **Snapshots of the design** in the design store: the previous designs (up to 100) and the undone ones; no library | Expected in any professional editor. Every edit already produces a new, immutable design that shares unchanged nodes with the old one, so keeping earlier designs is cheap and no edit needs its own reverse operation, which a command pattern would. Edits that change nothing are not recorded. The history is not saved with the design. |
| Server state | **TanStack Query** | Caching, retries |
| Forms | **Generated from the zod schemas** in `@sdi/schema`: each field carries a title, description, unit and limits (`.meta()`), exported as JSON Schema (`nodeJsonSchema`) that the inspector renders; no form library | One schema describes, validates and labels each field, so a new component's settings need no form code. Inspector edits apply one field at a time on blur or Enter, which a form library would not simplify. |
| Charts | **uPlot** | Built for high-frequency streaming time series and tiny. Recharts struggles with live data. |
| Styling | **Tailwind CSS + Radix UI primitives** (shadcn/ui) | Accessible, professional look, fast to build |
| Worker comms | Plain `postMessage` with a typed message list (`apps/web/src/simulation/protocol.ts`); transferable `ArrayBuffer`s if a high-volume stream (such as request traces) is added | Few message types, and the worker pushes updates on its own timer rather than answering calls, so an RPC library such as Comlink adds little. Every message between the threads is visible in one file. |
| Testing | **Vitest** + Testing Library; **Playwright** for E2E | |
| Lint & format | **Biome** | One tool for both, independent of the TypeScript compiler version. See [ADR 0001](adr/0001-biome-for-lint-and-format.md). |

### Render loop (important for smoothness)

- The engine worker advances simulated time about 60 times a second, by the wall-clock time since the last
  step multiplied by the speed. A long gap (a throttled background tab) is capped at 100 ms, so the simulation
  does not jump ahead. Metrics, including traffic per connection, are posted once a second, plus one quick
  update 250 ms after Play or a speed or traffic change, so changes show promptly. Each update changes
  text on the canvas, which makes the browser repaint the animated connections; at 4 Hz this made the
  animation stutter visibly in Firefox.
- Traffic on connections is a CSS animation, switched on and off by each connection's latest traffic, so it
  runs smoothly although data arrives once a second.
- Nodes and edges are built once from the design and stay the same during a run; React Flow does not rebuild
  or re-measure them for metrics updates.
- Charts work the same way: each metrics update adds a sample to a history kept outside React state, and
  each chart subscribes to it and redraws its own canvas with uPlot.
- React does **not** re-render per frame. Node and edge labels subscribe to their part of a live metrics store that updates once a second.
  Only the canvas redraws every frame. Re-rendering the React tree at 60 Hz is a common performance
  mistake in this kind of app.

---

## 4.4 Backend

| Concern | Choice | Reasoning |
|---|---|---|
| Framework | **Fastify** | Fast, schema-first, good TS support. (NestJS is an alternative with more built-in structure, at the cost of more weight.) |
| API style | **tRPC** or REST + OpenAPI generated from zod | tRPC gives end-to-end types for free in a TS monorepo. REST if a public API is planned. |
| DB | **PostgreSQL** | Relational data (users, problems, submissions), JSONB for designs |
| ORM / query | **Drizzle** | Type-safe, SQL-like, light. (Prisma is an acceptable alternative.) |
| Jobs | **BullMQ + Redis** | Grading is CPU-heavy, so it runs off the request path with retries and concurrency control |
| Grader isolation | `worker_threads` with time + event budget | A malicious or huge design can't hang the server |
| Auth | **Better Auth** or a managed provider (Clerk) | Email + GitHub/Google OAuth. Don't hand-roll auth. |
| Storage | S3-compatible (R2/S3) | Replay files, design thumbnails |
| Observability | OpenTelemetry + Sentry | Trace and monitor API and grading workloads |

### Core data model (first cut)

```
users(id, email, name, created_at, ...)
problems(id, slug, version, track_id, difficulty, content_ref, engine_version)
designs(id, user_id, problem_id?, name, graph JSONB, schema_version, updated_at, is_public, share_slug)
submissions(id, user_id, problem_id, problem_version, design_snapshot JSONB,
            engine_version, status, score JSONB, cost, created_at)
progress(user_id, problem_id, best_submission_id, solved_at)
```

- Designs are stored as a **versioned JSON document** (`schema_version`) with migration functions in
  `@sdi/schema`. The editor format *will* change, and old designs must keep loading.
- Submissions store a **snapshot** of the design (not a reference), so later edits don't rewrite history.

---

## 4.5 The Design document (shared contract)

A design is a JSON document defined by the zod schemas in `@sdi/schema`. The current format:

```ts
interface Design {
  schemaVersion: 2;
  nodes: Array<
    // Settings are fields on the node, validated per type (a discriminated union on `type`).
    | { id: string; type: "clients"; requestsPerSecond: number; dataItems: number; popularitySkew: number; writeShare: number; position?: { x: number; y: number } }
    | { id: string; type: "load_balancer"; algorithm: "round_robin"; position?: { x: number; y: number } }
    | { id: string; type: "server"; cores: number; queueCapacity: number; serviceTime: ServiceTime; position?: { x: number; y: number } }
    | { id: string; type: "database"; cores: number; maxConnections: number; readReplicas: number; readTime: ServiceTime; writeTime: ServiceTime; position?: { x: number; y: number } }
    | { id: string; type: "cache"; capacityItems: number; maxConnections: number; lookupTime: ServiceTime; position?: { x: number; y: number } }
  >;
  edges: Array<{ from: string; to: string }>;
}
```

Planned additions as the catalog grows: placement (region and zone), per-connection settings (latency,
bandwidth), a workload or scenario, and groups.

There are two levels of checking:

- **Draft** (`parseDraftDesign`): every field is valid, node ids are unique and every connection joins
  existing nodes. A design being edited may be a draft that cannot run yet; autosave and import accept drafts.
- **Runnable** (`parseDesign`): additionally, the design makes sense as a graph (clients send to exactly one
  node, load balancers have targets, servers call at most one database for now, with at most one cache to
  check first, no loops). One table in
  `@sdi/schema` (`canSendTo`) says which types can connect; the editor uses it too. The editor lists these problems
  in plain words; the simulation and the command-line runner only accept runnable designs.

**Saving.** The Sandbox saves the design in the browser's local storage on every change and restores it on
the next visit. Restored data is checked like an import; data that fails the draft check is ignored. Designs can
be exported and imported as JSON files in the same format, which `pnpm sim run` also reads.

**Format versions.** Every design carries `schemaVersion`. A change that would make existing designs invalid
raises the version and adds a migration (`packages/schema/src/migrations.ts`) that upgrades the previous
version. Both checks (`parseDraftDesign`, `parseDesign`) migrate first, so autosaved data, imported files and
the command-line runner all accept older designs. A migration keeps what a design meant: an upgraded design
simulates as it did before. Version 2 split a database's query time into read and write times; version 1 designs
had no writes, so they are upgraded with a write share of 0.

---

## 4.6 Security & abuse

- Grading runs only server-side on server-held hidden scenarios. Scenarios are never sent to the client.
- Submission rate limits per user (grading is the expensive endpoint).
- Event budget + wall-clock timeout per grading job.
- Validate every design against zod schemas plus sanity limits (max nodes, max replicas) before it reaches the engine.

---

## 4.7 Infrastructure & deployment (keep it boring)

- **Early stage:** web on Vercel/Netlify/Cloudflare Pages (static SPA); API + workers on Fly.io/Render/Railway; managed Postgres (Neon/Supabase) and managed Redis (Upstash).
- Everything containerized (Docker) from day 1, so moving to AWS/GCP later is mechanical.
- **CI:** GitHub Actions: typecheck, lint, unit tests, engine validation suite, content validation, E2E smoke, engine benchmark.
- Environments: `preview` per PR (web), `staging`, `prod`.

---

## 4.8 Engineering practices

- **ADRs** (Architecture Decision Records) in `docs/adr/` for each significant choice. Short: context, decision, consequences.
- Conventional commits + changesets for package versioning (the engine version matters for grading).
- Strict TS, no `any` in `engine` and `schema`.
- Engine coverage target high (>90%); UI coverage targeted at logic, not snapshots.
- Feature flags for unfinished components.

---

## 4.9 Things deliberately NOT chosen

| Option | Why not (for now) |
|---|---|
| Next.js | The core app is a heavy client-side editor; SSR adds complexity with little benefit. A separate marketing site can use Next/Astro later for SEO. |
| Rust/WASM engine | Premature. Port the hot core later if profiling demands it; the package boundary makes that possible. |
| Microservices | A modular monolith keeps the initial API and grading workers deployable with less operational overhead. |
| GraphQL | No need for it. tRPC/REST covers the access patterns. |
| D3 for the editor | React Flow handles editor interactions much better; D3 is fine for custom charts if ever needed. |
