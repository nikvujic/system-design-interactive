# ADR 0012: Components that slow down

**Status:** Accepted

## Context

Crashes ([ADR 0009](0009-server-crashes-and-health-checks.md)) and outages of external services
([ADR 0008](0008-circuit-breakers-and-optional-calls.md)) cover components that stop answering. Many real
failures are slow instead: a failing disk, a busy neighbour on the same machine, a long garbage-collection pause.
They are harder to handle, because the component still answers its health checks.

## Decision

- **A slow-down is an outage with `slowerBy`.** It reuses the scenario's `outages` list, its timing rules and its
  live controls. While it lasts, a server or a database without shards takes `slowerBy` times its drawn service time
  for each request it starts, and an external service that many times its drawn response time for each call.
- **The random draws do not change.** The same values are drawn and then multiplied, so a slow-down changes nothing
  outside its node and its time.
- **Requests already started keep their time.** Only work that starts during the slow-down is slower, as with a
  disk that becomes slow.
- **Health checks still pass.** A slowed server answers, so a load balancer keeps it in rotation; least connections
  sends it less because its requests stay open longer. Outlier detection, which takes out servers whose answers are
  failing, came later ([ADR 0018](0018-outlier-detection.md)).
- **In the app, Slow it down makes a component ten times slower,** one fixed factor that is large enough to see.

## Consequences

- Database replicas and shards cannot be slowed yet.
- A step that brings its own design now ends outages from earlier steps, since a slowed or crashed node from an
  earlier scene would hide what the new step is about; a step's example still keeps them.
