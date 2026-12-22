# 5. Problems & Grading

## 5.1 Content strategy and originality

1. **Research topics; create original material.** Common prompts such as "Design a URL shortener" can
   inform topic selection. Specific site write-ups, diagrams, and solutions should not be copied. Research
   should identify themes and relative frequency; problem narratives, designs, and solutions should be
   original.
2. **Interview questions aren't directly simulatable.** A broad prompt such as "Design YouTube" is a
   conversation, not a single simulation. Decompose it into a track of focused, simulatable problems
   (see §5.4).
3. **Concept-first content supports progressive learning.** Two kinds of content:
   - **Concept track** (foundations): load balancing, caching, queues, replication... Each problem teaches one idea.
   - **Case-study tracks** ("Design a URL shortener", "Design a news feed"): combine concepts under realistic constraints.

## 5.2 Anatomy of a problem

```yaml
id: lb-01-too-many-users
version: 3
title: "One Server Isn't Enough"
track: foundations
difficulty: 1            # 1-10
concepts: [horizontal-scaling, load-balancer]
unlockedComponents: [clients, server, load_balancer]

story: |                 # MDX: the narrative + context + what to read
  Your app just got featured. Traffic jumped from 300 to 2,000 requests per second...

startingDesign: ./start.design.json     # what the user sees first; locked nodes are marked
lockedNodes: [clients]                  # user can't delete or reconfigure traffic

visibleScenario: ./scenarios/visible.yaml
hiddenScenarios:                        # played only by Check solution, not shown beforehand
  - ./scenarios/hidden-steady.yaml
  - ./scenarios/hidden-spike.yaml       # e.g. 20% higher peak, different seed

slos:                                   # pass criteria (all must hold, measured after warmup)
  - metric: latency.p99      target: "< 300ms"
  - metric: error_rate       target: "< 0.1%"
  - metric: cost.monthly     target: "< $400"

hints:                                  # progressive disclosure
  - "Look at the server's CPU utilization. What happens above ~80%?"
  - "Can you split traffic between multiple servers?"
referenceSolutions: [./solutions/two-servers-lb.design.json]
postSolveReading: ./learn/load-balancing.mdx   # deeper explanation, unlocked after solving
```

**Implemented so far:** `ProblemSchema` in `@sdi/schema`, with these differences from the sketch above:

- Designs and scenarios are inline JSON rather than file references, and the story is plain text.
- `targets` replaces `slos`, in the form `{ metric, max }` (see §5.3).
- `locks` replaces `lockedNodes`: a lock fixes a whole node (it cannot be removed and none of its settings
  change), or, with `fields`, only some settings, such as a database's cores, so the rest of that node stays
  editable.
- `lessons` names the lessons that teach what the problem practises. The brief links to them, and a lesson offers
  its problems at its last step.
- `seeds` lists the seeds each scenario runs with (default 1, 2 and 3).
- `debrief` holds the text shown after solving. A design passes or it does not; there is no score.
- `phases` (optional) lists later phases of the same story, with `phaseTitle` naming the first. Each phase has
  its own title, story, `traffic` (new request rates for clients nodes, by id, which the locks then expect),
  scenarios, targets, hints, reference solutions and guide. The learner keeps their design from one phase to the
  next: passing a phase offers "Next phase", which applies the new traffic, and the problem counts as solved when
  its last phase passes. Content tests check that each phase's reference solutions pass, and that the previous
  phase's solution with the new traffic does not, so every phase asks for a change.

`ruleViolations` lists what a design does against the problem's rules: components the problem has not
unlocked, locked nodes or settings that were removed or changed, and work that takes another time than the
problem sets. How long work or a trip takes (service, read, write, lookup and response times, round trips and a
gateway's overhead) and how many requests a server can have open describe the situation rather than the design, so
every problem fixes them on every component without a lock: a component the learner adds gets the values of the
starting design's first one of its kind, or of the reference solutions'. Otherwise typing in a faster server would
solve any problem. Where the users are (their location) is fixed the same way, since it decides how far they
travel; where a region runs is a design choice. Moving nodes is always allowed.

## 5.3 Grading model

### Principle: judge outcomes, not shapes

The grader **doesn't compare your diagram with the reference.** It runs your design against the hidden
scenarios and checks SLOs. Any design that meets them passes. This mirrors reality and allows creative
solutions (e.g. a user solves a read-scaling problem with a cache instead of read replicas, and that's fine
if it meets the budget).

### Pipeline

```
Check solution ─► validate the design (schema, unlocked components, locked nodes untouched)
               ─► for the visible and each hidden scenario × 3 seeds:
                      run the engine in a Web Worker
                      collect metrics after the warm-up
               ─► compare with the targets, per scenario (all must hold, on the worst seed)
               ─► show the report
```

Everything runs on the learner's device, so the hidden scenarios are hidden only from view: someone who reads the
problem's data can find them. There is no ranking to protect, so nothing is lost by that.

The check lives in the engine (`checkDesign`). Targets are JSON
(`TargetSchema` in `@sdi/schema`): a metric (`latencyP99Ms`, `errorRate` as a share from 0 to 1, or
`monthlyCost`, `jobWaitMs`, the longest a queued job waited for a worker, `jobErrorRate`, the share of
jobs whose work failed after leaving the queue, `staleReadShare`, the share of database reads after the
warm-up that a read replica answered with out-of-date data, `wentWithoutShare`, the share of calls that
requests can go without which brought no answer, `lostWrites`, the confirmed writes a database copy never got
because it took over first, over the whole run, or `searchLagMs`, the longest a saved change took to show up in
searches) and a `max` the value must stay
below. The check runs the design through each scenario with
each seed, measures at the clients after the warm-up, and keeps each target's worst value over the seeds. A
scenario passes when every target holds; the design passes when every scenario does. A latency target with
no finished requests counts as missed. A problem's rules (locks and unlocked components) are checked
separately with `ruleViolations` (§5.2).

### Why multiple seeds and hidden scenarios

- **Multiple seeds:** a design that passes p99 < 300 ms with one random seed but fails with another is
  sitting on the edge. Real systems need headroom. Grading on the worst of 3 seeds rewards robust designs.
- **Hidden scenarios:** prevents overfitting to the visible run (e.g. sizing for exactly 2,000 RPS when
  the story says "around 2,000"). The story must honestly describe what hidden scenarios test ("traffic
  may peak 20% higher", "expect one server failure"). **Hidden must never mean unfair.**

### Result report (the most important learning moment)

A failed check must explain *why*, not only "failed":

```
✗ Scenario "Peak traffic" — p99 latency 1,840 ms (target < 300 ms)
   Bottleneck detected: db-primary — CPU 98% from t=32s, connection pool exhausted at t=35s
   Suggestion: [learn card] "Read replicas" · [learn card] "Caching"
✓ Scenario "Steady state"
```

**Automatic bottleneck detection** (heuristics over telemetry: first node to saturate, longest queue,
highest error source) is a high-value feature. It's what turns a simulator into a teacher.

**Implemented so far (v1, `findBottleneck` in the engine):** from each node's totals for a run or a metrics
window. The node where the most requests failed is the bottleneck: "rejecting" when it turned them away, or
"crashed" when more of them were lost to a crash. Without such failures, the busiest node at 90% of its cores or
more ("saturated"), then an external service whose calls failed ("failing"), then a queue or stream where a job
waited five seconds or more during the run ("behind", such as a stream with too few partitions while its readers
have room), then the busiest at 70% or more ("busy"), and then a queue or stream where a job waited a second or
more. A database's read
replicas count as part of the database. A failed scenario in a check reports the bottleneck of its worst run
(most errors, then slowest). The node totals include the warm-up, while the targets do not, so a node that
only struggled while the system filled up can still be named. Not yet covered: when a node saturated, and
tracing slow requests back through the nodes waiting on each other.

### Anti-cheese rules

Users will try degenerate solutions. Guardrails:
- Cost ceilings in every problem (no "100 XL servers").
- Locked nodes (can't reduce the client traffic or set a 0 ms timeout).
- SLOs measured at the **client**, so dropping requests counts as errors.
- Load shedding is allowed (it's a real technique) but counts toward error rate.

## 5.4 Example: decomposing "Design a URL Shortener" into a track

| # | Problem | Concept | Starting point → expected direction |
|---|---|---|---|
| 1 | Redirects are slow | Caching | Server → DB at 5k RPS reads; add cache, hit ratio emerges from Zipf links |
| 2 | Viral link | Hot keys | One link gets 40% of traffic; cache replication / local in-process cache |
| 3 | Global users | CDN / multi-region | EU and APAC users see 200 ms; push redirects to the edge |
| 4 | ID generation at scale | Write scaling | Writes bottleneck on a single DB sequence; pre-allocated ranges / sharding |
| 5 | Analytics without slowing redirects | Async processing | Click logging synchronously doubles latency; move to queue + workers |
| 6 | Survive a region outage | HA & failover | Scenario kills a region at t=60s |

Each problem is small, simulatable and teaches one thing. Together they form "the URL shortener interview answer".

## 5.5 Proposed initial curriculum (Foundations track, ~15 problems)

| # | Problem idea | Concept |
|---|---|---|
| 1 | One server, too many users | Horizontal scaling + load balancer |
| 2 | Bigger box or more boxes? | Vertical vs horizontal, cost |
| 3 | Why is p99 so bad at 85% CPU? | Utilization vs latency (queueing) |
| 4 | Round robin isn't fair | LB algorithms with uneven request costs |
| 5 | The database is the bottleneck | Read replicas |
| 6 | Cheaper than replicas | Caching, cache sizing |
| 7 | The cache restarted... | Thundering herd, cache warming |
| 8 | Black Friday | Queues to absorb spikes |
| 9 | Slow DB takes down the app | Timeouts, thread pool exhaustion |
| 10 | Retries made it worse | Retry storms, backoff + jitter, retry budget |
| 11 | Fail fast | Circuit breakers |
| 12 | A server died at 3am | Redundancy, health checks |
| 13 | Traffic grows every morning | Autoscaling and its lag |
| 14 | Users in Europe complain | Regions, latency, CDN |
| 15 | Too many connections | Connection pooling |

Then case-study tracks: URL shortener, Rate limiter, News feed, Chat/messaging, Video streaming,
Ride sharing (geo), Web crawler, Notification system, Payment system (idempotency focus), Ticket booking (contention).

**Implemented so far:** problems 1 to 6, a seventh on connection limits (from the "Too many connections"
idea above), an eighth on sizing for peak traffic (a smaller take on "Black Friday") a ninth on sizing
queue workers for bursts, and a tenth on absorbing a flash sale with a queue while workers write no faster than
the database allows (`jobErrorRate` catches workers that exceed its connection limit), and an eleventh on a
write-heavy database whose machine cannot grow, where read replicas fail at the evening peak and shards pass, and a twelfth on stale reads, where replicas
that every write keeps busy fall behind at the peak and one larger primary passes (`staleReadShare`), and a thirteenth on a cache stampede, where a hot article's
expiry sends dozens of identical slow queries and request coalescing passes, and a fourteenth on a
retry storm, where apps that retry right away after a one-second spike save nobody and exponential backoff
passes, and a fifteenth on a hot key, where one celebrity's posts overload one shard and a small cache passes
while more shards cost more and still leave that shard nearly full, and a sixteenth on images for faraway
customers, where a CDN in front of object storage passes only once every image is marked cacheable (with the
default 80%, one request in five still makes the long trip and holds the p99 over 200 ms), and a seventeenth on a viral short link, where users 100 ms away and a full database
need a CDN in front of the load balancer (a cache saves the database but not the trip), and an eighteenth on a
ticket sale's opening, where a budget rules out another server and a gateway rate limit just under capacity keeps
the p99 low while refusing no more than the allowed share (its error target is a ceiling on refusals, not 0.1%),
and a nineteenth on servers busy doing nothing, where apps that time out and retry meet queues longer than they
will wait, nearly every request fails, and queues short enough to clear within the timeout pass, and a twentieth
in three phases, a photo site that grows from launch (a second server) through growth (a cache) to the front page
of a news site (shards, since the writes alone outgrow one database machine), in `packages/content/src/problems/foundations.ts`. Problem 4 uses
servers of different sizes rather than uneven request costs, which shows the same weakness of round robin
more clearly. Each problem's hidden scenarios run 5 to 10% more traffic than the visible one, and its story
says so. Problem 8's scenarios replay a short peak instead of steady traffic; its users' request rate is left
unlocked so the traffic slider can try the peak in the practice run, which cannot change the check because
the scenarios set every rate themselves. Problem 9 uses a target on how long queued jobs wait (`jobWaitMs`): the
longest any job waited for a worker after the warm-up, counting jobs still waiting at the end. Client-side
targets cannot see a backlog, because users never wait for queued jobs. For the same reason they cannot see
a job whose work fails after it left the queue, such as a database write refused by an overloaded database;
`jobErrorRate` covers that, so a problem with workers that write to a database can require that jobs are
not lost. Stale reads are also invisible to clients, which get an answer either way, so `staleReadShare`
lets a problem require that reads return current data. Likewise `wentWithoutShare`: a page that goes without an
optional answer counts as a success, so problem 26, where an outage of a suggestions service takes a shop down, limits
how many pages may, which rules out giving up so early that good answers are lost. In problem 27 a server
crashes behind a load balancer without health checks; it passes only with checks quick enough (every second, two
failures in a row) and a third server, so that the two left have room for the traffic. In problem 28 a server group
with a 90% target and at most 10 servers falls behind a morning climb; it passes with a target near 60% and room for
15 servers, while lower targets or more servers cost more than the limit. Its cost target counts the servers the
group ran on average in each run (`runCost`), so a group cannot look cheaper than it was. The problem runs at a
tenth of the traffic of the lesson, with requests ten times as long, so that its fifteen-minute scenarios check in
about half a second. In problem 29 every server of a shop's main region crashes for four minutes behind a DNS
that checks every 30 seconds with a five-minute TTL, and a one-server backup region; it passes with checks every
5 seconds, a short TTL and a backup as large as the main region, keeping lost service to about half a minute. A DNS in a
starting design keeps the order of its targets, which is its order of preference, so a design cannot pass by making
the backup region the first choice (`ruleViolations`). In problem 30, 40% of an app's users are in Europe and its
only region is in North America, so their requests travel 90 ms each; it passes with a region in Europe, the DNS
routing to the nearest region, and three European servers for a European evening of 650 requests a second. Failover
routing, a new load balancer whose location is not set, two servers (p99 over 200 ms in the evening) and four (over
the budget) each fail. In problem 31 an app's database in North America fails for good, and its copy in Europe has
to take over: a wait of up to about 14 seconds keeps errors under 5%, no takeover or a 20-second wait does not,
and a synchronous copy, which loses no writes, pushes a normal day's p99 over 200 ms. Its targets include fewer
than 10 lost writes (`lostWrites`): an asynchronous copy loses about five in the failure. In problem 32 a DNS
fails over to a region of three servers while a one-server region idles; it passes with weighted routing at about
3 to 1, while equal weights, 2 to 1 or a second server in the small region (over the budget) fail. Problem 33
has two phases: an internal tool on two idle servers must cost under $100 a month, which a serverless function does
(about $35) and a single server does not ($120); at 2,000 requests a second the function costs over $3,300, and a
server group of 8-core servers, starting large enough, passes under $2,500. In problem 34, payment events keyed by
customer go through a stream of 2 partitions read by two 2-core workers; it passes with about 8 partitions and 8
reader cores under $500, while more partitions without reader cores, more readers without partitions, or more of
both than the budget allows fail. In problem 35, one of two servers becomes ten times slower for 40 seconds and
keeps passing its health checks; outlier detection (out after 1 to 5 errors in a row) passes with a p99 near 12 ms,
while faster health checks, least connections (p99 near 50 ms) or a count of 20 fail. In problem 36, three servers
in one availability zone must survive any one zone failing (a scenario's `zoneOutages`); one server per zone
passes, while two in one zone, or zones left unchosen (which run in zone a), fail. Problem 37 keeps carts in a
NoSQL database with one copy each and takes a machine down for 25 seconds: three copies with a quorum pass on
seven machines (or fewer with more cores), while two copies, one copy asked, writes that wait for all, or too little
room for the returning machine to catch up fail. In problem 38 over half of the requests are for one product, so
three of six machines are full; a cache passes, and so do reads that ask one copy with writes that wait for all,
while more machines within the budget, or one copy asked with writes left at a quorum (0.28% old reads), fail. In problem 39 a marketplace's
searches overload its database, and sellers import catalogs for 20 seconds (`searchLagMs`); a search index of five or
six 2-core shards or two 4-core ones passes, while a bigger database (p99 near 110 ms), read replicas, too few shards,
or two shards with three copies each fail. In problem 40 old orders are loaded in bursts into the database that serves
the shop: loaders with 3 to 6 cores in all pass, 1 or 2 leave rows waiting longer than 30 seconds, and 8 or more push the
customers' p99 over 30 ms. The
simulation sends every read to a replica when a
database has them, so it cannot model read-your-writes routing; problem 12's guide covers that with a
question.

Problems come in two shapes. Most start from a working design with a flaw to fix. Problem 6 is built from
scratch: its starting design holds only the users and a database, with nothing between them, so it cannot
run until the learner builds the rest. A starting design may therefore be incomplete. Components a problem
sets (its locked nodes) must also be part of the solution: Check solution reports any that requests never
reach, such as a database left unconnected, and any server or worker that takes requests without leading to one
when all of those in the reference solutions do, since it would answer without doing its work. The editor does not prevent that while a design is being built.

## 5.6 Content pipeline & quality gates (CI)

Every problem in `packages/content` must pass automated checks. Implemented so far, as tests in
`packages/content` that run with the rest of the test suite on every change: problems are TypeScript data
parsed with `ProblemSchema` (in place of YAML/MDX), the starting design cannot run yet or misses its targets
in the visible scenario, and every reference solution keeps to the rules, reaches every component the
problem sets, and meets every target in every scenario with every seed. The tests do not yet require a margin below the targets. Because they run on every change, an
engine change that breaks a problem fails the build (check 6).
1. Schema-valid YAML/MDX.
2. **Starting design fails** at least one SLO (otherwise the problem is trivial).
3. **Every reference solution passes** all hidden scenarios across all grading seeds, with margin.
4. A "naive cheese" design (e.g. max-tier everything) **fails** on cost.
5. Grading runtime within budget (e.g. < 5 s per scenario).
6. Re-run on every engine version change, so engine tweaks can't silently break problems.

**Making a problem in the app** ([ADR 0025](adr/0025-problems-made-in-the-app.md)): the Sandbox's design overview
offers "Make a problem". The author takes the canvas as the starting design and again as the solution, writes the
title, story, hints and closing notes, sets targets, ticks which components learners cannot change, and chooses what
the check plays (a peak, a second run with more traffic, a component that goes down or slows). **Test the problem** runs
Check solution on both designs, the same proof as rules 2 and 3 above; only then can it be added to the
Problems list under "Your problems" or saved as a file. The file is a problem in the format of §5.2, which
"Open a problem file" in the Problems list reads. A problem in the list can be edited in the same form, and needs a new
test before it replaces the old version. Guides, phases and several solutions are still written in code.

## 5.7 Difficulty calibration

Difficulty, from 1 to 10, is assigned by the author from how many ideas a problem combines and how far the solution is
from the starting design. The app collects no usage data, so it is not recalibrated from solve rates.

## 5.8 Lessons

Problems test an idea; lessons teach it first. A lesson is a guided sequence of steps shown beside the
canvas. Each step explains one thing and usually asks the learner to do something on the canvas: add a
component, connect it, change a setting, or run the simulation and watch a number. The app checks the
design and the live metrics as the learner works and shows a comment once the task is done, explaining what
just happened and why.

Lessons assume the reader knows what a server and a database are, and define everything built on them
(percentiles, replicas, cache hit rate and so on) through glossary terms in the text.

**Format** (`LessonSchema` in `packages/schema`): an id, title, level (1 to 10), summary, the components the
palette offers, a starting design, and steps. A step has a title and body, an optional design that replaces
the canvas when the step opens (for example, to show a broken system before the learner fixes it), an
optional figure, an optional interactive diagram (a widget built into the app, named by the step, such as a
quorum calculator), and either an optional task or an optional question. A question is multiple choice, for ideas a
simulation cannot show (such as how a storage engine lays out data): every option explains why it is right or
wrong, so a wrong answer still teaches, and the step is done once a correct option is chosen. A figure is a chart for an idea the canvas cannot show by itself, such
as how latency grows as a server gets busier: one series of points, with a caption saying how the numbers were
measured. Figure numbers come from the simulator, and a content test measures them again, so a chart cannot
drift from what the engine does. A task has an instruction, a done condition, feedback, and optionally an example design that
completes it, which the app can show on request.

Done conditions are data, combined with `all`:

| Condition | Holds when |
|---|---|
| `node` | the design has at least `min` (default 1) and at most `max` nodes of a kind |
| `connection` | a node of one kind connects to a node of another; with `every`, every node of that kind does |
| `setting` | some node of a kind has a setting equal to a value, or at least or at most a number |
| `runs` | the design passes every rule, so it can run |
| `runFor` | the practice run has reached this much simulated time |
| `metric` | the error rate, p99 latency or throughput of the latest window is above or below a value |
| `outage` | some external service or server is down, as its Take it down or Crash it button makes it; with `type`, one of that kind, and with `node`, that node; with `slow`, slowed by its Slow it down button instead of down |
| `nodeMetric` | some node of a kind has a utilization, hit rate, stale-read share, queue length, oldest-job age, retries, requests or calls answered per second, or a server group's running or starting servers above or below a value |

Each step starts with a fresh practice run, so conditions about the run only hold for what happens during
that step.

**Quality gates.** Tests in `packages/content` run each task in the simulator with a fixed seed (a design still
being built, which cannot run yet, is judged on the design alone). No task may already hold before anything
has run. A task with an example asks for a change: the example must complete it,
and running the design the learner starts the step with must not. A task without an example that only
concerns the run asks the learner to watch, so running the starting design must complete it. The numbers
quoted in lesson text come from these runs.

**Implemented so far:** seventy-nine Foundations lessons in `packages/content/src/lessons/`, one file per level: a first
design built on an empty canvas, requests and capacity, latency and percentiles, load balancing, bottlenecks,
servers that come and go (autoscaling, its lag in rounds, and what a lower target and a faster start-up buy), serverless
functions (billing by use, cold starts at a sudden rise, always-warm instances, the concurrency limit, and where servers
cost less), caching, read replicas, files in object storage served through a CDN, what decides a cache's hit rate (size, popularity and writes), and queues (why a
bigger queue cannot fix overload, failing fast, and room for bursts), connection limits, doing slow work later
through a message queue and workers, quorums in leaderless replication (R + W > N), and
sharding with consistent hashing, choosing a shard key, transactions and lost updates, storage engines (B-trees and LSM trees), Bloom filters, replication
modes and lag, consistency models, retries (backoff, jitter, retry budgets and
idempotency), with retries also tried in the simulation against an overloaded server, rate limiting with a token bucket, caching writes and expiry, delivery guarantees for queued
jobs, backpressure and poison messages (a queue limit tried in the simulation), keeping events in order across the partitions of an event log (partition keys), queues and streams (order per key in partitions, and the partition count as the cap on readers, tried in the simulation), SQL or NoSQL (what a key-value store gives up, more machines carrying more writes, and copies, quorums and stale reads with a machine down or slow, tried in the simulation), search beside the database (a search index, its lag during an import, and shards against copies, tried in the simulation), changing a database schema without downtime (expand and contract, backfills), keeping one hanging dependency from taking down the rest (bulkheads, timeouts and fallbacks), what a crashed server does behind a load balancer (health checks, least connections sending it more, and spare capacity, and a slowed server that health checks miss but least connections avoids), tail latency under fan-out and observability (hedged requests, metrics, logs and traces, with the Requests waterfall showing where the slowest requests waited), surviving the loss of a region (RPO, RTO, standby and active-active, and in the simulation DNS failover and how its TTL decides how long users keep going to the lost region), designing an API (pagination, versioning, idempotency and per-tenant quotas), transactions versus analytics (row and column stores, data warehouses), data pipelines (batch or stream, ELT, grain, partitions by date, jobs safe to run again, orchestration, data checks, and a backfill that slows customers down until it is held back, tried in the simulation), how clients and services talk (connection setup, REST, gRPC and GraphQL, polling to WebSockets, layer 4 and 7 balancing, sessions and signed tokens), splitting a database into shards (shards and a hot key tried in the simulation), network partitions and CAP, leader election and split brain, indexes and data models, unique IDs across machines, transactions across services (two-phase commit and sagas), saving a change and announcing it (dual writes and the outbox pattern), availability, SLOs and error budgets, timeouts and circuit
breakers (with simulated steps where a queue longer than the users' timeout leaves the server busy with answers
nobody waits for), back-of-the-envelope estimates, approaching a design interview, a URL shortener case study that mixes questions with canvas tasks, a news feed case study on fan-out, a chat system case study, a ride-sharing case study on finding nearby drivers (with, in the simulation, location updates that outgrow one store until it is split into shards), a payments case study on idempotency keys, ledgers and the outbox (with, in the simulation, retries after a timeout that reach the payment provider a second time), a concert tickets case study on contention, holds and waiting rooms, a web crawler case study that sizes fetchers in the simulation, a notification system case study that splits urgent and bulk messages into separate queues in the simulation, a video streaming case study that sizes transcoders in the simulation and covers adaptive bitrate and CDNs, a file storage and sync case study on chunking, deduplication and uploads that bypass the app servers (moved to object storage in the simulation), an ad click counting case study on stream processing, windows with late events, counting once and hot ads, a leaderboards and top K case study on sorted sets, merging shard top lists, count-min sketches and HyperLogLog (with, in the simulation, a top-100 list kept in a cache for a second, with request coalescing), a collaborative editing case study on sending edits, operational transformation, CRDTs and one server per document, a metrics and monitoring case study on time-series storage, push and pull, label cardinality, downsampling and alerting, a job scheduler case study on finding due jobs, jitter at the top of the hour, claiming runs, leases and catching up after outages, a post search case study on inverted indexes, splitting an index by post, indexing lag and ranking across shards (with, in the simulation, indexers that fall behind and the lag a third one removes, and one shard against four), a distributed message log case study on partitions, consumer groups, offsets, replication and compaction (with, in the simulation, a single partition that leaves readers idle, more partitions that let them share the work, and a big customer's hot key), a maps case study on tile pyramids that moves tile serving from busy tile servers to a CDN in front of pre-drawn tiles in object storage in the simulation, with routes and live traffic, a stock exchange case study on single-threaded matching per stock, price-time priority, a sequenced replayable log and market data (with, in the simulation, a busy stock given a matching engine of its own), an online code judge case study on sandboxes, sizing judges in the simulation, contest rushes and fair ranking, a language model serving case study on streaming, batching on GPUs, sizing with Little's law (tried in the simulation with two and three GPUs) and limits counted in tokens, a live comments case study on pushing to a million viewers with batching and sampling (and, in the simulation, starting servers before a kickoff), an online auction case study on bids at the same moment, automatic bidding, a hot item and closing, a distributed cache case study on sizing, consistent hashing, hot keys, stale values and, in the simulation, what losing the cache does to the database, a code deployment case study on building once, canary releases, automatic rollback and desired state (and, in the simulation, restarting servers one at a time behind health checks), and a key-value store case study that combines partitioning, quorums, conflict handling and repair, a clickstream pipeline case study on one stream with two readers, small files, the time to catch up after an outage, changing events and deleting personal data (with, in the simulation, room for the evening peak), and a search suggestions case study on precomputed tries that moves the answers from busy servers to a CDN in the simulation. Two steps carry
figures: latency against utilization, and hit rate against cache size.

A learner's place in a lesson is saved by step number, so new steps of an existing lesson go at its end.

### Problem guides

A problem can carry a `guide`: steps in the lesson format that walk through one way to solve it. The guide is
for a learner who would rather be taught than keep guessing, so it explains why each change helps instead of
only showing the answer: it starts by looking at what goes wrong, then makes one change per step. It is
offered after the hints and opens only when asked for, with the left panel turned to the components its steps need. The same quality gates apply, and every example design
in a guide must also keep to the problem's rules. Every problem so far has a guide.
