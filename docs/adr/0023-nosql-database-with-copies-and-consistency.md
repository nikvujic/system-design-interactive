# ADR 0023: A NoSQL database with copies and a choice of consistency

**Status:** Accepted

## Context

Wave 4 lists a NoSQL key-value store. The `database` component is one primary with read replicas or shards: writes
to an item have one home, and losing it stops them. Stores such as Cassandra and DynamoDB make a different trade:
each item is on several equal machines, any of them can take its reads and writes, and the caller chooses how many
must answer. A learner should be able to see what that choice costs, what it protects against, and what it does not
fix, such as an item so popular that the machines holding it are overloaded.

## Decision

- **A component of its own,** `nosql_database`, not a mode of `database`. Replicas, zones, failover and
  shards do not apply to it, and its settings mean nothing to a relational database.
- **Machines and copies.** An item's key picks its first machine, with the hash shards use, and its other copies are
  on the next machines. Each machine has its own cores and connection limit.
- **Consistency** is `one`, `quorum` (more than half) or `all`, set separately for reads and writes. Writes go to
  every copy and are confirmed once enough have saved them. Reads ask only as many copies as they need, starting
  from a different one each time. A read refused by a machine asks another copy while there is one.
- **Staleness follows from versions.** A read is stale when none of the copies it asked had the latest write
  confirmed before the read began. Reads and writes that together involve more copies than there are cannot be
  stale, and the engine derives that from the versions instead of assuming it.
- **An outage or slow-down affects the first machine.** Operations with too few copies left fail at once. Writes the
  machine missed are kept and applied one after another when it returns, so it can serve old data while it catches
  up. A write an overloaded machine refuses is not kept, and that copy stays behind until the item's next write.
- **One database per caller,** of either kind, as before.
- **Price:** $60 a core a month for every machine, an initial estimate.

## Consequences

- The number of machines and copies is fixed for a run; changing it starts a new run. Moving data between machines
  is not modeled.
- Time between machines, zones for machines, read repair, conflicting writes, queries without the key and
  managed per-partition limits are not modeled. Under normal load copies save a write at nearly the same moment, so
  stale reads are rare until a machine is slow, overloaded or catching up.
- Results reuse the fields for a database's shards, so charts and checks that read the busiest shard also read the
  busiest machine.
