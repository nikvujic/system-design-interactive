# 2. Simulation Engine

The editor, the lessons and the checks all depend on the simulation engine. This document describes how it models
a system, what it leaves out, and how its results are validated so that the app does not teach misleading
conclusions.

---

## 2.1 Choosing a simulation approach

There are three standard ways to simulate a system like this:

| Approach | How it works | Strengths | Weaknesses |
|---|---|---|---|
| **A. Analytical (queueing formulas)** | Compute steady-state results with formulas (M/M/1, M/M/c, Little's Law) | Instant, exact for idealized cases | No time dimension, no failures, no retries, no animation. Breaks down for complex topologies. |
| **B. Fluid / time-stepped** | Every tick (e.g. 10 ms), compute *flow rates* between nodes and update queue levels like water in pipes | Scales to high RPS at low compute cost | Aggregated flows can obscure tail latency and individual request behavior |
| **C. Discrete-Event Simulation (DES)** | Every request is an entity. The engine jumps from event to event ("request arrives at LB at t=1.0032s") | Models per-request latency, retries, timeouts, cache hits per key, and trace samples | CPU cost grows with RPS × hops |

### The engine is a discrete-event simulation

- **DES (C) is the engine.** The most useful lessons (p99 spikes, retry storms, cascading timeouts, hot keys) only
  appear when individual requests are simulated.
- **Analytical results (A) are the validation reference.** Simulation results are compared with established
  queueing theory (§2.10) to check that the engine behaves as expected for well-understood models. These checks
  validate specific cases; they do not prove correctness for every topology or workload.
- **There is no fluid mode (B).** A hybrid that switches very busy nodes to flow rates would only be worth its
  complexity for traffic far beyond what the lessons and problems use.

### Performance

`pnpm bench` measures the engine in Node.js. On one development machine it processes about 6-7.5 million events a
second for clients → round robin → 3-8 servers with lognormal service times: 60 s of simulated time at 5,000
requests/second takes about 80 ms. Whole example designs (queues, a cache, a serverless function, a stream, a NoSQL
database, a search index, two regions) take between about 10 and 300 ms for 60 s each. The speed in a browser's Web
Worker has not been measured separately.

Problems state the traffic they simulate. Scaling traffic and capacity down together does not give the same result:
with many parallel servers waiting times drop, so queueing behavior is not scale-invariant.

---

## 2.2 Core concepts

| Concept | What it is |
|---|---|
| **Clock** | Simulated time in whole microseconds |
| **Event queue** | A min-heap ordered by time, then by a sequence number |
| **Random streams** | A seeded generator (xoshiro128**), with a separate stream per node and purpose |
| **Design** | Nodes and directed connections, from the editor or a file |
| **Node behavior** | What each kind of component does with a request |
| **Traffic sources** | One per clients node: when requests arrive and what they ask for |
| **Scenario** | A timeline of traffic changes, outages and slow-downs (§2.9) |
| **Telemetry** | Metrics, latency histograms, sampled traces and particles (§2.11) |

### Hard rules

1. **Determinism.** Same design + same scenario + same seed means bit-identical results. Without it, checks
   would not be fair, bugs could not be reproduced and runs could not be shared. Consequences:
   - Integer microsecond time, no `Date.now()`, no `Math.random()`.
   - Event ties broken by a monotonic sequence number.
   - A separate RNG stream per node, so adding a node doesn't change the random numbers other nodes draw.
     Otherwise adding an unrelated node would change a database's latency.
   - Known limit: sampling distributions uses `Math.log`, `Math.exp` and `Math.sqrt`. The JavaScript
     specification requires `Math.sqrt` to be exact but allows `Math.log` and `Math.exp` to differ slightly
     between engines (V8, SpiderMonkey, JavaScriptCore). Results are reproducible on one engine; identical
     results across browsers would need engine-independent implementations of those functions.
2. **The engine is pure TypeScript with no DOM or Node runtime dependencies.** The same engine package can
   run in a browser Web Worker for the app and in Node.js for the command-line runner and the tests.
3. **The engine knows nothing about rendering.** It emits telemetry, and the UI decides what to draw.

---

## 2.3 The request model

Each request is an entity that moves through the design. It carries:

- the moment its first try was sent, from which latency is measured, and how many tries it has made;
- whether it reads, writes or searches, and which data item it asks for, when the design has something that
  depends on them (a cache, a database, a CDN, a stream);
- when what it tells of happened, for an event sent late to a stream whose workers count in windows of time
  ([ADR 0027](adr/0027-windows-and-late-events.md));
- the travel time it has gathered (§2.6);
- a trace recorder, for the few requests that are followed (§2.11).

Clients set the share of writes, the share of reads that search, the number of data items and how skewed their
popularity is. Each choice is drawn from its own random stream per clients node, so changing the write share or
adding a cache does not change when requests arrive.

Popularity follows a **Zipf distribution**: in real systems a small number of items get most of the traffic (popular
users, viral posts). That is why caches work, and why hot keys overload one shard of a database. With uniformly
random items, caching would look ineffective and sharding perfectly balanced, and both conclusions would be
misleading.

Requests and responses have no size, so bandwidth and transfer time are not modeled, and there are no separate
operations with settings of their own: one clients node sends one mix of reads, writes and searches.

---

## 2.4 Node behavior: how a request is processed

A connection from a server to a cache and another to a database do not say what the server does with them. The
engine derives it from the set of connections, following the most common pattern for each, so designs need no
request-handling configuration. The server processes the request on a core and then:

- without a database, responds;
- with an external service, calls it first, before its cache or database;
- with a database, sends one query and waits for the answer before it responds;
- with a cache and a database, follows cache-aside: a read looks the item up in the cache, and on a miss queries
  the database and stores the item; a write goes to the database and then removes the item from the cache. Storing
  and removing cost no simulated time. A lookup the cache refuses fails the request;
- with a search index, sends it the searches, which otherwise go to the database;
- with a queue or a stream, after the steps above succeed, hands it one job or event and responds without waiting
  for it. A refused job fails the request. Workers take jobs from the queue and, with a database, write once per job
  ([ADR 0003](adr/0003-background-work-through-queues.md)).

Other patterns for the same connections, such as write-through, and requests that call several services in
parallel are not modeled. Lessons cover them with text and diagrams.

---

## 2.5 Resource model for a server

| Resource | Model | What it teaches |
|---|---|---|
| **CPU cores** | A request holds one core while it is processed, and waits in the queue for a free one | Vertical scaling, saturation |
| **Requests in progress** | An optional limit (`maxInProgress`) on requests worked on or waiting for something the server called | Why a slow dependency can fill a server whose CPU is idle |
| **Queue** | Bounded; when it is full, new requests are refused | Back-pressure, load shedding |

A request waiting for a cache, database or external service holds no core but still counts as in progress. Without
the limit a server behaves like an asynchronous one (Node.js, Go): a slow database raises latency but does not
exhaust it. With the limit it behaves like one with a thread per request
([ADR 0006](adr/0006-external-services-and-requests-in-progress.md)).

A database uses the same model, with queries as requests and separate service times for reads and writes. Its
connection limit counts queries running or waiting, and a query beyond it is refused, which fails the request. Idle
pooled connections, memory and network cards are not modeled.

### Service-time distributions

Real latencies are **right-skewed**: most requests are fast and a few are very slow. Service times are therefore
**lognormal** by default, set by their median and p99. **Exponential** and **constant** times are available too, mainly
for comparing with theory. The skew is what makes the p99 much larger than the p50.

---

## 2.6 Network model

Time spent travelling depends on where things are:

- **Users to the data center:** one round trip per clients node (`networkRoundTripMs`), and a shorter one to a CDN's
  edge (`edgeRoundTripMs`). A CDN miss adds the users' round trip to the origin.
- **Between regions:** the round trip between their locations, below.
- **Within a data center or region:** no time.

A request carries the travel time it has gathered, and it is added when the request's latency is measured, so
the request is not delayed inside the simulation and no load moves in time
([ADR 0004](adr/0004-cdn-object-storage-and-network-round-trips.md)). Bandwidth, jitter, packet loss and broken
links between components are not modeled.

Users and the entry of a region can have a location (North America, Europe or Asia). When both ends have one,
their round trip comes from a fixed table between places instead (initial estimates, 20 to 170 ms), and a
DNS routing to the nearest region picks each request's region before it is sent, so its travel is known from the
start and counts towards a client timeout ([ADR 0013](adr/0013-locations-and-nearest-region-routing.md)). Weighted
routing picks it the same way, at random by the targets' weights ([ADR 0017](adr/0017-weighted-dns-routing.md)).
Calls a server or worker makes to a component in another place are delayed by half the round trip each way, and
the caller keeps the request open meanwhile; calls within one place take no time. A component without a location
is where what sends to it is ([ADR 0014](adr/0014-calls-between-regions.md)).

---

## 2.7 Reliability mechanics

| Mechanic | Where it is set | What it shows |
|---|---|---|
| **Client timeouts** | Clients, external services | Abandoned requests keep loading the servers |
| **Retries** with backoff and jitter | Clients, queues | Naive retries multiply an overload (a retry storm) |
| **Circuit breaker** | External services | Failing fast lets a dependency recover |
| **Health checks** | Load balancer, DNS | A dead server keeps getting traffic until it is detected |
| **Outlier detection** | Load balancer | A server that is up but failing is taken out without any checks; never more than half |
| **Rate limiting** (token bucket) | API gateway, external services | Protecting the system by refusing requests |
| **Load shedding** | Queue sizes | Serving part of the traffic fast instead of all of it too late |
| **Autoscaling** | Server groups | New servers take time to start, so scaling lags the traffic |
| **Replication** | Databases | Replication lag, stale reads, failover and lost writes |

Traffic changes, outages and slow-downs (§2.9) set these off. Retry budgets appear in a lesson's diagram but not in
the simulation, and deadlines are not passed along to the components a request calls.

**Read replicas.** A database can have read replicas with the same settings as the primary.
Writes go to the primary; reads are spread over the replicas in turn. Replication is asynchronous: the primary
answers a write as soon as it has saved it, then sends the change to every replica, which applies it as a write of
its own. Applying a change is background work: it is never refused and does not use a connection, but it waits in the
replica's queue and uses its cores. The replication lag is the age of the oldest change some replica has not applied
yet. A read on a replica is stale if a newer version of its item has been saved on the primary; staleness is tracked
per item with version numbers. Two simplifications: real replicas usually apply changes in a separate process that
does not wait behind queued reads, so the lag of a busy replica is overstated here; and a replica applies a change at
the same cost as the original write. A check can require current data: `staleReadShare` is the share of database reads
after the warm-up that a replica answered with out-of-date data, over every database with replicas.

A database can also have copies: database nodes of their own, connected from it, usually in another place. A copy
answers reads, passes writes on to its source across the distance, and receives each saved change after half the
round trip between them, sharing the source's version numbers for staleness. A synchronous copy makes its source
wait for the change to be applied and confirmed before answering the write
([ADR 0015](adr/0015-copies-of-a-database-in-other-regions.md)).

**Calls to external services.** Servers and workers can call an external service with a
response time, a rate limit, a share of failing calls and a timeout after which callers give up, and a server can
limit its requests in progress, so a slow dependency can fill it while its cores are idle
([ADR 0006](adr/0006-external-services-and-requests-in-progress.md)). A circuit breaker can stop calls to
a service that keeps failing, and a request can go without an answer it does not need
([ADR 0008](adr/0008-circuit-breakers-and-optional-calls.md)). Retries on these calls are not simulated.

**Job retries.** A queue can have a failed job tried again a set number of times, after a wait
that doubles each time ([ADR 0007](adr/0007-retrying-failed-jobs.md)).

**Client retries.** Clients can retry a rejected request up to five times, after a fixed wait,
an exponentially growing one, or a random wait up to the exponential one (full jitter). Each retry is a new try of
the same request: it goes through the whole design again and adds load. Latency is measured from the first try, and
only the last try decides whether the request failed; a request still waiting to retry when a run ends counts as
failed, so long waits cannot hide failures. Rejected tries are retried, and with a client timeout, so are tries that
took too long; a timed-out try keeps loading the servers, which do not know it was abandoned. The validation
suite checks that retries cannot raise the number of requests a full server answers (§2.10); behaviour tests check
that retries which wait out a short burst recover nearly all the requests it refused, far more with jitter than
with one fixed wait.

**Changing settings during a run.** `LiveRun.retune(design)` applies a design whose
structure matches the running one (`structureKey`: the same nodes and connections, and the same settings that
decide how the simulation is built) from the current simulated time on. Servers, databases (with their replicas or
shards), caches and workers change cores, queue or connection limits and service times in place: extra cores start
waiting work at once, and with fewer cores running work finishes before anything new starts. A cache that shrinks
drops its least recently used items; a time to live set during a run starts for stored items at that moment.
Queues change their depth limit, and clients their write share and retries. Utilization is busy core time over
available core time, so it stays correct across a change in cores.

---

## 2.8 Caching model

Hit ratios are **emergent**: nobody sets "hit ratio = 90%". The size of the cache is a setting, and the hit ratio
follows from it and from the traffic, so a design shows what a larger cache buys for its price.

The cache is an exact LRU simulation of up to one million data items. Clients set how many different items are
requested and how skewed their popularity is; all clients share the same items. Its size is a number of items rather
than gigabytes, because items have no size. An analytical approximation (Che's) is used only as a reference in the
validation suite (§2.10).

The cache starts empty in every run, so the cold start is visible. A write removes its item from the cache
(invalidation); writes pick items with the same popularity as reads, so the most-read items are also changed most
often. A read that misses while a write to the same item is in progress can store the old data; stale reads from a
cache are not measured.

A time to live (`ttlSeconds`) makes stored items expire; storing an item again starts a new time to live, reading
it does not. When a popular item expires and its database query is slow, every request for it misses until the
first fetch returns, and by default each sends its own query: a cache stampede. Request coalescing
(`onMiss: "first_request_fetches"`) lets only the first miss on each server query the database while the others wait
for that answer. A database refuses a query the moment it arrives, so waiting requests only ever share an answer, not
a refusal. Random jitter on the time to live is not modeled: refetches of items that expire together are spread
within milliseconds, so jitter made little difference in the simulation.

---

## 2.9 Workload & scenario

### Traffic

Requests arrive as a **Poisson process**: at random moments with a set average rate, as from many independent users.
A scenario can change the rate at once or as a straight ramp, which is enough for spikes, slow climbs and daily peaks.
Clients are open-loop: they keep sending however slow the answers are. Traffic burstier than Poisson, and closed-loop
users who wait for an answer before sending the next request, are not modeled.

### Scenario timeline

A scenario is a script over simulated time, as JSON (`ScenarioSchema` in `@sdi/schema`):

```json
{
  "name": "Traffic spike",
  "durationSeconds": 120,
  "warmupSeconds": 10,
  "events": [{ "atSeconds": 30, "requestsPerSecond": 8000, "rampSeconds": 5 }],
  "outages": [{ "node": "api-1", "atSeconds": 60, "durationSeconds": 30 }]
}
```

Results leave out the warm-up, while caches fill and queues settle. Each traffic event has `atSeconds`,
`requestsPerSecond`, an optional `clients` node id (every clients node when left out) and an optional `rampSeconds`.
The design's own rates apply until the first event. Problems have a **visible scenario**, the situation in the story, and
**hidden scenarios** that vary it; Check solution plays them all ([Problems & grading](05-problems-and-grading.md)).

Before a run, the engine turns the events into a fixed list of rate changes (`trafficSchedule`): a ramp moves the rate
in a straight line, in 0.1-second steps, from the rate in effect when it starts, and a later event for the same node
replaces what an earlier one had planned from its moment on; a ramp listed after a change at the same moment starts
from that change's rate. A ramp must finish by the end of the scenario. A changed rate draws the next arrival gap at
the new rate, which is exact for Poisson traffic.

A scenario's `outages` take an external service, a server, a database without shards or one machine of a NoSQL
database down, each with `node`, `atSeconds` and `durationSeconds`; `zoneOutages` crash every server in an
availability zone ([ADR 0019](adr/0019-availability-zones.md)). A service answers no calls until it is back, so calls
made meanwhile wait, or fail once their callers give up; calls it had already accepted are still answered. A server
crashes: every request inside it (on a core, in its queue or waiting for a node it called) fails at that moment, as a
dropped connection does, and requests sent to it while it is down fail at once. It comes back empty, and answers that
arrive later for requests it lost are ignored ([ADR 0009](adr/0009-server-crashes-and-health-checks.md)). A database
goes down the same way, with its read replicas, and fails the writes still waiting for a synchronous copy's
confirmation. Changes it has not yet delivered to a copy wait until it is back, as if still in its log; a copy that is
down gets the changes it missed once it is back, so in both cases the copy falls further behind instead of losing
data. While a synchronous copy is down, its source's writes wait for it, or for their callers to give up. A copy with
`takeOverAfterSeconds` replaces a source that has been down that long, and the changes that had not reached it are
lost ([ADR 0016](adr/0016-database-outages-and-copies-that-take-over.md)). An outage with `slowerBy` slows its node
instead: a server or an unsharded database takes that many times its service time for each request started meanwhile,
and an external service that many times its response time for each call ([ADR 0012](adr/0012-slow-downs.md)). Outages
must end at least 5 seconds before the scenario, since requests still open at the end of a run are not counted (a
service slower than that needs more), and those of one node must not overlap. In a live run the same is done by hand
(`LiveRun.setOutage`). Sharded databases, caches and the other components do not fail. `pnpm sim run <design>
--scenario <file>` runs a scenario; `examples/scenarios/` holds an example.

---

## 2.10 Validation against analytical results

The validation suite compares simulation output with analytical results for well-understood models. These
tests check specific behaviors and do not prove correctness for every topology or workload:

| Test | Known result | Tolerance |
|---|---|---|
| M/M/1 queue, ρ = 0.5, 0.8, 0.9, 0.95 | Mean time in system W = 1/(μ − λ) | within 2% over long runs |
| M/M/c (Erlang C) | Probability of waiting, mean wait | within 2% |
| Little's Law on every node | L = λ·W (in-flight = arrival rate × time in system) | within 1% |
| M/M/1/K (bounded queue) | Blocking probability | within 2% |
| Server calling a database (two M/M/c queues in a row) | Mean latencies add up (Burke's theorem); Little's Law on both nodes | within 3% |
| Cache with Zipf + LRU | Che's approximation | within 3% |
| Load balancer, round robin, 2 equal single-core servers | Each server is an E2/M/1 queue (every second Poisson arrival), mean time from the GI/M/1 result | within 3% |
| Load balancer, least connections, same servers | Mean time below round robin, above one shared queue (M/M/2) | bounds only |
| Saturated server (4 cores, 2 ms fixed service) with and without client retries | Throughput c / S = 2,000 per second either way | within 1% |
| Client timeout T on an M/M/1 queue (μ = 1,000/s; λ = 800/s with T = 10 ms, λ = 500/s with T = 5 ms) | Share timed out = e^−(μ−λ)T, since timed-out requests stay in the queue | within 5%, averaged over 3 seeds |
| Rate limit (token bucket at 600/s) with 400, 1,000 and 3,000 requests/s offered | Throughput = min(offered, limit) | within 1% |
| CDN with Zipf + LRU at the edge (a whole design: users → CDN → server) | Che's approximation | within 3% |
| Writes of 2 ms that lock one row for 8 ms more, at 50/s; the same at 300/s over ten rows | Each row is an M/D/1 queue: mean 15 ms, and 12.1 ms | within 0.5 ms |
| Cache stampede: one item at λ = 1,000/s, 100 ms fetch, 5 s time to live | 1 + λD = 101 queries per expiry; exactly 1 with request coalescing | within 7%; exact |

Plus:
- **Determinism**: the same design and seed give identical results, and another seed others, for systems with crashes,
  outages, retries and caches.
- **Conservation**: every request ends exactly once, as a success or a failure. Clients draw from their own random
  stream, so the same clients with the same seed send the same requests to any system; after traffic stops and the system
  drains, very different systems must have finished exactly as many.
- **Scheduled workers**: the cores paid for match the startup and work of each run worked out by hand, and the longest
  wait matches the period.
- **Late events**: with exponential delays, the share of events that miss their window's count matches the analytical
  one within 5%.
- **The content as a regression test**: every problem's starting design must fail and its solutions pass, and chart
  figures in lessons are measured again, so an engine change that shifts results noticeably fails the build.

[Accuracy](10-accuracy.md) compares the engine with a real web service and its defaults with published figures.

---

## 2.11 Telemetry: what the engine emits

The engine emits three streams, at different levels of detail:

1. **Metrics (aggregated, always on)**
   - Per component: throughput, refusals, utilization, queue length and requests in progress, plus what is specific to
     it, such as a cache's hit rate and stored items, a database's replication lag and share of stale reads, or a
     queue's depth and oldest job.
   - Per connection: requests per second, and how many of them were refused.
   - Results are collected in 250 ms buckets of simulated time, and a window (up to the last 10 s) combines the
     most recent buckets. A long-running interactive simulation therefore shows what is happening *now*;
     totals since the start would hide a recent spike behind earlier normal traffic.
   - Latency as clients see it, which is what targets are judged on, in **histograms** with a bounded relative error of
     about 1% (the idea behind HDR Histogram). They can be merged exactly; percentiles are never averaged.
   - Cost is computed from the design and, for server groups and functions, from what the run used
     ([Component catalog §3.9](03-component-catalog.md)).
2. **Particles (sampled, for animation)**: see §2.12.
3. **Traces (sampled, on request)**: records of single requests, component by component, for the waterfall view. A live
   run traces a set number of requests per simulated second for each traffic
   source (`LiveRun.setTracesPerSecond`, off by default), picked from their own random stream, so tracing never
   changes the results. A traced request carries a recorder that the nodes it visits report to: each visit
   becomes a span with when the request arrived, got a core, was processed and left, and how deep in the calls
   it was. Load balancers, API gateways and CDNs pass requests on at once and show as a moment. A span is marked
   where the request was refused or lost to a crash. The trace follows the request through its retries, and ends
   when the client has its outcome, including when it gave up waiting; what the abandoned work does afterwards
   is not recorded. Network and gateway time is kept as one total (`travel`), since it adds to the latency
   without taking place in the simulated timeline. `LiveRun.drainTraces` returns the traces finished since the
   last call. Failed requests are not traced beyond the sample, and work done as queued jobs is not part of
   the request's trace.

---

## 2.12 Simulation time vs. animation time

At thousands of requests a second, drawing every request would show a swarm rather than a system. What the app draws
is therefore separate from what the engine simulates ([ADR 0002](adr/0002-traffic-shown-on-connections.md)):

- **Speed:** a run plays at 0.5× to 20× real time. The speed never changes the results.
- **Traffic on connections:** a connection is animated while traffic flows on it, and its label shows its metrics
  (§2.11). No per-request data is needed, so the cost does not grow with traffic. The worker sends metrics once a
  second.
- **Single requests:** the waterfall view shows sampled traces (§2.11).
- **Particles:** the engine can also report a sample of requests hop by hop, with the outcome at the node that finished
  each one. This is off by default, and the app does not draw it. The caller sets a number of sampled requests per
  simulated second and traffic source. They are picked at random from a stream of their own: sampling never changes
  the results, and evenly spaced picks would line up with regular patterns such as round robin and leave some
  connections without particles.

---

## 2.13 Performance

- The event queue is a binary heap, which stays fast with hundreds of thousands of pending events.
- Interactive runs advance simulated time in slices, inside a Web Worker, so the interface never freezes. Slicing
  does not change results: running 12 s in one step or in 120 steps of 100 ms produces identical metrics. Traffic
  changes take effect at the simulated time they are applied, so a recorded sequence of changes replays exactly.
  Shared runs rely on this ([ADR 0026](adr/0026-shared-runs-in-links.md)).
- `pnpm bench` measures a reference topology and whole example designs, to catch performance regressions.
- The engine is TypeScript because the model is easier to change that way and speed has not been a limit. Its package
  boundary would allow a port of the core to WebAssembly without touching the interface.

---

## 2.14 When the engine changes

The app always runs the current engine, and designs and results do not record an engine version. Saved designs keep
loading through `schemaVersion` migrations. A more realistic engine can change a design's numbers, so every
problem's starting design and reference solutions are checked again on each change, and a shared run replays with
the engine of the app that opens it.
