# System Design Interactive

A LeetCode-style platform for **system design**. Instead of writing code, users place infrastructure blocks
(load balancers, servers, caches, databases, queues, CDNs...), configure them, and run a **realistic traffic
simulation** to see whether the design meets its targets: latency, error rate, availability, and cost.

> Status: early development. The simulation engine (Phase 0) and the Sandbox (Phase 1) are built: a browser
> editor with clients, DNS, load balancers, API gateways, CDNs, servers, server groups that scale, databases (with read replicas and shards),
> caches, object storage, queues, workers and external services, running a live simulation. Problem mode is built:
> seventy-two interactive lessons, twenty-seven of them case studies, teach system design step by step, and twenty-eight
> Foundations problems, three of them in three phases, can be solved and checked in the browser. See the
> [Roadmap](docs/07-roadmap.md).

## Getting started

Requires Node.js 24 and pnpm (enabled with `corepack enable`).

```bash
pnpm install
pnpm dev                                   # the Sandbox in the browser
pnpm sim run examples/two-servers.json     # simulate a design file in the terminal
pnpm test                                  # all tests, including the engine validation suite
```

The [examples](examples/README.md) folder has designs that show common situations, such as a database
bottleneck and the effect of a cache. They can be run with `pnpm sim run` or imported in the Sandbox.

## Planning documents

Read them in this order:

| # | Document | What it covers |
|---|----------|----------------|
| 1 | [Product vision](docs/01-product-vision.md) | What we're building, for whom, what is in scope and what is out |
| 2 | [Simulation engine](docs/02-simulation-engine.md) | **The core of the product.** How we model real systems faithfully |
| 3 | [Component catalog](docs/03-component-catalog.md) | Every block, its configuration, its behavior, realistic default numbers |
| 4 | [Technical architecture](docs/04-technical-architecture.md) | React/Node stack, monorepo layout, rendering, data flow |
| 5 | [Problems & grading](docs/05-problems-and-grading.md) | Problem format, how solutions are judged, content strategy |
| 6 | [UX & visualization](docs/06-ux-and-visualization.md) | Editor, traffic on connections, dashboards, the learning loop |
| 7 | [Roadmap](docs/07-roadmap.md) | Phased delivery plan with exit criteria |
| 8 | [Open design questions](docs/08-decisions-needed.md) | Decisions to resolve as implementation proceeds |
| 9 | [Glossary](docs/09-glossary.md) | System design concepts explained, as a reference while reading |

The [Glossary](docs/09-glossary.md) defines the system design terms used throughout these documents.
