# 7. Roadmap

Each phase has an **exit criterion**. Later phases depend on the preceding phase meeting its exit criteria,
except that Phase 3 is optional and Phase 4 does not depend on it.
Timeline ranges are estimates, not commitments.

---

## Phase 0: Foundations & engine spike (2-4 weeks)

**Goal:** validate the feasibility and performance of the simulation engine before building the UI.

- Monorepo skeleton (pnpm, Turborepo, TS strict, Vitest, Biome for lint and format, CI).
- `@sdi/engine` headless: clock, event queue, seeded RNG, Clients → Server → (LB) topology.
- Lognormal/exponential service times, bounded queue, rejections.
- Metrics with HDR histograms.
- **Validation suite:** M/M/1, M/M/c, Little's Law within tolerance.
- CLI runner: `pnpm sim run examples/two-servers.json` validates a design file, simulates it and prints a
  metrics table. Run length, warm-up and seed are command-line options; scripted scenarios come later.
- Benchmark: events/sec on a reference topology.

**Exit criterion:** the M/M/c validation passes, and a 3-node topology at 5k RPS simulates 60 s of sim
time in < 2 s wall time.

---

## Phase 1: Sandbox MVP (4-8 weeks)

**Goal:** a free-form editor where you can build, run and *see* a simulation.

- React app, React Flow canvas, palette, inspector forms generated from zod schemas.
- Components: Clients, Load Balancer, Server, Database, Cache (wave 1).
- Handler presets (direct call, cache-aside, read-replica routing). Implemented as behavior that follows from
  the connections (engine §2.4); an explicit choice between patterns is needed once there is more than one
  pattern for the same connections, such as write-through next to cache-aside.
- Engine in a Web Worker; play/pause/speed controls. The simulation runs until stopped.
- Live traffic control: change the request rate during a run and watch the system react.
- Traffic shown on connections: animated edges with per-connection labels.
- Node heat and live badges; metrics bar; latency/throughput/utilization charts.
- Save/load designs to local storage; export/import JSON.
- Undo/redo.

**Exit criterion:** problem-1 behavior works end-to-end in Sandbox, and a first-time user can understand
what is happening without additional explanation.

---

## Phase 2: Problem mode, local (3-5 weeks)

- Problem format + content package + CI content validation.
- Problem view: story, locked nodes, SLO tiles, hints.
- Local "check" against the visible scenario.
- Bottleneck detector v1 + failure explanation report.
- First 5 Foundations problems.
- Learn cards for those concepts.

**Exit criterion:** every problem and lesson can be completed in the browser with only the help the app gives.

**Progress:** the problem format, the content package with its validation tests, problem mode in the editor
(brief, locks, targets on the tiles, hints), Check solution against the visible and hidden scenarios with
three seeds, bottleneck detection v1 with a result report, and problems 1 to 39 are built (problem 6 is built
from scratch). The local check goes
further than planned: it also runs the hidden scenarios, in the browser. In place of learn cards, the concepts
are taught by interactive lessons: step-by-step explanations with tasks on the canvas that the app detects,
seventy-six of them so far, and a glossary whose definitions appear wherever a term is used. The exit
criterion is met: every lesson, and every phase of every problem through its guide, has been completed in the browser.

Some items from later phases were brought forward because problems and lessons needed them: database sharding
(wave 4), client retries with backoff and jitter, and cache expiry with request coalescing (Phase 4 reliability
mechanics), each with validation tests. A CDN, object storage and an API gateway with a rate limit (wave 2) are
simulated too, with a simple network round trip between users and the data center
([ADR 0004](adr/0004-cdn-object-storage-and-network-round-trips.md)), and so are external services that servers
and workers call ([ADR 0006](adr/0006-external-services-and-requests-in-progress.md)), including outages of
them ([ADR 0008](adr/0008-circuit-breakers-and-optional-calls.md)), the first of the Phase 4 failure events. Other components, such as a search
index or logging, can be drawn as planned components for sketching a system, but are not simulated. (DNS was
first one of them and is simulated since Phase 4.)

---

## Phase 3: Backend & real platform (optional)

Only needed for a hosted version with accounts, which is not planned. The app works without it.

- Fastify API, Postgres, Drizzle, auth.
- Save designs to account, progress tracking.
- Submission pipeline: BullMQ + grader workers, hidden scenarios, multi-seed.
- Results history, cost percentile ranking.
- Shareable read-only design links.
- Deploy: staging + prod, monitoring, error tracking.

**Exit criterion:** public beta with 15 Foundations problems.

---

## Phase 4: Depth (ongoing)

**Progress:** every item below has a first version built. Further depth (more failure kinds, more case-study
steps) can continue here; the larger items of Phase 5 are not started.

- Wave 3 components: Regions/AZs, DNS, Autoscaling. Availability zones are a label on servers with a zone outage
  that crashes every server in a zone ([ADR 0019](adr/0019-availability-zones.md)), practised in problem 36. Autoscaling is built as a server group
  ([ADR 0010](adr/0010-server-groups-that-scale.md)), with a lesson and problem 28. DNS failover between regions is
  built ([ADR 0011](adr/0011-dns-failover.md)); a region is drawn as its own load balancer and servers, and a region
  outage is the crash of all its servers. The regions lesson has hands-on steps with it, and problem 29 asks for a
  failover that survives a region outage. Users and regions can have a location, with a round trip between places,
  and the DNS can send each user to the nearest region ([ADR 0013](adr/0013-locations-and-nearest-region-routing.md)),
  with steps at the end of the regions lesson and problem 30. Calls between regions wait for the round trip between
  them ([ADR 0014](adr/0014-calls-between-regions.md)), and the regions lesson shows servers near the users with
  their data far away. A database can have a copy in another region, copied asynchronously or synchronously
  ([ADR 0015](adr/0015-copies-of-a-database-in-other-regions.md)), also shown in the regions lesson. A database
  can go down, and its copy can take over, losing the writes still on their way
  ([ADR 0016](adr/0016-database-outages-and-copies-that-take-over.md)), practised in problem 31. The DNS can also
  share users out by weight ([ADR 0017](adr/0017-weighted-dns-routing.md)), shown at the end of the regions lesson
  and practised in problem 32. (Queue and Worker, then CDN, Object storage and API Gateway,
  were brought forward into Phase 2; see [ADR 0003](adr/0003-background-work-through-queues.md) and
  [ADR 0004](adr/0004-cdn-object-storage-and-network-round-trips.md).)
- Chaos events and failure scenarios. Built so far: crashes of servers, outages of external services and of
  databases, region outages as crashes of every server in a region, and slow-downs ([ADR 0012](adr/0012-slow-downs.md)).
- Reliability mechanics: retries, circuit breakers, health checks. Server crashes and load balancer health checks
  are built ([ADR 0009](adr/0009-server-crashes-and-health-checks.md)), with a lesson and problem 27, and so is
  outlier detection, which takes out a server that keeps failing ([ADR 0018](adr/0018-outlier-detection.md)),
  practised in problem 35.
- Traces + waterfall view. A first version is built: sampled request traces in live runs and a waterfall of
  the slowest, a typical or a failed recent request in the charts drawer.
- First case-study tracks (URL shortener, Rate limiter).
- Live editing of components during runs (adding servers, resizing caches). Traffic changes arrive in Phase 1.
  Settings, such as cores, a cache's size or a load balancer's health checks, change in the running simulation.
  Adding or removing components starts a new run with empty queues, and the charts and clock carry on across
  it with the change marked.

## Phase 5: Scale & community (later)

**Progress:** serverless functions are built ([ADR 0020](adr/0020-serverless-functions.md)), with a lesson and
problem 33, and so are event streams with partitions ([ADR 0021](adr/0021-event-streams.md)), with steps in the
message log case study, a lesson and problem 34. A NoSQL database keeps copies of each item on several machines and
lets reads and writes choose how many must answer ([ADR 0023](adr/0023-nosql-database-with-copies-and-consistency.md)), with a lesson and problems 37 and 38. A search index answers searches by words, fed by a database whose changes it
works in afterwards ([ADR 0024](adr/0024-search-indexes-fed-by-a-database.md)). Sharding and copies of a database in other regions came earlier,
in Phases 2 and 4. A Sandbox design can carry its own targets and be checked
against them as a problem is ([ADR 0022](adr/0022-targets-of-ones-own.md)), and be made into a full problem, tested and
shared as a file ([ADR 0025](adr/0025-problems-made-in-the-app.md)). Community problems need a backend and are not planned.
Any design, or a run with everything changed during it, can be shared as a link or shown inside another page
([ADR 0026](adr/0026-shared-runs-in-links.md)).

- Wave 4-5 components (sharding, streams, serverless, multi-region data).
- Hybrid fluid engine for very high RPS, if profiling demands it.
- Problem authoring UI, community problems with moderation.
- Replays, embeds (great for blogs: "here's a live simulation of a retry storm").

---

## Risk register

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Simulation feels unrealistic to experienced engineers | Medium | **Critical** | Validation suite, sourced calibration, early review by experienced engineers and SREs |
| Handler/behavior config too complex for beginners | High | High | Presets first, advanced editor hidden; guides that explain each step |
| Performance: animation jank or slow sim | Medium | High | CSS-animated edges, stable nodes with a live store, worker, benchmarks in CI from Phase 0 |
| Scope creep (too many components before the core is good) | **High** | High | Strict waves; exit criteria per phase |
| Content creation is slower than code | High | Medium | Authoring in-app, CI validation, templates |
| Legal: copying existing question banks/solutions | Low (if careful) | High | Original content only; crawl for topics, never text |
