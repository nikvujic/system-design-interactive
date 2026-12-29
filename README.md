# System Design Interactive

A browser app for learning **system design** by practice. Instead of writing code, users place infrastructure blocks
(load balancers, servers, caches, databases, queues, CDNs...), configure them, and run a **realistic traffic
simulation** to see whether the design meets its targets: latency, error rate, availability, and cost.

> Status: working and usable. It runs entirely in the browser, with no accounts and no backend, and is a learning tool,
> not a commercial product. The [Roadmap](docs/07-roadmap.md) lists what has been built.

![The Sandbox: users, a load balancer, three servers, a cache and a database, with a simulation running](docs/images/sandbox.webp)

## What it does

- **Sandbox:** build a design from clients, DNS, load balancers, API gateways, CDNs, servers, server groups that
  scale, serverless functions, databases (with read replicas, shards and copies in other regions), NoSQL databases,
  search indexes, caches, object storage, queues, event streams, workers and external services. Press play to watch
  traffic flow, queues fill and latency climb, and change settings or traffic while it runs.
- **Failures:** crash servers, take databases and external services down, slow components down, and watch health
  checks, outlier detection, circuit breakers, retries, DNS failover and database copies that take over respond.
- **Regions:** place users and regions on continents, and route users by failover, nearest region or weight.
- **Lessons:** one hundred and one interactive lessons, thirty-one of them case studies, teach system design step by
  step, with tasks the app detects on the canvas.
- **Problems:** fifty-three Foundations problems, three of them in three phases and three in two, each checked in the
  browser against hidden scenarios and several seeds, with a report on what held the design back.
- **Your own problems:** turn Sandbox designs into a problem, prove that it can be solved, and share it as a file.
- **Sharing:** a link carries a design, or a run with everything that happened in it, for others to replay, edit or
  embed in a page. Nothing is uploaded.
- **Insight:** charts over time, request traces with a waterfall view, a monthly cost with an estimate of what traffic adds,
  the names each component has at large cloud providers, and a glossary whose definitions appear wherever a term is
  used.

Designs are saved in the browser and can be exported and imported as JSON.

![A problem: the brief and targets on the left, and a design with an overloaded database](docs/images/problem.webp)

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

## Documents

Read them in this order:

| # | Document | What it covers |
|---|----------|----------------|
| 1 | [Product vision](docs/01-product-vision.md) | What the app is, for whom, what is in scope and what is out |
| 2 | [Simulation engine](docs/02-simulation-engine.md) | **The core of the app.** How real systems are modeled, and how the results are validated |
| 3 | [Component catalog](docs/03-component-catalog.md) | Every component: its settings, its behavior, its price and what is left out |
| 4 | [Technical architecture](docs/04-technical-architecture.md) | Front end, engine and content packages, rendering, data flow |
| 5 | [Problems & grading](docs/05-problems-and-grading.md) | Problem and lesson formats, how solutions are judged, the curriculum |
| 6 | [UX & visualization](docs/06-ux-and-visualization.md) | Editor, traffic on connections, dashboards, the learning loop |
| 7 | [Roadmap](docs/07-roadmap.md) | The phases, and what each one built |
| 8 | [Design questions](docs/08-decisions-needed.md) | Questions answered during implementation, and those still open |
| 9 | [Glossary](docs/09-glossary.md) | System design concepts explained, as a reference while reading |
| 10 | [Accuracy](docs/10-accuracy.md) | How close the simulation is to theory, a real service and published figures, and what it leaves out |

The [Glossary](docs/09-glossary.md) defines the system design terms used throughout these documents.
