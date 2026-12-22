# 1. Product Vision

## 1.1 One-sentence pitch

> **Learn system design by building systems that actually break, then fixing them, instead of drawing boxes on a whiteboard and hoping.**

## 1.2 The problem we solve

System design is commonly learned through books and blogs, mock interviews, and experience on production
systems. Each format has limitations for experimenting with design choices:

| How people learn today | The gap |
|---|---|
| Books and blogs | Explanations may not show the consequences of a decision under a workload. |
| Mock interviews / whiteboarding | Feedback depends on the interviewer and may not include workload-based evaluation. |
| Production experience | Failures provide real feedback but carry operational cost and risk. |

The product provides an interactive feedback loop: build a design, run it against a workload, inspect the
results, and iterate.

## 1.3 Who it is for

1. **Engineers preparing for system design interviews.** They need the common topics, and practice in weighing one
   design against another.
2. **Engineers who want intuition for running systems.** *Why* does the p99 blow up at 80% utilization?

Someone who teaches can make a problem in the app and share it as a file, or share a run as a link.

## 1.4 Product pillars

1. **Faithful, not perfect.** The simulation has to produce the same *qualitative* behavior as real systems:
   queues explode non-linearly near saturation, retries amplify outages, caches shift load, replicas lag.
   We are not trying to predict AWS bills to the cent. We are trying to never teach something false.
2. **Visible.** Every important number can be seen *and* felt: dots piling up, nodes turning red, charts spiking.
3. **Judged by outcomes, not by shape.** A solution passes if it meets its SLOs (latency, errors, availability, cost)
   under the scenario, not because it matches a reference diagram. Multiple valid designs exist and should all pass.
4. **Constrained by cost.** Without a budget every problem is solved by "add 500 servers". Cost is what makes
   design a trade-off, so it is a first-class metric in every problem.
5. **Progressive.** The first problem takes 2 minutes and teaches one idea. The last one takes an hour and combines twenty.

## 1.5 Core user loop

```
Read problem ──► Inspect starting design ──► Run simulation ──► See it fail (why?)
      ▲                                                               │
      │                                                               ▼
 Next problem ◄── Passes ◄── Check solution ◄────────────── Modify design / config
                             (visible and hidden scenarios,
                              several seeds, in the browser)
```

## 1.6 Product surfaces

| Surface | Description |
|---|---|
| **Sandbox** | Free-form editor. Any components, any traffic, optional targets of one's own. The foundation everything else is built on. |
| **Problems** | Starting design with locked parts, targets, and visible and hidden test scenarios. |
| **Lessons** | Step-by-step explanations with tasks on the canvas, and a glossary shown wherever a term is used. |
| **Failures** | Crash a server, take down a database or slow a component during a run. |
| **Sharing** | A link to a design or a replayable run, and problems saved as files. Nothing is uploaded. |

The app is a static front end. It has no accounts and no backend, and none is planned
([Technical architecture](04-technical-architecture.md)).

## 1.7 Scope: what the simulator can and cannot teach

Being honest about this early prevents scope creep and misleading users.

**Can teach well (quantitative, simulatable):**
- Capacity and scaling (vertical vs horizontal, load balancing, autoscaling)
- Latency (network hops, regions, CDNs, caching, tail latency)
- Queueing and back-pressure (async processing, message queues, rate limiting)
- Reliability (redundancy, failover, timeouts, retries, circuit breakers, cascading failures)
- Data tier scaling (read replicas, sharding, hot keys, replication lag, connection pools)
- Cost trade-offs

**Can teach partially (simulatable with simplifications):**
- Consistency trade-offs (we can show stale reads and replication lag, not formally verify linearizability)
- Partitioning strategies (hash vs range, hotspots)
- Data volume growth (storage filling up over simulated months)

**Cannot teach via simulation (handle with text/quiz content, or leave out):**
- API design, data modeling and schema design
- Security and auth flows
- Specific algorithms (e.g. how a geohash works), but we can simulate their *performance profile*

> **Implication:** a classic interview question like "Design Twitter" can't be one problem. It becomes a
> **problem track** of 5-8 simulatable sub-problems: timeline reads at scale, fan-out on write vs read,
> celebrity hot keys, media via CDN, and so on. See [Problems & grading](05-problems-and-grading.md).

## 1.8 Non-goals (for now)

- Generating real infrastructure code (Terraform etc.). Tempting, but it's a different product.
- Exact cloud-vendor fidelity (specific EC2 instance types, real AWS pricing APIs). We use *representative* tiers.
- Multiplayer real-time collaboration.
- Mobile editing. The editor is desktop-only; mobile can view designs and results.

## 1.9 What good looks like

The app collects no usage data, so these are checked by tests and by review rather than measured from use.

| Quality | How it is checked |
|---|---|
| The simulation behaves like real systems | The validation suite ([Simulation engine §2.10](02-simulation-engine.md)); a comparison with a real service, and defaults set beside published figures ([Accuracy](10-accuracy.md)) |
| Every lesson and problem can be completed with the help the app gives | Content tests check every task and reference solution |
| A failed check explains itself | The result report names the bottleneck and the lessons that teach the way out |
| Designs are judged by outcomes | Problems state targets, not shapes, and fix what would otherwise solve anything, such as the traffic |
