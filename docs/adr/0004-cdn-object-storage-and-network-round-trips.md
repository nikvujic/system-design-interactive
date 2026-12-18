# ADR 0004: CDN, object storage and network round trips

**Status:** Accepted

## Context

A CDN and object storage are wave 2 components ([Component catalog §3.10](../03-component-catalog.md)) that
designs could only draw as planned components. They are among the most common parts of a real architecture,
and learners asked to see them work. A CDN's main benefit is distance: users reach an edge location nearby
instead of a data center far away. The engine had no network model at all, so every request reached its first
server instantly, and a CDN would only have offloaded the origin while making hits slower than a direct
request. The full network model in [Simulation engine §2.6](../02-simulation-engine.md) (latency from region
placement, bandwidth, jitter) is a larger piece of work that depends on regions.

## Decision

- **One round trip per clients node.** Clients gain `networkRoundTripMs` (default 0): the time a request
  spends travelling from the users to the data center and back. It is added to the latency the client sees.
  The default keeps every existing design, problem and golden scenario unchanged.
- **Travel adds latency, not delay.** A request's travel time is recorded on it and added when its latency is
  measured; the request still reaches the first node at its send time. Since a round trip is a constant per
  request, this shifts no load in time and needs no extra events. Retries carry the travel of earlier tries.
- **A CDN is an LRU cache at the edge.** It reuses the cache's `LruCache` with a size and a time to live. A
  request costs the CDN's own `edgeRoundTripMs` instead of the users' trip. A file the edge holds is answered
  there; anything else travels on to the CDN's one origin (a load balancer, a server or object storage), which
  adds the users' round trip, and a successful answer is kept. Writes always go to the origin.
- **Cacheable by file, not by request.** `cacheableShare` decides which data items are the same for every
  user, by a hash of the item, so popular and unpopular files are equally likely to be cacheable and a file is
  either always cacheable or never.
- **The edge has no capacity limit and does no work.** Real CDNs absorb very high traffic; their limits and
  per-gigabyte pricing are left out. Invalidation is not modeled either: a change at the origin is not
  pushed to the edge, and stale files are not counted yet.
- **Object storage never queues.** It is a server with a million cores and no waiting room: each request takes
  its time to first byte, however many arrive. Request rate limits and egress pricing are left out.

## Consequences

- Lessons and problems can teach serving files from the edge, the cost of distance, hit rate at the edge and
  time to live, with the same LRU behavior validated for caches (a validation case checks the edge against
  Che's approximation).
- Latency now has a part no node's load explains. The live tiles and charts include it, and node cards show
  each clients node's round trip.
- When regions arrive, `networkRoundTripMs` becomes the trip between the users' region and the data center's,
  derived from placement instead of typed in. The travel field on requests stays the place to add it up.
- Costs are flat placeholder prices (initial estimates); a CDN's real bill is mostly data delivered, which the
  machines-only cost model does not show.
