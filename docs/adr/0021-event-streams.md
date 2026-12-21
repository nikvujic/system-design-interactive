# ADR 0021: Event streams with partitions

**Status:** Accepted

## Context

Wave 4 lists a Kafka-like stream. A queue ([ADR 0003](0003-background-work-through-queues.md)) hands each job to
any free worker; a stream keeps events in order within partitions, and that order is what limits it: each
partition is read one event at a time, so the number of partitions caps how much work happens at once, and an
uneven key leaves one partition behind while the others keep up. Those are the lessons a learner needs.

## Decision

- **A `stream` component** with `partitions` (1 to 32, default 4). Servers, server groups and functions publish to
  it as they do to a queue: the event is added and the request is answered at once. Workers read from it.
- **Keys pick partitions.** An event's key is the data item its request concerns, and its partition is the item
  modulo the number of partitions, so the clients' popularity skew decides how even the partitions are. Events
  without a key take the partitions in turn.
- **One consumer group.** The workers connected to the stream share its partitions: partition `p` belongs to
  worker `p` modulo the number of workers. A partition hands its worker one event at a time, in order, and a
  worker reads at most as many partitions at once as it has cores. Workers beyond the partitions get none.
- **The log keeps every event.** Publishing never fails, and retention is not modeled. A failed event (such as a
  write the database refused) counts as a failed job and is not read again.
- **Metrics:** events published per second, unread events per partition and in all, and the age of the oldest
  unread event. Finished runs count the longest an event waited to be read as the job wait.
- **Price:** $15 a partition a month, an initial estimate; data stored and sent are not priced.

## Consequences

- The number of partitions is fixed for a run; changing it starts a new run, as changing shards does.
- Several consumer groups, offsets, replays and retention are not modeled; the case study on message logs covers
  them with questions.
