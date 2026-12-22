# ADR 0011: DNS failover between regions

**Status:** Accepted

## Context

Surviving the loss of a whole region is a standard interview question, and the regions lesson could only answer it
with questions. The answer has two parts that a simulation can show: something has to notice that the region is
gone and send users elsewhere, and users do not all move at once, because their devices keep the old DNS answer for
its time to live (TTL).

## Decision

- **A DNS component with failover routing.** Users connect to it and it connects to each region's entry, in order of
  preference. It sends everyone to the first target that passes its health checks.
- **A region is drawn, not declared.** A region is its own load balancer and servers behind the DNS; a region outage
  is a scenario that crashes all of its servers at once ([ADR 0009](0009-server-crashes-and-health-checks.md)). This
  needs no new kind of event or grouping, and the outage can be partial.
- **Health through the region.** A target passes when some server behind it is up and, behind a load balancer, in
  rotation, as a check sent through the load balancer to a health endpoint would find.
- **Cached answers run out evenly over the TTL.** Each user holds the answer the DNS gave when they last looked the
  name up, and those lookups are spread evenly over the last TTL. After one switch, the share still sent to the old
  target therefore falls in a straight line from all to none over the TTL; after a quick switch back, users who never
  moved go back at once. Real caches expire at random moments within the TTL, and some resolvers keep answers longer
  than they should; an even spread is the simplest model that shows why the TTL matters.
- **No lookup latency and no distance between regions.** Both matter for latency-based routing, which is not modeled
  yet; failover can be taught without them.

## Consequences

- The DNS draws from its own random stream only while old answers are cached, so designs without a switch give the
  same results as before.
- Routing by distance and by weight are separate decisions ([ADR 0013](0013-locations-and-nearest-region-routing.md),
  [ADR 0017](0017-weighted-dns-routing.md)).
