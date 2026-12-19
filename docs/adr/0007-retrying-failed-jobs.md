# ADR 0007: Retrying failed jobs

**Status:** Accepted

## Context

Jobs that call an external service ([ADR 0006](0006-external-services-and-requests-in-progress.md)) or a busy
database can fail for reasons that pass. Until now a failed job was lost at once, while queues in real systems hand
it out again. Retrying is central to background work, and so are its costs: extra load and repeated effects.

## Decision

- **The queue retries, not the worker.** `retries` (default 0) and `retryDelayMs` (default 1,000) are settings of
  the queue, as in common managed queues. A worker's core is free while a job waits for its next try.
- **The wait doubles for each retry.** There is no jitter: jobs fail at different moments, so their retries are
  already spread out.
- **A retried job always gets a place,** even in a full queue, because it was taken in before.
- **A job fails once, at its end.** `jobErrorRate` counts jobs that used up their retries, not failed tries; live
  metrics show the jobs tried again per second on the queue. A job still waiting for a retry when a run ends
  counts as failed, so long waits cannot hide failures, as with client retries.
- **A job's longest wait counts from when it first came** (`jobWaitMs`), through failed tries and delays, so retrying
  cannot hide that work is late. The live age of the oldest job covers only the jobs waiting for a worker now, from
  when each last joined the queue.

## Consequences

- The defaults leave every existing design and result unchanged.
- Validation: when a call fails with probability p, the share of jobs lost matches p^(n + 1) with n retries, and
  the calls per job match 1 + p + ... + p^n.
- Not modeled: telling passing failures from permanent ones, a dead-letter queue to inspect, and jobs done twice
  after a lost answer or a crashed worker.
