# ADR 0018: Outlier detection on load balancers

**Status:** Accepted

## Context

Health checks ([ADR 0009](0009-server-crashes-and-health-checks.md)) find servers that stop answering. A server
that is slow ([ADR 0012](0012-slow-downs.md)) still answers its checks, stays in rotation and fails the requests
its full queue turns away. Real load balancers and service proxies handle this with outlier detection: they watch
the answers to the requests they forward and take out a target that keeps failing, without sending any checks.

## Decision

- **Two load balancer settings:** `ejectAfterErrors` (0 to 20, default 0 for off) and `ejectForSeconds` (1 to
  300, default 10). Both can change during a run.
- **Errors in a row.** Each answer to a request the load balancer sent to a target counts: an error adds one to
  that target's count, a success resets it. At `ejectAfterErrors`, the target is out of rotation for
  `ejectForSeconds`, then gets its share again with a fresh count. An error is any request that ended in an error
  after reaching that target, including one that failed further down, as a proxy counting error responses sees it.
- **The time out is fixed.** Real proxies often lengthen it each time a target is taken out again; a fixed time is
  simpler to explain and enough to show the effect.
- **Errors take a target out only while fewer than half are out** (rounded down, so a single target is never taken
  out), counting targets out for failed health checks too. When every target fails, the fault is usually further
  down, and emptying the rotation would not help. Real proxies have a similar limit, usually a percentage.
- **Latency does not count.** Only errors take a target out. A slow server is caught once its queue fills and it
  turns requests away, which is how it fails in the simulation.
- **Health checks and outlier detection work side by side.** A target is in rotation when it passes its checks and
  is not out for errors. The live metrics show both kinds in the same list of targets out of rotation.
- **Turning the setting off puts back every target taken out by it.**

## Consequences

- A design without the setting runs exactly as before: no callbacks are attached to its requests.
- Because the count is of errors in a row, a slow server that still finishes some requests between its errors can
  stay in rotation when the threshold is high. The lesson on crashes shows this.
- Errors seen through a client timeout, where the client stopped waiting but the server later answered, do not
  count, since the load balancer sees the server's answer.
