# ADR 0017: Weighted DNS routing

**Status:** Accepted

## Context

The DNS could send everyone to the first healthy region ([ADR 0011](0011-dns-failover.md)) or each user to the
nearest one ([ADR 0013](0013-locations-and-nearest-region-routing.md)). Neither fits regions of different sizes for
users without a location, and neither can move a share of users on purpose, as teams do when they open a region or
release something new to a few users first. DNS providers offer weighted records for both.

## Decision

- **A third routing, weighted, shares users out among the passing targets by weight.** Each lookup picks a target at
  random in proportion to its weight, from the DNS's own random stream, so over many users each target gets its share
  of the traffic. A target that fails its checks gets none, and its share goes to the others.
- **The weight is a setting of the region's entry (`dnsWeight`, default 1, 0 to 100),** on load balancers, servers,
  server groups and API gateways, beside their location. DNS providers attach the weight to each record, one per
  target, and the entry is what stands for the target on the canvas. Connections carry no settings, and giving them
  some would need an editor for connections; a list of weights on the DNS would depend on the order of its connections.
  The setting is shown on every entry and has an effect only behind a DNS with weighted routing.
- **A weight of 0 is a standby.** Targets with weight 0 get users only when no target with a weight passes, and then
  equally. With nothing passing, the DNS keeps answering with the first target, as with failover.
- **Changed weights reach users as their cached answers run out.** The DNS's answers over time hold the weights as
  well as which targets pass, so a new weight during a run spreads over the time to live, like a switch after failed
  checks.

## Consequences

- Designs without weighted routing draw nothing from the new random stream and behave as before.
- Weights can be changed during a run without starting it again.
- A weight shows on every region entry, also where it has no effect; its description says when it applies.
