# ADR 0026: Shared runs in links

**Status:** Accepted

## Context

A run shows something a design file does not: what happened when a server crashed or the traffic tripled. Phase 5 lists
replays and embeds, such as a live simulation inside an article. The app has no backend to store them. The engine is
deterministic, and changes to a running simulation take effect at an exact simulated time.

## Decision

- **A shared run is a design, a seed and a list of timed changes** (`SharedRunSchema`): traffic, outages, slow-downs
  and settings. Playing it again makes the same changes at the same simulated microseconds, which gives the same
  numbers whatever the speed or the length of the steps. No results are stored.
- **The worker records**, since only it knows the simulated time a change took effect. Changes that change nothing are
  neither applied nor recorded. Changes to the design before the run begins become part of the design it starts
  from, and the run is built from that design when it starts, so a recording needs nothing else.
- **The link holds everything**, compressed, in the part of the address after `#`, which browsers do not send to the
  server. A link is untrusted input: it is validated like a file, and unpacking stops at 4 MB.
- **Links open a viewer, not the editor.** It cannot edit, ignores the open lesson or problem and writes nothing to the
  device until "Edit a copy" is pressed. Inside another page's frame it offers to open in a new tab instead, because
  browsers give framed pages separate storage.

## Consequences

- Links from an older version of the engine still open, but may play out differently after its behavior changes; the
  design and the changes are the same.
- Adding or removing components starts a new run, so a recording covers the time since the last such edit.
- A design with many components or a long session of dragging sliders makes a long link, which some chat apps cut
  short. The sheet says so.
- A link shares the design of a lesson or problem without its steps, targets or rules. A problem is shared as a file
  ([ADR 0025](0025-problems-made-in-the-app.md)).
