# ADR 0008: Circuit breakers and calls a request can go without

**Status:** Accepted

## Context

With external services ([ADR 0006](0006-external-services-and-requests-in-progress.md)), a failed call always failed
the request that made it. Many calls in real systems are for extras, such as recommendations, and the usual advice
is to carry on without them. That alone is not enough when the service hangs: each request still waits for its
timeout, and those waits fill the server. A circuit breaker is the standard answer, and lessons could only show it
as a diagram.

## Decision

- **`onFailure`** on an external service says what a failed, refused or skipped call means for its request:
  `fail_request` (the default, as before) or `go_without`, which lets the request carry on.
- **`breakerFailures`** (default 0, no breaker) calls failing in a row open the breaker. While it is open, calls are
  not made and count as failed at once. After **`breakerOpenMs`** (default 5,000) the next call is let through; if it
  works the breaker closes, otherwise it stays open for another period.
- **Failures in a row, not a failure rate.** It is simple to explain and has one number to set. Breakers that open at a
  share of failures within a window are common too, and react to a service that fails only part of its calls.
- **All callers share one breaker,** kept with the other caller settings on the external service. Real servers usually
  each keep their own, which open at slightly different moments.
- **Calls that a request goes without are not reported as a bottleneck,** since they harm nobody.
- **An external service can be down for a while,** in a scenario (`outages`) or by hand in a live run. A breaker is only
  worth having if the service fails and recovers, so without this a problem could not ask for one. A service that is
  down does not answer at all, rather than answering with errors, because that is the harder case: callers have to
  give up by themselves.
- **`wentWithoutShare`** measures the calls requests went without. They count as successes otherwise, so a design
  could pass by never waiting for the answer.
- Problems that call a service the work depends on lock `onFailure`, so that skipping a payment is not a solution.

## Consequences

- The defaults leave every existing design and result unchanged.
- A hanging extra now takes a design down with a timeout alone, and leaves it untouched with a breaker.
- Not modeled: breakers per server, opening at a failure rate, and breakers on calls to databases or caches.
