# ADR 0010: Server groups that scale with their load

**Status:** Accepted

## Context

Autoscaling is a standard answer to changing traffic, and the lesson that comes with it is its lag: a new server
needs a minute or more before it helps, so a group that reacts to a spike only once it has arrived serves errors in
the meantime. A design could only add servers by hand, during a run or before it, so the lag could not be shown.

## Decision

- **A new component, the server group** (`server_group`), rather than settings on a server. A server stays one
  machine with one card; a group is a different thing on the canvas, with a count that changes.
- **Target tracking on busy cores.** Every 10 seconds the group takes the cores busy on average since the last check
  and works out how many servers would carry them at the target share, rounded up and kept between the fewest and
  the most. This is the policy most cloud providers recommend first. It is driven by busy cores rather than by the
  current server count times utilization, so servers that joined at the moment of a check do not count twice.
- **Out quickly, in slowly.** Missing servers are all started at once; at most one is stopped per check, and none
  while others are starting. Real groups add a cooldown for the same reason: stopping too eagerly makes the count
  swing back and forth.
- **A start-up time, during which a server is paid for but takes no requests.** This is the lag the component exists
  to teach. A stopped server finishes its requests before it goes.
- **A group saturated at 100% can only see 100%.** It cannot tell how far over capacity it is, so growing from an
  overload takes several checks and start-ups. This matches real target tracking, and is why groups are sized with
  room and scaled on a schedule before a known peak.
- **The group balances its own servers, in turn.** A load balancer in front of it is allowed but not needed.
- **Cost:** the static cost counts the fewest servers. A finished run reports the average number paid for, so a
  problem can compare a group with fixed servers.

## Consequences

- A `Server` built during a run counts its time from that moment, so a group's late servers report correct
  utilization.
- Groups do not crash and have no limit on requests in progress; both can be added when a problem needs them.
- Lessons and problems can now show scaling lag, and the cost difference between sizing for the peak and scaling.
