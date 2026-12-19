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
- **A job's age counts from when it first came,** through failed tries and delays, both in the longest wait a check
  measures (`jobWaitMs`) and in the live age of the oldest job, so retrying cannot hide that work is late. The queue's card shows
  how long jobs wait for a worker instead, which tells whether the workers keep up, and the jobs due for a retry.

## Consequences

- The defaults leave every existing design and result unchanged.
- Validation: when a call fails with probability p, the share of jobs lost matches p^(n + 1) with n retries, and
  the calls per job match 1 + p + ... + p^n.
- Not modeled: telling passing failures from permanent ones, a dead-letter queue to inspect, and jobs done twice
  after a lost answer or a crashed worker.
