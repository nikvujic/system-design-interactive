# ADR 0009: Server crashes and load balancer health checks

**Status:** Accepted

## Context

Redundancy is one of the first things a system design interview asks about: what happens when a server dies? Until
now only external services could fail ([ADR 0008](0008-circuit-breakers-and-optional-calls.md)), so two servers behind
a load balancer looked no safer than one large server. Health checks, the mechanism that makes redundancy work, were
listed in the reliability mechanics (Simulation engine §2.7) but not simulated.

## Decision

- **A server can crash,** in a scenario (`outages`, the same field as for external services) or by hand in a live run.
  Every request inside it fails at that moment, whether on a core, in its queue or waiting for a node it called, and
  requests sent to it while it is down fail at once. A real client sees a dropped or refused connection. It comes
  back empty when the outage ends; answers that arrive later for requests it lost are ignored.
- **A crashed server refuses rather than hangs.** An external service that is down does not answer at all, which
  covers the case of callers having to give up by themselves. A server that fails fast shows the other lesson: the
  load balancer keeps sending to it, and least connections sends it even more, because it never has requests in
  progress.
- **Health checks belong to the load balancer:** `healthCheckIntervalMs` (default 0, none) and `unhealthyAfter`
  (default 2). A target that fails that many checks in a row gets no more requests; one passed check puts it back.
  Checks start one interval into the run, at fixed times, so results stay deterministic. Real load balancers often
  need several passed checks to put a target back; one keeps the setting count low, and a crashed server is either
  up or down here, so more would only delay its return.
- **With no target in rotation, the load balancer refuses requests itself.** Some managed load balancers instead send
  to every target when all fail their checks ("fail open"). Refusing is simpler to explain and is what most
  self-hosted proxies do.
- **Checks cost nothing and are not drawn.** A check is a tiny request; modeling its work would change no result a
  learner can see.
- **Only servers crash for now.** Databases, caches and workers would need failover and replication behavior to be
  worth crashing; that comes with later failure work.
- **No boot time.** A server is back the moment its outage ends. Boot time matters for autoscaling, which is a
  separate feature.

## Consequences

- The server tracks every request on a core or waiting for a call, so a crash can fail them. Each request keeps a
  slot number that the code finishing it already holds, which keeps the cost to about 6% in the engine benchmark;
  a hash set cost about 25%.
- `NodeResult.lost` counts a server's lost requests, and a load balancer's `rejected` counts those it refused with
  no target in rotation. Live metrics add `down` and `lostPerSecond` for servers and `outOfRotation` for load
  balancers.
- Problems can now ask for redundancy that survives a crash, and lessons can show the time it takes to detect one.
