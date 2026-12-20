# ADR 0006: External services and a limit on requests in progress

**Status:** Accepted

## Context

Most systems depend on services run by someone else: payments, email, maps, identity. They are a frequent
cause of outages, because a design cannot make them faster or more reliable, only protect itself from them.
Designs could draw an external service as a planned component but not see what its slowness does.

The engine also lacked the mechanism behind the usual failure. A simulated server frees its core while it waits
for a call, and nothing limited how many requests could wait, so a hanging dependency only added latency. Real
servers hold a thread, a connection or memory for each open request and run out of them long before they run
out of processor time.

## Decision

- **An `external_service` component** that servers and workers call, at most one each for now. It has a response
  time, a rate limit on calls (0: none; a token bucket with a burst of one second's worth), a share of calls
  that fail, and no capacity limit of its own: nothing in a design can overload it, only exceed its agreement.
- **The caller's timeout is a setting of the external service** (`timeoutMs`, 0: none), shown as "Callers give
  up after". It belongs to the callers, but there it needs setting only once and sits beside the response time
  it should be compared with. A call that takes longer fails at the timeout.
- **The external call comes before the database.** A server or worker calls the external service, then reads or
  saves data, then queues work. A failed call ends the request, so nothing is saved for a refused payment.
  Queueing the call for a worker instead takes it out of the request.
- **Servers gain `maxInProgress`** (default 0: no limit): requests on a core or waiting for a call. At the limit
  new requests wait in the server's queue, and are refused when it is full. The default leaves every existing
  design and result unchanged. The inspector offers it only on servers that call something.
- **It costs nothing in the design's price.** Providers charge per call, and cost does not depend on traffic yet.

## Consequences

- A slow or hanging provider can now take a design down with idle cores, and timeouts, limits and moving the
  call to a queue can be seen to help.
- Validation: with nowhere to wait, the share refused at the limit matches the Erlang B formula, and with
  exponential response times the share that times out matches exp(-T / mean).
- The result report names an external service when its calls fail or time out and nothing in the design itself is
  full, although the fix is always in the design around it.
- Circuit breakers, and calls a request can go without, were added later
  ([ADR 0008](0008-circuit-breakers-and-optional-calls.md)).
- Not modeled: retries on server calls, several external services per server, outages that
  start and end on a schedule, and price per call.
