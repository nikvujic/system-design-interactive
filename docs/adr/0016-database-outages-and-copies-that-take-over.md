# ADR 0016: Database outages and copies that take over

**Status:** Accepted

## Context

Servers and external services could go down, but databases could not, so a region outage was only the crash of
its servers ([ADR 0011](0011-dns-failover.md)). Copies of a database in other regions
([ADR 0015](0015-copies-of-a-database-in-other-regions.md)) raise the question a database outage answers: what
happens to the data, and can the copy replace the database it copies? The cost of asynchronous copying, writes lost
in a disaster (the RPO), could be described but not seen.

## Decision

- **A database without shards can go down,** in a scenario's outage or by hand in a live run, like a server. The
  whole node goes down: the primary and its read replicas. Queries inside it fail, queries sent to it fail until it
  is back, and writes still waiting for a synchronous copy's confirmation fail at once. Sharded databases do not
  fail yet, since one shard failing alone is a different question.
- **Changes are not lost to an outage unless a copy takes over.** While the source is down, changes on their way
  to a copy wait, as if still in its log, and go on once it is back. A copy that is down gets the changes it missed,
  including those lost inside it, once it is back. Either way the copy only falls further behind. While a
  synchronous copy is down, its source's writes wait for its confirmation until it is back, or until their callers
  give up, as calls to an external service that is down do. That is how synchronous replication behaves without a
  fallback to asynchronous copying, and why it ties the source's writes to the copy's region.
- **A copy can take over** after its source has been down for a set time (`takeOverAfterSeconds` on the copy; 0
  never). From then until the end of the run the copy is the database: it saves writes itself, and every call to
  the old source goes to the copy instead, with the round trip from the caller's place to the copy's. The call is
  still drawn and counted on the caller's connection to the old source, as an address that now leads elsewhere.
  The old source, when back, gets no more traffic; switching back is not modeled.
- **Taking over drops the changes that had not reached the copy.** Those of writes already confirmed to clients
  are counted as lost writes. Writes that waited for a synchronous copy had not been confirmed when the source
  went down (they failed), so a synchronous copy loses none.
- **A database whose copy can take over has no other copies.** With several copies, the others would have to start
  copying the new database, which is not modeled.

## Consequences

- Designs and scenarios without database outages behave as before.
- The time before a takeover is the RTO users see, and the lost writes are the RPO, in the same run.
- A copy takes over only if it is up at that moment. A takeover planned during an outage is not made if the source
  came back meanwhile.
- Split brain, where the old source keeps taking writes after the copy takes over, cannot happen in the model,
  because every call goes to the copy from that moment. The lesson explains it as the reason real systems wait.
