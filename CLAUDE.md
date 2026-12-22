# CLAUDE.md

Guidance for AI coding agents working in this repository.

## Project

System Design Interactive is a browser app for learning system design. Users build architectures from
infrastructure components, run a traffic simulation, and see whether the design meets its latency, error-rate,
availability and cost targets.

**Status:** Phase 4, depth, has every item built, and Phase 5 has started with serverless functions, event streams, a NoSQL database, a search index,
problems made in the app and shared as files, and runs shared as links ([Roadmap](docs/07-roadmap.md)). The app is a static front end: a backend, accounts and
community features are not planned. The project is a learning tool, with no monetization. Phase 0 delivered the engine core and its
validation suite; Phase 1 the Sandbox: the editor in `apps/web` with five components, a live simulation in a Web
Worker, charts and cost. Phase 2: scenarios, checking a design against targets, a bottleneck detector,
queues and workers, a CDN, object storage and an API gateway with a rate limit (wave 2, brought forward), external
services, a network round trip and client timeouts, the problem format (with phases), thirty-nine Foundations problems in
`packages/content`, problem mode in the web app, a glossary, and interactive lessons (seventy-six so far, with
case studies at level 9) with tasks the app detects on the canvas. Phase 4 so far: server crashes and load
balancer health checks, outlier detection, availability zones, request traces with a waterfall view, server groups that scale with their load, DNS failover between regions, routing users to the nearest region or by weight, distance between regions, database copies in other regions, database outages with copies that take over, and slow-downs.

## Read first

The documents in `docs/` are the source of truth. Read the ones relevant to your task before making changes:

| Task | Read |
|---|---|
| Anything | [README](README.md), [Design questions](docs/08-decisions-needed.md) |
| Simulation engine | [Simulation engine](docs/02-simulation-engine.md), [Component catalog](docs/03-component-catalog.md) |
| App structure, tooling | [Technical architecture](docs/04-technical-architecture.md) |
| Problems, grading, content | [Problems & grading](docs/05-problems-and-grading.md) |
| UI | [UX & visualization](docs/06-ux-and-visualization.md) |
| Scope and sequencing | [Roadmap](docs/07-roadmap.md) |

If an implementation needs to diverge from a document, update the document in the same change. Record
significant technical decisions as ADRs in `docs/adr/` (context, decision, consequences).

## Current scope

- Work follows the roadmap phases in order. Do not start work from a later phase, or add components beyond
  the current wave ([Component catalog §3.10](docs/03-component-catalog.md)), unless explicitly asked.
- The app is client-only: the simulation runs in the browser and designs are stored locally with JSON
  export/import. There are no accounts and no backend, and none is planned.

## Architecture rules

- **Monorepo:** pnpm workspaces + Turborepo. Internal packages use the `@sdi/` scope.
- **The engine (`@sdi/engine`) is pure TypeScript** with no DOM or Node.js runtime dependencies. It depends
  only on `@sdi/schema`.
- **Determinism:** the same design, scenario and seed must produce identical results.
  - Simulated time is integer microseconds. No floating-point time.
  - No `Date.now()`, `Math.random()` or other ambient nondeterminism inside the engine.
  - Seeded PRNG with a separate stream per node. Event ties are broken by a monotonic sequence number.
- **The engine knows nothing about rendering.** It emits metrics, sampled particles and traces. The UI
  decides what to draw.
- **Data-driven catalog:** a component is defined by its config schema, engine behavior and UI metadata.
  Adding a component should not require editor changes.
- **Shared schemas:** zod schemas in `@sdi/schema` are the single contract for designs, component configs,
  scenarios and results. Saved designs carry a `schemaVersion` with migrations.
- **Guidance content is data,** separate from UI components, and rendered according to a guidance level.
- **UI performance:** the engine runs in a Web Worker. React does not re-render per animation frame. Traffic
  on connections is a CSS animation inside the edge, and live numbers reach nodes and edges through a store
  each one subscribes to ([ADR 0002](docs/adr/0002-traffic-shown-on-connections.md)).

## Code standards

- TypeScript strict mode. No `any` in `engine` or `schema`.
- Biome for linting and formatting ([ADR 0001](docs/adr/0001-biome-for-lint-and-format.md)). Run `pnpm format`
  before handing over changes; CI fails on unformatted code.
- Tests with Vitest. Engine changes need tests; behavior changes to the simulation need validation-suite or
  golden-scenario coverage ([Simulation engine §2.10](docs/02-simulation-engine.md)).
- Watch engine performance. Benchmarks run in CI once they exist.
- Conventional commits.

## Code quality

- Tests check behavior through a module's public interface and keep passing when the implementation is
  rewritten without changing behavior. Do not test private helpers or mock a module's own internals.
- Expected values come from an independent source: a worked example, a known analytical result, or the
  spec. Never recompute them the way the code does.
- For engine logic and bug fixes, write the failing test first, then the smallest change that passes.
  Refactor as a separate step once tests pass.
- Prefer deep modules: a small interface over substantial behavior. Do not add layers, options or
  abstractions for needs that do not exist yet; a module that would not be missed if deleted should not exist.
- Pass dependencies in (simulation, random stream, store) instead of creating them inside; return results
  instead of changing arguments where practical.
- Names describe what something is or does in the project's terms ([Glossary](docs/09-glossary.md)).
- Fixing a bug starts with a quick check that reproduces it (a test, a CLI run or a browser script), which
  then stays as a regression test.
- Comments explain why, not what, and describe the code, never the discussion that produced it.

## Commands

Run from the repository root:

| Command | What it does |
|---|---|
| `pnpm install` | Install dependencies for all packages |
| `pnpm dev` | Start the web app's dev server (Vite) |
| `pnpm build` | Build the web app for production into `apps/web/dist` (Turborepo, cached) |
| `pnpm typecheck` | Type-check every package (Turborepo, cached) |
| `pnpm test` | Run all tests, including the engine validation suite (Turborepo, cached) |
| `pnpm lint` | Check lint rules and formatting with Biome (fails on any problem) |
| `pnpm format` | Apply Biome formatting, import sorting and safe lint fixes |
| `pnpm bench` | Run the engine benchmark (not cached, so it always measures) |
| `pnpm --filter @sdi/engine compare` | Compare the engine with a real web service on this machine (about a minute, not in CI) |
| `pnpm coverage` | Run every package's tests with a coverage summary (slower than `pnpm test`) |
| `pnpm sim run <design.json>` | Validate and simulate a design file, e.g. `examples/two-servers.json` (`--help` for options) |
| `pnpm --filter @sdi/engine <script>` | Run a script in one package |

## Documentation standards

This is a public repository. Everything committed must read as professional project documentation.

- Docs describe the project: scope, design, decisions and their technical rationale. They do not describe
  the conversations or working sessions that produced them.
- No personal information, private notes, or individual preferences presented as project requirements.
- Write decisions as project direction ("The app does not require accounts"), not as
  recommendations from one person to another.
- Be precise about certainty. Label unsourced numbers as initial estimates. Validation tests check specific
  cases; do not claim they prove the simulator correct.
- Content (problems, explanations, solutions) must be original. Research can inform topics; do not copy
  text, diagrams or solutions from other sources.
- Use plain language and define terms, or link to the [Glossary](docs/09-glossary.md).
