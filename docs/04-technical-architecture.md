# 4. Technical Architecture

The app is a static front end: a React client that runs the simulation in a Web Worker and keeps designs and progress
in the browser. There is no backend, no account and no server-side state, and none is planned. The simulation engine
and the shared schemas are separate packages in strict TypeScript, which a command-line runner uses as well.

---

## 4.1 High-level architecture

```
┌──────────────────────────── Browser ─────────────────────────────┐
│                                                                  │
│  React app (apps/web)                                            │
│   ├── Editor canvas (React Flow)  ◄── design state (Zustand)     │
│   ├── Traffic on connections (animated edges, live store)        │
│   ├── Side panels, config forms generated from the schemas       │
│   ├── Lessons, problems, glossary  ◄── @sdi/content              │
│   └── Charts (uPlot)                                             │
│            ▲  metrics (1 Hz)                 │ commands          │
│            │                                  ▼                  │
│  Web Worker: @sdi/engine   (live runs and Check solution)        │
│                                                                  │
│  Local storage: designs, progress, own problems                  │
└──────────────────────────────────────────────────────────────────┘
        ▲ links and files: a design, a recorded run, a problem

Terminal: apps/cli ── the same @sdi/engine, in Node.js
```

The engine knows nothing about where it runs. The app, the command-line runner and the content tests use the same
package, so a problem that passes its tests behaves the same way in the app.

---

## 4.2 Monorepo layout

**pnpm workspaces + Turborepo.**

```
system-design-interactive/
├── apps/
│   ├── web/                 # React app (Vite)
│   └── cli/                 # `pnpm sim`: simulates a design file in the terminal
├── packages/
│   ├── engine/              # Simulation engine: pure TS, no DOM or Node.js dependencies
│   ├── schema/              # zod schemas: designs, component settings, scenarios, problems, lessons, shared runs
│   └── content/             # Lessons, problems, metric explanations and the glossary, as typed data
├── docs/                    # Design documents and ADRs
├── examples/                # Design files to simulate or import
├── tsconfig.base.json       # Shared compiler settings, extended by each package
├── biome.json               # Lint and format rules for the whole repository
└── turbo.json
```

Why this split:
- `engine` depends only on `schema`. It can be tested, benchmarked and versioned independently.
- Components are **data-driven**: a component is its settings schema in `schema`, its behavior in `engine` and its
  labels in the web app. The inspector forms are generated from the schemas.
- `content` lives in git: problems and lessons are versioned with the engine and checked by tests (every problem's
  reference solution must pass, and its starting design must fail. See [Problems & grading](05-problems-and-grading.md)).

Content text marks glossary terms with `[[id]]` (or `[[id|other words]]`) and emphasis with
`**text**`; the web app shows a marked term with a dotted underline and its definition on hover or keyboard
focus. Tests check each entry's shape and that every marked term exists in the glossary.

---

## 4.3 Frontend

| Concern | Choice | Reasoning |
|---|---|---|
| Build | **Vite** | Fast, first-class worker support |
| Routing | **None** | The app has three modes (Sandbox, Lessons, Problems) kept in a store. A shared run is read from the `#run=` part of the address. |
| Graph editor | **React Flow (@xyflow/react)** | Industry standard for node editors; custom nodes are plain React components; handles pan/zoom/selection/minimap |
| Traffic on connections | **CSS-animated dashes inside a custom React Flow edge**, with a label for the numbers | Follows React Flow's own edge path, runs in the browser's animation engine rather than per-frame JavaScript, and costs the same at any traffic. A canvas overlay remains an option for a later per-request trace view. See [ADR 0002](adr/0002-traffic-shown-on-connections.md). |
| App state | **Zustand** | Simple, fast, works with React Flow's own store patterns |
| Undo/redo | **Snapshots of the design** in the design store: the previous designs (up to 100) and the undone ones; no library | Expected in any professional editor. Every edit already produces a new, immutable design that shares unchanged nodes with the old one, so keeping earlier designs is cheap and no edit needs its own reverse operation, which a command pattern would. Edits that change nothing are not recorded. The history is not saved with the design. |
| Forms | **Generated from the zod schemas** in `@sdi/schema`: each field carries a title, description, unit and limits (`.meta()`), exported as JSON Schema (`nodeJsonSchema`) that the inspector renders; no form library | One schema describes, validates and labels each field, so a new component's settings need no form code. Inspector edits apply one field at a time on blur or Enter, which a form library would not simplify. |
| Charts | **uPlot** | Built for high-frequency streaming time series and tiny. Recharts struggles with live data. |
| Styling | **Plain CSS** with custom properties for colors, spacing and type (`apps/web/src/ui/tokens.css`) | One theme and few shared elements; a utility framework or component library would add more than it saves |
| Worker comms | Plain `postMessage` with a typed message list (`apps/web/src/simulation/protocol.ts`); transferable `ArrayBuffer`s if a high-volume stream (such as request traces) is added | Few message types, and the worker pushes updates on its own timer rather than answering calls, so an RPC library such as Comlink adds little. Every message between the threads is visible in one file. |
| Testing | **Vitest** + Testing Library | Tests drive components through what a user sees and does |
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

## 4.4 What is stored, and where

| Data | Where | Leaves the device |
|---|---|---|
| Sandbox design, problem designs, progress, layout | Local storage | Only when exported to a file |
| Problems made in the app | Local storage ([ADR 0025](adr/0025-problems-made-in-the-app.md)) | When saved as a file |
| A shared design or recorded run | The part of the link after `#` ([ADR 0026](adr/0026-shared-runs-in-links.md)) | In the link; browsers do not send that part to the server |

Clearing the browser's data removes everything that was not exported.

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

## 4.6 Untrusted input

The only input the app did not make itself is a file or a link someone else made: a design, a problem or a shared run.

- Each is parsed with the zod schemas, which limit every number, before anything uses it. What does not parse is
  refused with a message.
- The simulation runs in a Web Worker, so a heavy design slows its own run and leaves the page responsive.
- Text in a problem is rendered as text with a small set of marks (`[[term]]`, `**bold**`), never as HTML.
- A problem's id from a file gets a prefix that built-in problems do not have, so it cannot replace one of them.

---

## 4.7 Build and deployment

- `pnpm build` writes a folder of static files (`apps/web/dist`) that any static host can serve. No environment
  variables or services are needed.
- **CI:** GitHub Actions runs lint, type checks, every test (including the engine validation suite and the content
  checks), the production build and a smoke test of the command-line runner.

---

## 4.8 Engineering practices

- **ADRs** (Architecture Decision Records) in `docs/adr/` for each significant choice. Short: context, decision, consequences.
- Conventional commits.
- Strict TS, no `any` in `engine` and `schema`.
- Engine coverage target high (>90%); UI coverage targeted at logic, not snapshots.

---

## 4.9 Things deliberately NOT chosen

| Option | Why not (for now) |
|---|---|
| Next.js | The app is a client-side editor with nothing to render on a server. |
| Rust/WASM engine | Premature. Port the hot core later if profiling demands it; the package boundary makes that possible. |
| A backend | Nothing the app does needs one: checks run on the device, and links and files carry what is shared. |
| D3 for the editor | React Flow handles editor interactions much better; D3 is fine for custom charts if ever needed. |
