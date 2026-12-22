# 2. Simulation Engine

The editor, problem content, and grading depend on the simulation engine. Its models and assumptions must
be validated so the product does not teach misleading conclusions.

---

## 2.1 Choosing a simulation approach

There are three standard ways to simulate a system like this:

| Approach | How it works | Strengths | Weaknesses |
|---|---|---|---|
| **A. Analytical (queueing formulas)** | Compute steady-state results with formulas (M/M/1, M/M/c, Little's Law) | Instant, exact for idealized cases | No time dimension, no failures, no retries, no animation. Breaks down for complex topologies. |
| **B. Fluid / time-stepped** | Every tick (e.g. 10 ms), compute *flow rates* between nodes and update queue levels like water in pipes | Scales to high RPS at low compute cost | Aggregated flows can obscure tail latency and individual request behavior |
| **C. Discrete-Event Simulation (DES)** | Every request is an entity. The engine jumps from event to event ("request arrives at LB at t=1.0032s") | Models per-request latency, retries, timeouts, cache hits per key, and trace samples | CPU cost grows with RPS × hops |

### Proposed approach: DES core, with a hybrid option later

- **DES (C) is the primary engine.** The interesting lessons (p99 spikes, retry storms, timeouts cascading,
  hot keys) only show up when you simulate individual requests.
- **Analytical (A) is used as a validation reference.** Compare DES results with established queueing-theory
  results (see §2.10) to check that the engine behaves as expected for well-understood models. These checks
  validate specific cases; they do not prove correctness for every topology or workload.
- **Hybrid (B) comes later (Phase 4+)** for "internet-scale" problems (1M+ RPS). Nodes with very high
  throughput can switch to fluid mode while the rest stays discrete. Don't build it until profiling shows we need it.

### Initial performance estimate for JavaScript

The following back-of-envelope figures are hypotheses to measure during Phase 0, not established engine
benchmarks:
- A well-implemented JS DES with a binary-heap event queue handles roughly **3-10 million events/sec** in a Web Worker.
- A request crossing 5 hops generates about 10-15 events (arrive, start service, finish, send, receive...).
- So **~300k-1M requests per wall-clock second**, which covers 10k RPS at 30-100× real time.

**First measurement (Phase 0 benchmark, `pnpm bench`, Node.js 24 on one development machine):** about
6-7.5 million events/sec for clients → round-robin → 3-8 servers with lognormal service times. 60 s of
simulated time at 5,000 requests/second took about 80 ms of wall-clock time. Browser Web Worker performance
is not yet measured. The benchmark also runs whole example designs (queues, a cache, a serverless function, a
stream, a NoSQL database, a search index, two regions) for 60 s each; on the same machine each took between about 10 and 300 ms.

If measurements support these estimates, they may cover the initial problem set. For larger numbers, use
**scale presentation** only where equivalence has been validated: a problem can
say "100k RPS", while the scenario is designed so behavior at 10k RPS with 10× smaller capacities is
equivalent. (Careful: queueing behavior is *not* scale-invariant in general. With many parallel servers,
waiting time drops. So we only scale where we've verified equivalence, or we use the hybrid engine.)

---

## 2.2 Core concepts

```
Simulation
 ├── Clock                 (simulated time in microseconds, integer, never floats for time)
 ├── EventQueue            (min-heap keyed by (time, sequence) for deterministic ordering)
 ├── RNG                   (seeded PRNG, e.g. PCG32 / xoshiro128**, one stream per node)
 ├── Topology              (nodes + directed edges, from the user's design)
 ├── Nodes                 (each implements a behavior: LB, Server, Cache, DB, Queue...)
 ├── Links                 (latency + bandwidth + loss between two nodes)
 ├── Workload              (traffic generators: who sends what, how often)
 ├── Scenario              (timeline of events: traffic spikes, failures, deploys)
 └── Telemetry             (metrics, histograms, traces, particle samples for the UI)
```

### Hard rules

1. **Determinism.** Same design + same scenario + same seed means bit-identical results. Without it, grading
   isn't fair, bugs can't be reproduced, and replays can't be shared. Consequences:
   - Integer microsecond time, no `Date.now()`, no `Math.random()`.
   - Event ties broken by a monotonic sequence number.
   - A separate RNG stream per node, so adding a node doesn't change the random numbers other nodes draw.
     This matters: otherwise users see "I added an unrelated node and my DB latency changed".
   - Known limit: sampling distributions uses `Math.log`, `Math.exp` and `Math.sqrt`. The JavaScript
     specification requires `Math.sqrt` to be exact but allows `Math.log` and `Math.exp` to differ slightly
     between engines (V8, SpiderMonkey, JavaScriptCore). Results are reproducible on one engine; identical
     results across browsers would need engine-independent implementations of those functions.
2. **The engine is pure TypeScript with no DOM or Node runtime dependencies.** The same engine package can
   run in a browser Web Worker for the app and in Node.js for the command-line runner and the tests.
3. **The engine knows nothing about rendering.** It emits telemetry, and the UI decides what to draw.

---

## 2.3 The request model

A request isn't a blob. It's an entity with properties that drive behavior:

```ts
interface SimRequest {
  id: number;
  traceId: number;           // root request id (sub-calls share it)
  op: OperationId;           // e.g. "GET /feed", "POST /tweet"
  key?: number;              // data key (drives cache hits, shard routing, hot keys)
  sizeBytes: number;         // request payload (drives network transfer time)
  responseSizeBytes: number;
  createdAt: Micros;
  deadline?: Micros;         // client timeout, propagated down the call chain
  attempt: number;           // retries are new attempts of the same logical request
  priority?: number;
  path: HopRecord[];         // only for sampled requests (tracing)
}
```

**Implemented so far:** a request may carry the data item it asks for (when the design has a cache) and whether
it writes. Clients set the share of writes. Each is drawn from its own random stream per clients node, so
changing the write share or adding a cache does not change when requests arrive.

### Operations (request types)

Real traffic is a mix. A workload defines operations with weights:

```yaml
operations:
  - id: read_feed
    weight: 0.95             # 95% of traffic
    keyDistribution: { type: zipf, keys: 1_000_000, s: 1.1 }   # realistic popularity skew
    requestSize: 500B
    responseSize: { type: lognormal, median: 20KB, p99: 200KB }
  - id: post_tweet
    weight: 0.05
    kind: write
    requestSize: 2KB
```

**Why Zipf matters:** in real systems a small number of keys get most of the traffic (popular users, viral
posts). That's why caches work, and it's also why hot keys break sharded databases. With uniformly random
keys, caching would look ineffective and sharding would look perfectly balanced, and both conclusions
would be misleading.

---

## 2.4 Node behavior: how a request is processed

This is the hardest *design* problem in the whole product, because it's where realism and UX pull against each other.

### The problem

An edge `App Server → Cache` and an edge `App Server → Database` doesn't tell us *what the server does*.
In a real cache-aside pattern the server:
1. computes a bit (parse, auth): ~2 ms CPU
2. calls the cache
3. **if miss**, calls the DB, then writes to the cache
4. computes again (serialize response): ~1 ms CPU
5. responds

### Proposed model: declarative "handlers" with presets

Each node that runs logic (servers, workers) has a **handler per operation**: a small declarative pipeline.

```yaml
handler: read_feed
steps:
  - compute: { cpuMs: { lognormal: { median: 2, p99: 8 } } }
  - call: { target: cache, op: get }
    onMiss:
      - call: { target: db, op: select }
      - call: { target: cache, op: set, async: true }   # fire-and-forget
  - compute: { cpuMs: 1 }
```

Step types (keep the set small and powerful):

| Step | Meaning |
|---|---|
| `compute` | Use CPU for a sampled duration (holds a core) |
| `call` | Synchronous call to a downstream node (holds a concurrency slot, *not* a core, while waiting) |
| `call async` | Fire-and-forget (e.g. publish to queue) |
| `parallel` | Fan out N calls, wait for all, or for the first K (scatter-gather) |
| `branch` | Probabilistic or conditional (on cache miss, on error) |
| `respond` | Return to caller (implicit at the end) |

**UX strategy:** users almost never write handlers by hand. When you connect `Server → Cache → DB`, the
editor offers **pattern presets** ("Cache-aside", "Write-through", "Read from replica, write to primary")
that generate the handler. Advanced users can open the handler editor. That keeps problem 1 simple and
problem 40 expressive.

**Implemented so far:** the handler follows from a server's connections. The server processes the request on a
core and then:
- without a database, responds;
- with a database, sends one query and waits for the answer before it responds;
- with a cache and a database, follows cache-aside: a read looks the item up in the cache, and on a miss queries
  the database and stores the item; a write goes to the database and then removes the item from the cache;
- with a queue, after the steps above succeed, hands the queue one job and responds without waiting for it. A
  refused job fails the request. Workers take jobs from the queue and, with a database, write once per job
  ([ADR 0003](adr/0003-background-work-through-queues.md)).
  Storing and removing cost no simulated time. A lookup the cache refuses fails the request.

Configurable handlers and a choice of presets are not implemented yet.

---

## 2.5 Resource model for a server

Real servers are limited by several things at once. Each one teaches a different lesson.

| Resource | Model | What the user learns |
|---|---|---|
| **CPU cores** | `c` cores. `compute` steps queue for a core (M/G/c-like) | Vertical scaling, CPU saturation |
| **Concurrency slots** | Max in-flight requests (thread pool / connections). A slot is held for the *whole* request, including waits on downstream calls | Why a slow DB exhausts your app server's threads even though its CPU is idle. A classic cascading-failure lesson. |
| **Accept queue** | Bounded queue in front of slots. Full → reject (HTTP 503) | Back-pressure, load shedding |
| **Memory** | Base usage + per-in-flight-request memory. Exceed → OOM crash → restart after N seconds | Why unbounded queues kill servers |
| **Network bandwidth (NIC)** | Bytes/sec, egress transfer time | Large payloads, why CDNs matter |

Concurrency model is a config option, because it's a real-world distinction worth teaching:
- **Thread-per-request** (Java/Spring classic): slots = thread pool size, e.g. 200.
- **Event loop / async** (Node, Go): slots very high, CPU is the bottleneck.

**Implemented so far:** CPU cores with a bounded queue in front of them. A request waiting for a cache or database
holds no core, and there is no limit on concurrency slots yet, so servers behave like the async model: a slow
database raises latency but does not exhaust the server. A database uses the same model, with queries as
requests, and separate service times for reads and writes. Its connection limit counts queries running or waiting, and a query beyond it is refused, which
fails the request. Idle pooled connections are not modeled.

### Service-time distributions

Never use constant service times. Real latencies are **right-skewed**: most requests are fast, a few are
very slow. Use:
- **Lognormal** for compute and DB queries (configured by median + p99, which is intuitive for users)
- **Exponential** only where we validate against theory
- Optional **GC pauses / noisy neighbor** stalls as rare large spikes

This is what makes p99 ≫ p50, which is one of the most important lessons in the product.

---

## 2.6 Network model

Each edge (link) has:

```
transferTime = propagationLatency + (bytes / bandwidth) + jitter
```

| Placement | Typical one-way latency |
|---|---|
| Same host | ~0.05 ms |
| Same availability zone (AZ) | ~0.25 ms |
| Cross-AZ, same region | ~0.5-1 ms |
| Cross-region, same continent | ~10-30 ms |
| Cross-continent (US ↔ EU) | ~40-50 ms |
| User → nearest edge/CDN | ~5-20 ms |
| User → far region | ~50-150 ms |

**Placement drives latency automatically.** Each node is placed in a region/AZ (visually: grouped boxes on
the canvas), and link latency is derived from placement. Users don't type latencies. They move a server to
`eu-west` and watch the numbers change. (Override is possible in Sandbox.)

Optional per link: packet loss % (triggers TCP-ish retransmit delay), and partition events (link down) from chaos scenarios.

**Implemented so far:** one round trip per clients node (`networkRoundTripMs`) and per CDN (`edgeRoundTripMs`).
A request carries the travel time it has gathered, and it is added when the request's latency is measured, so
the request is not delayed inside the simulation and no load moves in time. A CDN miss adds the users' round trip
to the origin. Links inside the data center take no time. See
[ADR 0004](adr/0004-cdn-object-storage-and-network-round-trips.md).

Users and the entry of a region can also have a location (North America, Europe or Asia). When both ends have one,
the users' round trip comes from a fixed table between places instead (initial estimates, 20 to 170 ms), and a
DNS routing to the nearest region picks each request's region before it is sent, so its travel is known from the
start and counts towards a client timeout ([ADR 0013](adr/0013-locations-and-nearest-region-routing.md)). Weighted
routing picks it the same way, at random by the targets' weights ([ADR 0017](adr/0017-weighted-dns-routing.md)).
Calls a server or worker makes to a component in another place are delayed by half the round trip each way, and
the caller keeps the request open meanwhile; calls within one place take no time. A component without a location
is where what sends to it is ([ADR 0014](adr/0014-calls-between-regions.md)).

---

## 2.7 Reliability mechanics (where the real lessons are)

These are what make the product feel professional rather than a toy. Each one is a configurable behavior:

| Mechanic | Where configured | Emergent lesson |
|---|---|---|
| **Client timeouts** | Clients, servers' outbound calls | Without them, stuck requests hold slots forever |
| **Retries** with backoff + jitter | Clients, outbound calls | **Retry storms**: naive retries turn a 2× overload into a 6× overload |
| **Retry budget** | Outbound calls | The fix for retry storms |
| **Circuit breaker** | Outbound calls | Fail fast, let a dependency recover |
| **Health checks** | Load balancer | Dead nodes keep receiving traffic until they're detected (detection delay!) |
| **Outlier detection** | Load balancer | A node that is up but failing is taken out without any checks; never more than half |
| **Rate limiting** (token bucket) | API gateway, LB | Protecting the system vs. rejecting users |
| **Load shedding** | Server accept queue | Better to serve 80% fast than 100% never |
| **Autoscaling** | Server groups | Scaling **lag** (new instances take 60-180 s to boot): why you scale before the spike |
| **Replication** | Databases | Failover time, replication lag, stale reads |
| **Deadline propagation** | Calls | Don't do work for a client that already gave up |

The scenario timeline (traffic spikes, node kills, slowdowns) is what triggers these. See §2.9.

**Implemented so far: read replicas.** A database can have read replicas with the same settings as the primary.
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

**Implemented so far: calls to external services.** Servers and workers can call an external service with a
response time, a rate limit, a share of failing calls and a timeout after which callers give up, and a server can
limit its requests in progress, so a slow dependency can fill it while its cores are idle
([ADR 0006](adr/0006-external-services-and-requests-in-progress.md)). A circuit breaker can stop calls to
a service that keeps failing, and a request can go without an answer it does not need
([ADR 0008](adr/0008-circuit-breakers-and-optional-calls.md)). Retries on these calls are not simulated yet.

**Implemented so far: job retries.** A queue can have a failed job tried again a set number of times, after a wait
that doubles each time ([ADR 0007](adr/0007-retrying-failed-jobs.md)).

**Implemented so far: client retries.** Clients can retry a rejected request up to five times, after a fixed wait,
an exponentially growing one, or a random wait up to the exponential one (full jitter). Each retry is a new try of
the same request: it goes through the whole design again and adds load. Latency is measured from the first try, and
only the last try decides whether the request failed; a request still waiting to retry when a run ends counts as
failed, so long waits cannot hide failures. Rejected tries are retried, and with a client timeout, so are tries that
took too long; a timed-out try keeps loading the servers, which do not know it was abandoned. The validation
suite checks that retries cannot raise the number of requests a full server answers (§2.10); behaviour tests check
that retries which wait out a short burst recover nearly all the requests it refused, far more with jitter than
with one fixed wait.

**Implemented so far: changing settings during a run.** `LiveRun.retune(design)` applies a design whose
structure matches the running one (`structureKey`: the same nodes and connections, and the same settings that
decide how the simulation is built) from the current simulated time on. Servers, databases (with their replicas or
shards), caches and workers change cores, queue or connection limits and service times in place: extra cores start
waiting work at once, and with fewer cores running work finishes before anything new starts. A cache that shrinks
drops its least recently used items; a time to live set during a run starts for stored items at that moment.
Queues change their depth limit, and clients their write share and retries. Utilization is busy core time over
available core time, so it stays correct across a change in cores.

---

## 2.8 Caching model

Cache behavior can be modeled in two ways:

1. **Exact LRU simulation**: track actual keys in an LRU structure. Correct, but memory-heavy for millions of keys.
2. **Analytical hit ratio (Che's approximation)**: given a cache size, a key popularity distribution (Zipf)
   and an eviction policy, compute the steady-state hit probability per key. Cheap and well validated in research.

For the initial model, use exact LRU when the key space is at most about one million keys, and Che's
approximation for larger key spaces. Validate the crossover with memory and performance benchmarks.
Both produce *emergent* hit ratios: users never type "hit ratio = 90%". They choose cache size (GB) and the
hit ratio falls out of the workload. That's the lesson: a 2 GB cache gives 85%, an 8 GB cache gives 93%,
and the cost difference is X. Is that worth it?

Also model: TTL expiry, cold start (empty cache after restart → **thundering herd** onto the DB), and write invalidation.

**Implemented so far:** exact LRU for up to one million data items. Clients set how many different items are
requested and how skewed their popularity is (a Zipf distribution); all clients share the same items. Cache size
is a number of items rather than gigabytes, because items have no size yet. The cache starts empty in every run,
so the cold start is visible. A write removes its item from the cache (invalidation); writes pick items with the
same popularity as reads, so the most-read items are also changed most often. A read that misses while a write to
the same item is in progress can store the old data; stale reads from a cache are not measured.

A time to live (`ttlSeconds`) makes stored items expire; storing an item again starts a new time to live, reading
it does not. When a popular item expires and its database query is slow, every request for it misses until the
first fetch returns, and by default each sends its own query: a cache stampede. Request coalescing
(`onMiss: "first_request_fetches"`) lets only the first miss on each server query the database while the others wait
for that answer. A database refuses a query the moment it arrives, so waiting requests only ever share an answer, not
a refusal. Random jitter on the time to live is not modeled: refetches of items that expire together are spread
within milliseconds, so jitter made little difference in the simulation.

---

## 2.9 Workload & scenario

### Traffic generators

| Pattern | Use |
|---|---|
| Poisson arrivals at rate λ | Default. Realistic for many independent users. |
| Constant rate | Debugging only |
| Ramp | Find the breaking point |
| Diurnal curve | Daily cycle, for autoscaling problems |
| Spike / flash crowd | "Product launch", "celebrity tweet" |
| Bursty (Markov-modulated) | Real traffic is burstier than Poisson; advanced problems |
| Closed-loop users | N users each send a request, wait, think, repeat. Important nuance: closed-loop systems self-throttle and hide overload. Open-loop doesn't. Worth one problem. |

### Scenario timeline

A scenario is a script over simulated time:

```yaml
duration: 120s
warmup: 10s                    # exclude from metrics (caches filling, etc.)
events:
  - at: 0s    traffic: { rps: 2000 }
  - at: 30s   traffic: { rps: 8000, rampOver: 5s }    # spike
  - at: 60s   fail: { node: db-primary, mode: crash }
  - at: 90s   recover: { node: db-primary }
```

Problems ship with a **visible scenario** (what the user runs) and **hidden scenarios** (used in grading,
like hidden test cases). See [Problems & grading](05-problems-and-grading.md).

**Implemented so far:** scenarios with traffic events, as JSON (`ScenarioSchema` in `@sdi/schema`):
`name`, `durationSeconds`, `warmupSeconds`, `outages` (below) and `events`, each event with `atSeconds`, `requestsPerSecond`,
an optional `clients` node id (every clients node when left out) and an optional `rampSeconds`. The design's
own rates apply until the first event. Before a run, the engine turns the events into a fixed list of rate
changes (`trafficSchedule`): a ramp moves the rate in a straight line, in 0.1-second steps, from the rate
in effect when it starts, and a later event for the same node replaces what an earlier one had planned
from its moment on; a ramp listed after a change at the same moment starts from that change's rate. A ramp
must finish by the end of the scenario. A changed rate draws the next arrival gap at the new rate, which is exact for Poisson
traffic. A scenario's `outages` take an external service, a server or a database without shards down, each with `node`, `atSeconds` and
`durationSeconds`. A service answers no calls until it is back, so calls made meanwhile wait, or fail once their
callers give up; calls it had already accepted are still answered. A server crashes: every request inside it (on a
core, in its queue or waiting for a node it called) fails at that moment, as a dropped connection does, and requests
sent to it while it is down fail at once. It comes back empty, and answers that arrive later for requests it lost are
ignored ([ADR 0009](adr/0009-server-crashes-and-health-checks.md)). A database goes down the same way, with its read
replicas, and fails the writes still waiting for a synchronous copy's confirmation. Changes it has not yet delivered to
a copy wait until it is back, as if still in its log; a copy that is down gets the changes it missed once it is back,
so in both cases the copy falls further behind instead of losing data. While a synchronous copy is down, its source's
writes wait for it, or for their callers to give up. A copy with `takeOverAfterSeconds` replaces
a source that has been down that long, and the changes that had not reached it are lost
([ADR 0016](adr/0016-database-outages-and-copies-that-take-over.md)). An outage with `slowerBy` slows its node instead:
a server or an unsharded database takes that many times its service time for each request started meanwhile, and an
external service that many times its response time for each call ([ADR 0012](adr/0012-slow-downs.md)). Outages must end at least 5 seconds before the scenario,
since requests still open at the end of a run are not counted (a service slower than that needs more), and those of one
node must not overlap. In a live run the same is done by hand (`LiveRun.setOutage`). Sharded databases, caches and the
other components do not fail yet. `pnpm sim run <design>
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
| Cache stampede: one item at λ = 1,000/s, 100 ms fetch, 5 s time to live | 1 + λD = 101 queries per expiry; exactly 1 with request coalescing | within 7%; exact |

Plus:
- **Determinism**: the same design and seed give identical results, and another seed others, for systems with crashes,
  outages, retries and caches.
- **Conservation**: every request ends exactly once, as a success or a failure. Clients draw from their own random
  stream, so the same clients with the same seed send the same requests to any system; after traffic stops and the system
  drains, very different systems must have finished exactly as many.
- **The content as a regression test**: every problem's starting design must fail and its solutions pass, and chart
  figures in lessons are measured again, so an engine change that shifts results noticeably fails the build.

[Accuracy](10-accuracy.md) compares the engine with a real web service and its defaults with published figures.

---

## 2.11 Telemetry: what the engine emits

The engine emits three streams, at different fidelities:

1. **Metrics (aggregated, always on)**
   - Per node and per edge, in rolling sim-time windows: throughput, errors by type, utilization, queue depth, in-flight, memory.
     Implemented so far: per server, database and cache (throughput, rejections, utilization, queue length, requests in
     service), per server also requests waiting on the cache or database and failed by them, per
     cache also the hit rate and stored items, per database with read replicas also their utilization, the
     replication lag and the share of stale reads, and
     per edge (requests per second, and rejected requests per second among those that travelled it).
     Results are collected in 250 ms buckets of simulated time, and a window (up to the last 10 s) combines the
     most recent buckets. A long-running interactive simulation therefore shows what is happening *now*;
     totals since the start would hide a recent spike behind earlier normal traffic.
   - Latency histograms with **HDR Histogram or DDSketch**, so p50/p95/p99/p999 are accurate and mergeable.
     Never compute percentiles by averaging.
   - End-to-end client-observed latency (this is what SLOs are judged on).
   - Cost accumulator. Implemented so far: a fixed monthly price per component, computed from the design
     without simulating (see [Component catalog §3.9](03-component-catalog.md)).
2. **Particles (sampled, for animation)**: see §2.12.
3. **Traces (sampled, on demand)**: full hop-by-hop records for ~0.1% of requests, plus *all* failed
   requests up to a cap. Powers the "click a request, see its waterfall" feature, like Jaeger/Zipkin.

   **Implemented so far:** a live run traces a set number of requests per simulated second for each traffic
   source (`LiveRun.setTracesPerSecond`, off by default), picked from their own random stream, so tracing never
   changes the results. A traced request carries a recorder that the nodes it visits report to: each visit
   becomes a span with when the request arrived, got a core, was processed and left, and how deep in the calls
   it was. Load balancers, API gateways and CDNs pass requests on at once and show as a moment. A span is marked
   where the request was refused or lost to a crash. The trace follows the request through its retries, and ends
   when the client has its outcome, including when it gave up waiting; what the abandoned work does afterwards
   is not recorded. Network and gateway time is kept as one total (`travel`), since it adds to the latency
   without taking place in the simulated timeline. `LiveRun.drainTraces` returns the traces finished since the
   last call. Failed requests are not traced beyond the sample yet, and work done as queued jobs is not part of
   the request's trace.

---

## 2.12 Simulation time vs. animation time

At 5,000 RPS, rendering every request hop would produce too many particles for an effective visualization.
Simulation and animation therefore use separate levels of detail (see
[ADR 0002](adr/0002-traffic-shown-on-connections.md)):

- **Speed control**: 0.1× (slow motion to watch individual requests) ... 1× ... 100× (fast-forward a 10-minute scenario).
- **Traffic on connections (default view)**: an edge animates while traffic flows on it, and its label shows
  the per-edge metrics (§2.11). No per-request data is needed, so the cost does not grow with traffic.
- **Particle sampling (for following individual requests, with traces)**: the engine emits particles for a
  sample of requests, targeting a fixed visual budget (e.g. ≤ 1,500 on-screen particles). A sampled request
  reports each hop along a connection and its outcome (processed or rejected) at the node that finished it.
  The current implementation:
  - The caller sets a target number of sampled requests per simulated second, per traffic source, so a
    quiet source still shows particles next to a busy one.
  - Requests are sampled at random from a dedicated random stream. Turning particles on or off never
    changes the simulation's results. Evenly spaced sampling (every n-th request) is avoided because it
    lines up with regular patterns such as round robin and leaves some connections without particles.
  - Hops take no simulated time until links have latency (§2.6). The UI animates each hop over a short
    visual duration.
  - Particles carry **status color** (ok / slow / error / retry) when they are drawn.

The worker sends metrics, including per-edge traffic, once a second. If request tracing is added,
its particles can travel as compact frames (typed arrays) instead of JSON per request.

---

## 2.13 Performance plan

- Binary heap event queue to start; move to a pairing heap or calendar queue only if profiling says so.
- Object pooling for requests and events (avoid GC churn, which matters a lot in JS).
- Struct-of-arrays / typed arrays in hot paths if needed.
- An event budget per frame in interactive mode, so the UI never freezes; the sim runs ahead in chunks.
- Interactive runs advance simulated time in slices. Slicing does not change results: running 12 s in
  one step or in 120 steps of 100 ms produces identical metrics. Traffic changes take effect at the
  simulated time they are applied, so a recorded sequence of changes replays exactly. The app's shared runs rely on
  this ([ADR 0026](adr/0026-shared-runs-in-links.md)).
- `pnpm bench` measures a reference topology and whole example designs, to catch performance regressions.
- If JS ever becomes the bottleneck, the engine boundary is clean enough to port the core to Rust → WASM
  without touching the UI. **Don't start there.** TS is easier to iterate on while the model is still changing.

---

## 2.14 When the engine changes

The app always runs the current engine, and designs and results do not record an engine version. Saved designs keep
loading through `schemaVersion` migrations. A more realistic engine can change a design's numbers, so every
problem's starting design and reference solutions are checked again on each change, and a shared run replays with
the engine of the app that opens it.
