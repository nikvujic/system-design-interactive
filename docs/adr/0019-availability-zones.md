# ADR 0019: Availability zones as a label with a zone outage

**Status:** Accepted

## Context

The roadmap's wave 3 lists regions and availability zones. Regions are built as locations with distances
between them ([ADR 0013](0013-locations-and-nearest-region-routing.md)). A zone is a separate data center within a
region: close enough (a millisecond or two) that its distance hardly matters, but a failure domain of its own. What
a learner needs to see is that copies in one zone fail together, and copies spread over zones do not.

## Decision

- **Servers have a `zone`:** none, a, b or c, default none. Every server runs in some zone, so none means not
  chosen, and such a server runs in zone a, as providers place it by default; a zone outage of zone a takes it
  down too. It changes nothing in the simulation by itself, so it
  can change during a run, and distances between zones are not modeled.
- **A zone outage crashes every server in the zone.** The inspector of a server in a zone offers Take zone *x*
  down, which crashes each server with the same zone in the same region, using the crashes that already exist
  ([ADR 0009](0009-server-crashes-and-health-checks.md)). The region is a server's place, which it usually takes
  from its load balancer (`nodePlaces`); servers without a place share one unnamed region, as everything without a
  location is in the same place. The zone counts as down when all its servers are, and bringing it back
  brings back every server in it at that moment, including one crashed on its own before. Scenarios have `zoneOutages` (a zone, a location, a start and a length), which a run turns
  into crashes of the servers in that zone and place as the design has them, so moving a server to another zone
  takes it out of the outage. A scenario must place a zone outage where some server of the design runs; a server
  covered by several outages at once, such as its own and its zone's, comes back when the last one ends.
- **Only servers have a zone for now.** Databases, caches and other components keep running in a zone outage.

## Consequences

- A zone is a label the learner sets, not a place the simulation knows. That keeps the model small, at the price of
  databases and server groups that cannot be placed in a zone yet.
- The lesson on crashes shows two servers in one zone failing together and the same servers spread over two zones.
