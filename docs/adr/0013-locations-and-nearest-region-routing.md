# ADR 0013: Locations and routing to the nearest region

**Status:** Accepted

## Context

DNS failover ([ADR 0011](0011-dns-failover.md)) sends everyone to one region at a time. A common reason to run in
several regions is latency rather than failover: users far from the only region pay a long round trip on every
request, which no amount of servers removes. Showing that needs two things the simulation did not have: a distance
between users and each region, and a DNS that picks a region per user.

## Decision

- **Places, not distances per connection.** Users (clients) and the components a DNS can send to (load balancer,
  server, server group, API gateway) get an optional `location`: North America, Europe or Asia, or not set. A fixed
  table gives the round trip between two places: 20 ms within one, 90 ms between North America and Europe, 150 ms
  between North America and Asia, and 170 ms between Europe and Asia. These are initial estimates of typical figures
  between large cities, not measurements. A per-pair setting would be more flexible, but places are what a learner
  reasons about ("the users are in Europe, the servers in North America"), and forms generated from the schema have
  no good way to edit a table per connection.
- **The table replaces the users' own round trip only when both places are known.** When the users or what they
  reach has no location, the users' `networkRoundTripMs` applies as before, so existing designs are unchanged.
  A CDN in front keeps its own behavior.
- **A routing setting on the DNS.** `failover` (the default) is the behavior of ADR 0011. `nearest` sends each user to
  the passing target closest to them; targets without a location come after located ones, and with none passing it
  picks the closest of all. The time-to-live model is kept: a user's cached answer is the one for the moment they
  last looked the name up, so after a target fails, its users move as their answers run out.
- **The route is picked before sending.** Users ask the DNS where a request goes before it leaves, so the request
  carries its full travel time from the start and a client timeout counts it.

## Consequences

- A design without locations draws the same random numbers and gives the same results as before.
- Locations and routing are part of a design's structure: changing them restarts a live run.
- Lookups still add no latency, and weighted routing and distance between regions themselves (for replication or
  calls between regions) are not modeled.
