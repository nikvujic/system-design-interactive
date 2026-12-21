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
- **Passing a request on to another place adds the round trip to its latency.** A load balancer or gateway sending
  to a component elsewhere holds nothing while the request travels, so the trip is added to the request's
  travel rather than delaying it. A server cannot avoid the distance to its data by claiming the data's place while
  its traffic arrives somewhere else. Users with a timeout give up as soon as the added trip brings their wait to it.
- **A service's timeout counts the trip.** A server waiting for an external service in another place gives up
  after its timeout including the travel there and back; a timeout shorter than the trip itself still waits for the
  trip.
- **Calls within one place take no time**, unlike the 20 ms the table gives users within a place: components in one
  region sit in the same data center.
- **A component without a location is where what sends to it is.** Servers behind a load balancer in Europe are in
  Europe, and a cache used only by those servers is too. A component reached from two different places, such as a
  database shared by both regions, has no place unless it says so, and calls to it take no time. Users are not a
  place components run in, so a region's entry gets no place from them; but an entry that others also send to takes
  its place from them, and users connected straight to it then travel the round trip to that place. Databases, caches and external services
  gain a location setting for this; cards show each component's place, its own or the one it gets.

## Consequences

- Designs without locations are unchanged.
- Replication between regions (read replicas or a standby elsewhere) is not modeled: replicas are part of their
  database node and share its place. A replication lag that grows with distance remains later work.
- A CDN reaching its origin keeps its own model ([ADR 0004](0004-cdn-object-storage-and-network-round-trips.md)).
- Request traces show a call's travel as time the caller waits for it, and travel added where a request is passed
  on as part of the users' network time, without spans of their own.
