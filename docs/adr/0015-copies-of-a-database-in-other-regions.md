# ADR 0015: Copies of a database in other regions

**Status:** Accepted

## Context

Read replicas are part of their database node, so they share its place. With places and distance between them
([ADR 0013](0013-locations-and-nearest-region-routing.md), [ADR 0014](0014-calls-between-regions.md)), the
simulation could show servers far from their data but not the usual remedy and its costs: a copy of the database
in the other region, which falls behind by at least the travel time, and synchronous copying, which makes writes
wait for that travel.

## Decision

- **A copy is a database node of its own, connected from the database it copies.** A database may connect to
  another database, which then copies it. The copy can be in another place, is used by the servers there like any
  database, and is priced like one. Drawing it keeps a region recognizable as its own components, as with DNS
  failover. A copy has one source, and cannot have read replicas, shards or copies of its own yet; a sharded
  database cannot have copies.
- **Reads are answered by the copy; writes are passed on.** A write sent to a copy travels to the database it
  copies, is saved there, and its answer travels back. The copy takes no writes of its own, which keeps one place
  that owns the data and leaves conflicts between regions out of the model.
- **Changes travel to the copy.** When the source saves a write it sends the change to each copy, which receives it
  after half the round trip between their places and applies it like a write. Staleness uses the same version
  numbers as read replicas, shared between the source, its replicas and its copies, so a read on the copy is stale
  while a newer version has been saved at the source. The copy's lag counts from the save, so it includes the
  travel.
- **A setting on the copy chooses asynchronous or synchronous copying.** With synchronous copying, the source
  answers a write only after the copy has applied it and its confirmation has travelled back, so every write pays
  the round trip, including writes from the source's own region. A copy's reads can still be stale in the moments
  between the source saving a write and the copy applying it; what synchronous copying guarantees is that no
  confirmed write exists only at the source.

## Consequences

- Designs without database-to-database connections are unchanged.
- Writes accepted in several regions are not modeled. A copy taking over when its source fails was added later
  ([ADR 0016](0016-database-outages-and-copies-that-take-over.md)).
- The copy's place is its own location or comes from the servers that use it, never from the database it copies.
