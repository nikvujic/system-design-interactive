# 5. Problems & Grading

## 5.1 Content strategy and originality

1. **Topics can be researched; the material is original.** Common prompts such as "Design a URL shortener" inform
   which topics are covered. Stories, designs, explanations and solutions are written for this project, not copied.
2. **Interview questions are not directly simulatable.** A broad prompt such as "Design YouTube" is a conversation, not
   one simulation. It is split into focused problems, or taught as a case-study lesson that mixes questions with
   tasks on the canvas (§5.4).
3. **Concepts come first.** The Foundations problems each practice one or two ideas, and lessons teach them. Case
   studies combine them under realistic constraints.

## 5.2 Anatomy of a problem

A problem is data, validated by `ProblemSchema` in `@sdi/schema`. The built-in ones are TypeScript objects in
`packages/content/src/problems/`; a problem saved from the app is the same object as a JSON file.

| Field | What it holds |
|---|---|
| `id`, `version`, `track`, `title` | What the problem is called, and where it is listed |
| `difficulty`, `concepts` | From 1 to 10 (§5.7), and the ideas it practices |
| `lessons` | The lessons that teach those ideas. The brief links to them, and a lesson offers its problems at its last step |
| `unlockedComponents` | The components the palette offers |
| `story` | The situation and what the check will ask for, in plain text |
| `startingDesign` | What the canvas shows first. It may be incomplete |
| `locks` | Parts of it that cannot change: a whole node, or with `fields` only some of its settings, such as a database's cores |
| `visibleScenario`, `hiddenScenarios` | The situation in the story, and variations of it, such as more traffic. Check solution plays them all; the practice run is live, at the design's own traffic |
| `seeds` | The seeds each scenario runs with: 1, 2 and 3 unless set |
| `targets` | What the design must meet, as `{ metric, max }` (§5.3) |
| `hints` | From a nudge to nearly the answer, shown one at a time |
| `guide` | A walk through one solution (§5.8) |
| `referenceSolutions` | Designs known to pass, used by the tests |
| `debrief` | Shown after solving. A design passes or it does not; there is no score |
| `phases`, `phaseTitle` | Later phases of the same story, and the first one's name |

For example, the first problem gives one server 2,000 requests a second, more than it can finish. Its users are locked,
the palette offers servers and load balancers, and the targets are a p99, an error rate and a monthly cost.

Each later phase has its own title, story, `traffic` (new request rates for clients nodes, by id, which the locks then
expect), scenarios, targets, hints, reference solutions and guide. The learner keeps their design from one phase to the
next: passing a phase offers "Next phase", which applies the new traffic, and the problem counts as solved when its last
phase passes. The previous phase's solution must fail with the new traffic, so every phase asks for a change
([ADR 0005](adr/0005-problems-with-phases.md)).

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

The check does not compare a design with the reference solution. It runs the design against the visible and hidden
scenarios and compares the results with the targets. Any design that meets them passes, such as a cache where the
reference uses read replicas, as long as it fits the budget.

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

The check lives in the engine (`checkDesign`). Targets are JSON (`TargetSchema` in `@sdi/schema`): a metric
(`latencyP99Ms`, `errorRate` as a share from 0 to 1, or `monthlyCost`, `jobWaitMs`, the longest a queued job waited
for a worker, `jobErrorRate`, the share of jobs whose work failed after leaving the queue, `staleReadShare`, the share
of database reads after the warm-up that a read replica answered with out-of-date data, `wentWithoutShare`, the share
of calls that requests can go without which brought no answer, `lostWrites`, the confirmed writes a database copy
never got because it took over first, over the whole run, `searchLagMs`, the longest a saved change took to show up
in searches, `lateDroppedShare`, the share of a stream's events left out of the count of their window for coming too
late, or `resultDelayMs`, the longest from a window's end to its count) and a `max` the value must stay below. A
`jobWaitMs` target may name a clients node (`clients`) and then counts only the jobs its users caused
([ADR 0031](adr/0031-a-job-wait-limit-for-some-users.md)). The check runs the design through each scenario with each seed,
measures at the clients after the warm-up, and keeps each target's worst value over the seeds. A scenario passes when
every target holds; the design passes when every scenario does. A target with nothing to
measure, such as latency without a finished request or the wait for jobs in a design that hands none over, counts as
missed. A problem's rules (locks and unlocked components) are checked separately with `ruleViolations` (§5.2).

### Why multiple seeds and hidden scenarios

- **Multiple seeds:** a design that meets its p99 target with one random seed and misses it with another is on the
  edge, and real systems need headroom. The worst of three seeds counts.
- **Hidden scenarios** stop a design from being fitted to the visible run, such as sized for exactly 2,000 requests a
  second when the story says "around 2,000". The story must say honestly what they test ("traffic may peak 10%
  higher", "expect one server to fail"). **Hidden never means unfair.**

### Result report

A failed check explains itself. For each failed scenario it shows the values next to the targets, names the bottleneck
in a sentence, and offers the problem's hints and the lessons that teach the way out.

**The bottleneck** (`findBottleneck` in the engine) is found from each node's totals for a run or a metrics window.
The node where the most requests failed is the bottleneck: "rejecting" when it turned them away, or "crashed" when
more of them were lost to a crash. Without such failures, the busiest node at 90% of its cores or more ("saturated"),
then an external service whose calls failed ("failing"), then a queue or stream where a job waited five seconds or
more during the run ("behind", such as a stream with too few partitions while its readers have room), then the busiest
at 70% or more ("busy"), and then a queue or stream where a job waited a second or more. A database's read replicas
count as part of the database. When only targets on window counts are missed, a check names a worker whose wait for late
events is too short ("closes_early") or longer than its results may take ("closes_late") instead, since load does not
explain those. In the same way, a worker whose schedule alone makes jobs wait longer than they may is named for that
("starts_rarely"), and the wait a schedule plans for does not count as being behind. A component that only scheduled
workers call is named when it was full while they ran, even if it was idle in between. A failed scenario in a check
reports the bottleneck of its worst run (most errors, then slowest). The node totals include the warm-up, while the
targets do not, so a node that only struggled while the
system filled up can still be named. The report does not say when a node filled up.

### Keeping solutions honest

- Most problems limit the monthly cost, so buying far more capacity than needed does not pass. The few without a limit
  are about failures or side effects that more capacity does not fix.
- What describes the situation is fixed: the traffic, how long work takes, and where the users are (§5.2).
- Targets are measured at the clients, so a dropped request counts as an error. Load shedding is a real technique and
  allowed, but it uses up the error target.

## 5.4 From an interview question to something simulatable

"Design a URL shortener" touches several ideas, and each can be simulated by itself:

| Question | Idea | Where it is practiced |
|---|---|---|
| Redirects are slow and the database is full | Caching | Problem 6, and the case-study lesson |
| One link goes viral, with users far away | CDN | Problem 17 |
| One key gets a large share of the traffic | Hot keys | Problems 15 and 38 |
| Unique short codes across machines | ID generation | A lesson, with questions |
| Counting clicks without slowing redirects | Background work | Problem 9, and the ad clicks and clickstream case studies |
| Surviving the loss of a region | Failover | Problem 29 |

Problems 47 to 53 each take the deciding part of a common interview question:

| Question | The part that is simulated | Problem | Lesson |
|---|---|---|---|
| The database failed two hours after the nightly backup | Putting the missing hours back beside active users | 47 | 101 |
| Design a notification system | Urgent messages stuck behind bulk ones | 48 | 52 |
| Design Uber | Where constant position updates go | 49 | 32 |
| Design YouTube | Converting uploads and serving views | 50 | 53 |
| Design Dropbox | Which way the bytes take | 51 | 54 |
| What happens when the cache fails? | A database facing the full load | 52 | 7 |
| Design a news feed | Building feeds when posts are written | 53 | 26 |

The case-study lesson puts them back together in the order an interview would.

## 5.5 The Foundations problems

| # | Problem | Difficulty | Practices |
|---|---|---|---|
| 1 | One server isn't enough | 1 | horizontal scaling, load balancing |
| 2 | Bigger box or more boxes? | 2 | vertical scaling, horizontal scaling, cost |
| 3 | Why is p99 so bad at 85% busy? | 2 | utilization, queueing, latency percentiles |
| 4 | Round robin isn't fair | 3 | load balancing, least connections |
| 5 | The database is the bottleneck | 3 | read replicas, bottlenecks |
| 6 | Cheaper than replicas | 3 | caching, cost, building from scratch |
| 7 | Refused while idle | 3 | connection limits, bottlenecks |
| 8 | Plan for the peak | 3 | peak traffic, capacity planning, queues |
| 9 | Thumbnails on time | 4 | background work, queues, bursts |
| 10 | Survive the flash sale | 4 | queues, background work, load leveling, connection limits |
| 11 | Writes outgrow one database | 4 | sharding, read replicas, write scaling, hot keys |
| 12 | My change disappeared | 4 | read replicas, replication lag, read-your-writes, vertical scaling |
| 13 | Every ten seconds | 5 | caching, cache stampede, request coalescing, TTL |
| 14 | Retry right away | 4 | retries, exponential backoff, jitter, overload |
| 15 | One hot shard | 5 | sharding, hot keys, caching |
| 16 | Images for faraway customers | 3 | CDN, latency, object storage |
| 17 | A short link goes viral | 4 | CDN, caching, latency, bottlenecks |
| 18 | Fast for the ones who get in | 3 | rate limiting, load shedding, latency, capacity |
| 19 | Busy doing nothing | 4 | timeouts, retries, queues, load shedding |
| 20 | Growing a photo site (3 phases) | 6 | horizontal scaling, caching, sharding, capacity planning |
| 21 | Contest day (3 phases) | 6 | background work, queues, bursts, capacity planning |
| 22 | Full of waiting | 5 | external services, Little's law, horizontal scaling, capacity planning |
| 23 | Too many helpers | 5 | external services, rate limits, background work, load leveling |
| 24 | Every order gets paid | 7 | external services, background work, retries, rate limits, load leveling |
| 25 | Breaking news (3 phases) | 7 | building from scratch, CDN, latency, write scaling, capacity planning |
| 26 | Taken down by an extra | 6 | external services, timeouts, circuit breakers, graceful degradation |
| 27 | A server died at 3am | 5 | redundancy, health checks, load balancing |
| 28 | Traffic grows every morning | 5 | autoscaling, capacity planning, cost |
| 29 | Survive a region outage | 6 | regions, failover, DNS, redundancy |
| 30 | Users on two continents | 6 | regions, DNS, latency |
| 31 | When the database fails | 6 | replication, failover, regions |
| 32 | Regions of different sizes | 5 | regions, DNS, load balancing |
| 33 | Paying for what runs (2 phases) | 4 | serverless, cost, autoscaling |
| 34 | Payments in order | 5 | event log, partitions, background work |
| 35 | One slow server | 5 | health checks, load balancing, redundancy |
| 36 | A data center fails | 4 | availability zones, redundancy, health checks |
| 37 | Carts that survive a machine | 5 | NoSQL, quorums, availability |
| 38 | Everyone wants one product | 5 | NoSQL, hot keys, caching, quorums |
| 39 | Search during the import | 5 | search, indexing lag, sharding |
| 40 | Ten years of orders | 5 | backfills, background work, load leveling, data engineering |
| 41 | Month-end reports | 5 | OLAP, replication, isolation, data engineering |
| 42 | Votes on air | 5 | event log, windows, late events, partitions |
| 43 | Fresh or cheap (2 phases) | 4 | batch and stream processing, cost, background work |
| 44 | Thousands want the last pair | 5 | row locks, overselling, hot keys, connection limits |
| 45 | Told more than once | 6 | webhooks, background work, retries, external services, rate limiting |
| 46 | Three drills and an open shop | 8 | failure drills, health checks, circuit breakers, graceful degradation, background work |
| 47 | The database is lost at 2 am (2 phases) | 6 | backups, backfills, caching, load leveling, failover |
| 48 | The code that came too late | 5 | queues, background work, bulkheads, rate limits, priorities |
| 49 | Every car, every four seconds | 5 | write scaling, NoSQL, choosing a database, cost |
| 50 | A video site from nothing | 6 | building from scratch, CDN, object storage, background work, queues |
| 51 | Files through the front door | 3 | object storage, uploads, cost, bottlenecks |
| 52 | The cache came back empty | 4 | caching, capacity planning, read replicas, bottlenecks |
| 53 | Forty readers for every post | 6 | fan-out, background work, denormalization, NoSQL, read scaling |

Most problems start from a working design with a flaw to fix. Problems 6, 25 and 50 are built from scratch: problem 6 starts
with only the users and a database, so it cannot run until the learner builds the rest. Components a problem sets (its
locked nodes) must also be part of the solution: Check solution reports any that requests never reach, such as a
database left unconnected, and any server or worker that takes requests without leading to one when all of those in
the reference solutions do, since it would answer without doing its work. The same goes for a server or worker the
problem sets that leads to some database in every reference solution and to none in the design. A database the learner
adds must also be reached by users who write, or it would stay empty and still answer.

How the checks are set up:

- **Hidden scenarios** usually run 5 to 10% more traffic than the visible one, and the story says so.
- **Peaks are replayed short.** Problem 8's users have an unlocked request rate, so the traffic slider can try the peak
  in the practice run. This cannot change the check, because the scenarios set every rate themselves.
- **What clients cannot see has its own target.** Users never wait for a queued job, so the longest job wait
  (`jobWaitMs`) and the share of failed jobs (`jobErrorRate`) are targets. So are stale reads (`staleReadShare`), pages
  that went without an optional answer (`wentWithoutShare`), writes lost in a takeover (`lostWrites`), the delay
  before a change is searchable (`searchLagMs`), events that miss the count of their window (`lateDroppedShare`) and
  how late those counts are (`resultDelayMs`).
- **Servers that scale are priced at what the run used** (`runCost`), so a group cannot look cheaper than it was.
- **Order of preference is fixed.** A DNS in a starting design keeps the order of its targets, so a design cannot pass
  by making the backup region the first choice.
- **Near misses are tested.** From problem 26 on, tests also check that the tempting wrong answers fail, such as failover
  routing where nearest is needed, or more machines where one key is hot.
- **Some ideas are covered by a question instead.** The simulation sends every read to a replica when a database has them,
  so it cannot show read-your-writes routing; problem 12's guide asks about it.

## 5.6 Content pipeline & quality gates (CI)

Tests in `packages/content` run on every change and check that each problem and each of its phases:

1. follows the schema, and names glossary terms and lessons that exist;
2. **starts with a design that fails:** it cannot run yet, or it misses its targets in the visible scenario;
3. **has reference solutions that pass:** they keep to the rules, reach every component the problem sets, and meet every
   target in every scenario with every seed.

An engine change that breaks a problem therefore fails the build. The tests do not require a margin below the targets.

**Making a problem in the app** ([ADR 0025](adr/0025-problems-made-in-the-app.md)): the Sandbox's design overview
offers "Make a problem". The author takes the canvas as the starting design and again as the solution, writes the
title, story, hints and closing notes, sets targets, ticks which components learners cannot change, and chooses what
the check plays (a peak, a second run with more traffic, a component that goes down or slows). **Test the problem** runs
Check solution on both designs, the same proof as rules 2 and 3 above; only then can it be added to the
Problems list under "Your problems" or saved as a file. The file is a problem in the format of §5.2, which
"Open a problem file" in the Problems list reads. A problem in the list can be edited in the same form, and needs a new
test before it replaces the old version. Guides, phases and several solutions can only be written in code.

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

**Format** (`LessonSchema` in `packages/schema`): an id, title, level (1 to 10), summary, the components the palette
offers, a starting design, and steps. A step has a title and body, an optional design that replaces the canvas when
the step opens (for example, to show a broken system before the learner fixes it), an optional figure, an optional
interactive diagram (a widget built into the app, named by the step, such as a quorum calculator), and either an
optional task or an optional question. A question is multiple choice, for ideas a simulation cannot show (such as how
a storage engine lays out data): every option explains why it is right or wrong, so a wrong answer still teaches, and
the step is done once a correct option is chosen. A figure is a chart for an idea the canvas cannot show by itself,
such as how latency grows as a server gets busier: one series of points, with a caption saying how the numbers were
measured. Figure numbers come from the simulator, and a content test measures them again, so a chart cannot drift from
what the engine does. A task has an instruction, a done condition, feedback, and optionally an example design that
completes it, which the app can show on request.

Done conditions are data, combined with `all`:

| Condition | Holds when |
|---|---|
| `node` | the design has at least `min` (default 1) and at most `max` nodes of a kind |
| `connection` | a node of one kind connects to a node of another; with `every`, every node of that kind does, and with `nodes`, each of these |
| `connectionBetween` | two named nodes are connected, or with `exists: false`, are not |
| `setting` | some node of a kind, or with `node` that one, has a setting equal to a value, or at least or at most a number |
| `runs` | the design passes every rule, so it can run |
| `runFor` | the practice run has reached this much simulated time |
| `metric` | the error rate, p99 latency or throughput of the latest window is above or below a value |
| `outage` | some external service or server is down, as its Take it down or Crash it button makes it; with `type`, one of that kind, and with `node`, that node; with `slow`, slowed by its Slow it down button instead of down |
| `nodeMetric` | some node of a kind has a utilization, hit rate, stale-read share, queue length, oldest-job age, retries, requests or calls answered per second, or a server group's running or starting servers above or below a value |

Each step starts with a fresh practice run, so conditions about the run only hold for what happens during
that step. A task that asks for an outage and for a value to stay below a limit is judged once the outage has lasted
the five seconds that the metrics cover; before that they still include the time when everything worked.

**Quality gates.** Tests in `packages/content` run each task in the simulator with a fixed seed (a design still
being built, which cannot run yet, is judged on the design alone). No task may already hold before anything
has run. A task with an example asks for a change: the example must complete it,
and running the design the learner starts the step with must not. A task without an example that only
concerns the run asks the learner to watch, so running the starting design must complete it. The numbers
quoted in lesson text come from these runs.

**The lessons:** one hundred and one, in `packages/content/src/lessons/`, one file per lesson in a folder for each level.

| Level | Lessons | What they cover |
|---|---|---|
| 1. First steps | 3 | A first design built on an empty canvas, capacity, latency and percentiles |
| 2. Sharing the load | 3 | Load balancing, bottlenecks, autoscaling |
| 3. Taking load off the database | 3 | Caching, read replicas, object storage and CDNs |
| 4. Limits and trade-offs | 7 | Cache hit rates, writes and expiry, what a full cache drops, caching in browsers and CDNs, queues that wait or fail, connection limits, serverless functions |
| 5. Doing work later | 5 | Queues and workers, delivery guarantees, backpressure, event order, streams |
| 6. Data across machines | 26 | Sharding, adding shards to a live database, replication, quorums, consistency, CAP, leader election, consensus, indexes, storage engines, transactions, isolation and deadlocks, event sourcing, analytics, data pipelines, batch jobs, data modeling, NoSQL, search, choosing a database |
| 7. When things fail | 12 | Availability and error budgets, crashes, retries, rate limits, circuit breakers, schema changes, bulkheads, tail latency, logs and incidents, losing a region, restoring lost data, load tests and failure drills |
| 8. Putting it together | 11 | Estimates, approaching an interview, API design, how clients and services talk, webhooks, signing in and permissions, attacks and abuse, one application or many services, many customers in one system, where it all runs, what a system costs |
| 9. Case studies | 31 | From a URL shortener and a news feed to a stock exchange, a language model service, recommendations and object storage |

Lessons whose idea the engine can show have tasks in the simulation. The others use questions and interactive diagrams.
The canvas helps in both: a step without a task or a diagram shows a design or a **drawing** of what it describes, such
as two servers reading the same price before both write it. A drawing is made of planned components, links, notes and
boundaries, so nothing in it is simulated. It shows the situation a question asks about, never the answer. Drawings are
written as a few lines of text (`packages/content/src/lessons/drawing.ts`), and tests check that no step has an empty
canvas unless the learner builds from nothing, and that names, labels and cards fit at a readable size.

Two steps carry figures: latency against utilization, and hit rate against cache size.

A learner's place in a lesson is saved by step number, so new steps of an existing lesson go at its end.

### Problem guides

A problem can carry a `guide`: steps in the lesson format that walk through one way to solve it. The guide is for a
learner who would rather be taught than keep guessing, so it explains why each change helps instead of only showing
the answer: it starts by looking at what goes wrong, then makes one change per step. It is offered after the hints and
opens only when asked for, with the left panel turned to the components its steps need. The same quality gates apply,
and every example design in a guide must also keep to the problem's rules. Every problem has a guide.
