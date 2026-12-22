# ADR 0027: Counting events in windows, with late events

**Status:** Accepted

## Context

A stream's workers often turn events into numbers per minute or per hour. Some events arrive some time after they
happened, for example from a phone that was offline, so whoever counts them has to decide how long to keep a window of
time open. Waiting loses fewer events and delays every result. An interactive diagram shows the idea with twelve
events, but a design on the canvas could not show it, nor how it differs from a consumer that is simply behind.

## Decision

- **Clients can send events late.** `lateShare` of them happened some time before they were sent: an exponential delay
  with the mean `lateBySeconds`, drawn from a random stream of its own. Only the time an event says it happened
  changes. When it is sent, its latency and the work it causes stay the same. A request that is sent again keeps the
  time of its first try, so a retry can come late as well.
- **Workers reading a stream can count in windows** of `windowSeconds`, by when events happened. A window's count is
  published once the worker has read everything published to its partitions up to the window's end plus
  `waitForLateSeconds`. An event of that window read later is dropped.
- **A worker that is behind publishes later and drops no more**, because its progress is measured by when events were
  published, not by the clock. An empty partition does not hold a window open.
- **Two metrics, usable as targets:** the share of the events read that were dropped (`lateDroppedShare`), and the
  longest from a window's end to its count on any worker (`resultDelayMs`), which includes a count overdue at the end
  of the run. Without a worker that counts in windows they have no value, and a target on them is missed.
- **Problems fix the length of the windows and how late events are**, as they fix how long work takes. The wait is the
  design's choice, and it can change while the simulation runs.

## Consequences

- With an average delay D, windows of length W and a wait L, the share of late events dropped by a worker that keeps up
  is (D / W) · e^(−L / D) · (1 − e^(−W / D)). A test compares the engine with it.
- Real stream processors often derive a watermark from the event times they have seen. This model waits by the time
  events were published, which behaves the same while events keep coming and needs no rule for quiet partitions.
- Reading an event takes the same work whether it is counted or dropped, and publishing a count takes none. Corrected
  counts after the first, sliding windows and sessions are not modeled.
- Workers on one stream each have their own settings, so a design can give them different waits; the slowest one decides
  the result delay.
