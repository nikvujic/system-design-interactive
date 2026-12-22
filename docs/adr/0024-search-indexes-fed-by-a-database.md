# ADR 0024: Search indexes fed by a database

**Status:** Accepted

## Context

Wave 5 lists a search index. Searching by words is a different kind of read: a database without a suitable index
reads through many rows for each search, while an inverted index on machines of its own answers quickly but holds a
second copy of the data that follows the first. A learner should see both sides, the load it takes off the database
and the lag it brings.

## Decision

- **Searches are part of the traffic.** Clients have a `searchShare`, the share of their reads that search by words.
  It is 0 by default and draws no random numbers then, so existing designs give the same results.
- **Without an index the database answers,** taking its `searchTime` for each search. A NoSQL or sharded database
  finds items only by key, so a design with searches there is not valid until it has an index.
- **A `search_index` component** with shards and copies of each shard. A search asks one copy of every shard at once
  and waits for the slowest. Each shard does a tenth of a full search plus its share of the rest, an initial estimate,
  so splitting makes searches faster at the price of more work in all.
- **The database feeds it.** A connection from a database to the index passes on each write once it is confirmed,
  after half the round trip when they are in different places. Every copy of the item's shard works it in as
  background work: never refused, waiting in the same queue as searches. More shards split the changes; more
  copies only add searches.
- **Search lag** is the time from a write being confirmed until every copy has worked it in. It is shown live as the age
  of the oldest change still missing and can be a target, checked against the longest any change took.
- **Price:** $60 a core a month for every machine, the same as a managed database, an initial estimate.

## Consequences

- An index is fed by one database, and a database feeds one index. A database that is a copy, or whose copy can take
  over from it, cannot feed one yet.
- Real indexes make changes visible in batches, often once a second. That fixed delay is not modeled, because shortening
  it would appear to cost nothing; the lag shown comes only from work waiting.
- Outages of the index, rebuilding it, ranking, and feeding it through a stream are not modeled. The post search case
  study covers some of them with questions.
