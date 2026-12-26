# 7. Roadmap

The project is built in phases, each with something to show for itself before the next begins. This page says what each
phase set out to do and what it built.

| Phase | Goal | Status |
|---|---|---|
| 0 | A validated, fast simulation engine | Done |
| 1 | The Sandbox: build a design, run it, see what happens | Done |
| 2 | Problems and lessons | Done |
| 3 | A backend | Dropped |
| 4 | Depth: failures, regions, case studies | Every item built; more can be added |
| 5 | Scale and sharing | Every item built; more can be added |

---

## Phase 0: Foundations and engine

**Goal:** show that the simulation is feasible, correct and fast enough before building an interface on it.

- The monorepo, with strict TypeScript, tests, lint and CI.
- `@sdi/engine` without an interface: clock, event queue, seeded random streams, service times, bounded queues, latency
  histograms.
- The validation suite against queueing theory ([Simulation engine §2.10](02-simulation-engine.md)).
- The command-line runner (`pnpm sim run`) and the benchmark (`pnpm bench`).

**Exit criterion (met):** the M/M/c validation passes, and a 3-node design at 5,000 requests a second simulates 60 seconds
in under 2 seconds of wall time.

---

## Phase 1: Sandbox

**Goal:** a free-form editor where a design can be built, run and *seen*.

- The canvas, the palette, and settings forms generated from the schemas.
- Clients, load balancers, servers, databases and caches.
- The engine in a Web Worker, with play, pause, speed and live traffic control.
- Traffic on connections, live numbers on components, metric tiles and charts.
- Undo and redo, saving in the browser, export and import.

**Exit criterion (met):** the behavior of problem 1 works from end to end in the Sandbox.

---

## Phase 2: Problems and lessons

**Goal:** learning by solving, with everything needed to do so in the app.

- The problem format, Check solution with visible and hidden scenarios over three seeds, and a report that names the
  bottleneck.
- Forty-six Foundations problems, each with hints and a step-by-step guide.
- One hundred and one lessons with tasks the app detects on the canvas, thirty-one of them case studies.
- A glossary whose definitions appear wherever a term is used.
- Components the content needed: queues, workers, CDNs, object storage, API gateways, external services, sharding, client
  retries, cache expiry and a network round trip.

**Exit criterion (met):** every lesson, and every phase of every problem through its guide, has been completed in the
browser with only the help the app gives.

---

## Phase 3: Backend (dropped)

An earlier plan had a hosted version with accounts, server-side grading and rankings. The app is a static front end
and does not need them: checks run in the browser, progress is kept on the device, and designs, runs and problems are
shared as links and files. The phase keeps its number so that references to later phases stay valid.

---

## Phase 4: Depth

**Goal:** failures and geography, which decide how real systems are built.

| Built | Decision record | Practiced in |
|---|---|---|
| Circuit breakers, optional calls and outages of external services | [0008](adr/0008-circuit-breakers-and-optional-calls.md) | Problem 26 |
| Server crashes and load balancer health checks | [0009](adr/0009-server-crashes-and-health-checks.md) | Problem 27 |
| Server groups that scale with their load | [0010](adr/0010-server-groups-that-scale.md) | Problem 28 |
| DNS failover between regions | [0011](adr/0011-dns-failover.md) | Problem 29 |
| Slow-downs | [0012](adr/0012-slow-downs.md) | Problem 35 |
| Locations, and routing to the nearest region | [0013](adr/0013-locations-and-nearest-region-routing.md) | Problem 30 |
| Calls between regions | [0014](adr/0014-calls-between-regions.md) | The regions lesson |
| Database copies in other regions | [0015](adr/0015-copies-of-a-database-in-other-regions.md) | The regions lesson |
| Database outages and copies that take over | [0016](adr/0016-database-outages-and-copies-that-take-over.md) | Problem 31 |
| Weighted DNS routing | [0017](adr/0017-weighted-dns-routing.md) | Problem 32 |
| Outlier detection | [0018](adr/0018-outlier-detection.md) | Problem 35 |
| Availability zones | [0019](adr/0019-availability-zones.md) | Problem 36 |

Request traces with a waterfall view, changing settings while a run continues, and the case-study lessons also belong to
this phase.

---

## Phase 5: Scale and sharing

**Goal:** the remaining building blocks of large systems, and ways to pass on what was built.

| Built | Decision record | Practiced in |
|---|---|---|
| Serverless functions | [0020](adr/0020-serverless-functions.md) | Problem 33 |
| Event streams with partitions | [0021](adr/0021-event-streams.md) | Problem 34 |
| Targets for a design of one's own | [0022](adr/0022-targets-of-ones-own.md) | The Sandbox |
| A NoSQL database with copies and quorums | [0023](adr/0023-nosql-database-with-copies-and-consistency.md) | Problems 37 and 38 |
| Search indexes fed by a database | [0024](adr/0024-search-indexes-fed-by-a-database.md) | Problem 39 |
| Problems made in the app and shared as files | [0025](adr/0025-problems-made-in-the-app.md) | The Sandbox |
| Designs and runs shared as links, or embedded in a page | [0026](adr/0026-shared-runs-in-links.md) | The Sandbox |
| Counts in windows of time, with late events | [0027](adr/0027-windows-and-late-events.md) | Problem 42 |
| Workers that run on a schedule, paid for while they run | [0028](adr/0028-workers-on-a-schedule.md) | Problem 43 |
| Rows locked by the writes that change them | [0029](adr/0029-row-locks.md) | Problem 44 |
| An estimate of what traffic adds to the bill | [0030](adr/0030-charges-for-traffic-beside-the-price-of-the-machines.md) | The lesson on costs |
| A limit on how long the jobs of some users wait | [0031](adr/0031-a-job-wait-limit-for-some-users.md) | Problem 48 |

---

## Risks

| Risk | What is done about it |
|---|---|
| The simulation teaches something false | The validation suite, a comparison with a real service and published figures ([Accuracy](10-accuracy.md)), and stating what is not modeled |
| Too much configuration for a beginner | Behavior follows from the connections, problems and lessons offer only the components they need, and guides explain each step |
| A slow or stuttering interface | The engine in a worker, CSS-animated connections, live numbers outside the React tree, a benchmark |
| Components added faster than they are taught | Work in waves ([Component catalog §3.10](03-component-catalog.md)), each with lessons or problems that use it |
| An engine change silently breaks content | Every problem and lesson task is checked by tests on every change |
| Copying existing question banks | Original content only: research informs topics, never text |
