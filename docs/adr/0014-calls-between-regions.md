# ADR 0014: Calls between regions

**Status:** Accepted

## Context

With locations ([ADR 0013](0013-locations-and-nearest-region-routing.md)), users travel to the region that serves
them, but everything inside a design still talked across zero distance. A region of servers that queries a database
on another continent therefore looked as fast as one next to it, so the simulation could not show a common mistake
in multi-region designs: moving the servers near the users and leaving the data behind.

## Decision

- **A call to another place waits for the round trip between the two places.** This covers every call a server or
  worker makes: to a database, a cache, a queue or an external service. The call arrives after half the round trip and
  its answer comes back after the other half, using the same table of round trips as the users' travel. The caller
  keeps the request open meanwhile, so far calls take up a server's requests in progress, as they do in a real
  service.
- **Calls within one place take no time**, unlike the 20 ms the table gives users within a place: components in one
  region sit in the same data center.
- **A component without a location is where what sends to it is.** Servers behind a load balancer in Europe are in
  Europe, and a cache used only by those servers is too. A component reached from two different places, such as a
  database shared by both regions, has no place unless it says so, and calls to it take no time. Users are not a
  place components run in, so a region's entry gets no place from them. Databases, caches and external services
  gain a location setting for this; cards show each component's place, its own or the one it gets.

## Consequences

- Designs without locations are unchanged.
- Replication between regions (read replicas or a standby elsewhere) is not modeled: replicas are part of their
  database node and share its place. A replication lag that grows with distance remains later work.
- Only calls are delayed. A load balancer passing requests to servers in another place, or a CDN reaching its
  origin, does not add distance beyond what the users' own trip already covers.
