# ADR 0003: Background work through queues and workers

**Status:** Accepted

## Context

Many systems answer a request quickly and do the slow part later: sending email, resizing images, updating
search indexes. Teaching this needs a message queue and workers (wave 2 of the component rollout,
[Component catalog §3.10](../03-component-catalog.md)), brought forward so lessons can cover asynchronous
processing, absorbing spikes and consumer lag. The model has to stay small enough to explain on a node card,
deterministic, and consistent with how servers, databases and caches already work.

## Decision

- **A queue is a waiting line with a capacity, not a processor.** Handing a job to it and taking a job from it
  take no simulated time. It holds at most `maxDepth` jobs, oldest first, and refuses new ones when full.
- **Servers publish, workers pull.** A server connected to a queue creates one job per request after its own
  work (including any cache or database call) succeeds, then answers the client. The queue's answer is the
  client's answer: a refused job fails the request. A worker takes a job as soon as one of its cores is free;
  a new job goes to a free worker directly, and idle workers take turns.
- **A worker is a server whose waiting line is the queue.** It reuses the engine's `Server` with no queue of its
  own, plus two options: keep a job's core while it waits for its database write (workers usually block a
  thread per job), and report a freed core so the queue can hand over the next job.
- **Jobs are separate from client requests.** They have their own ids and do not count in client latency or
  error rate. Their effect shows in the queue's depth and oldest-job age, and in workers' utilization.
- **Delivery is exactly once.** Visibility timeouts, redelivery, dead-letter queues and per-message pricing are
  left out until a lesson or problem needs them. Retries of failed jobs were added later
  ([ADR 0007](0007-retrying-failed-jobs.md)).

## Consequences

- Client metrics stay unchanged by slow workers, which is the point the lessons make: a growing backlog does not
  show in errors or latency until the queue is full. Problems about background work need targets on the
  backlog (for example the oldest job's age), not only client-side targets. Jobs that fail after leaving the
  queue are counted separately for the same reason (`jobs` and `jobErrorRate` in a run's result).
- The engine's `Server` gains two small options instead of a second processing model, so utilization, failure
  counts and live metrics work for workers without new code paths.
- Validation tests check capacity (cores divided by job time), backlog growth at the difference between arrival
  and completion rates, refusals at a full queue, sharing between workers, and determinism.
