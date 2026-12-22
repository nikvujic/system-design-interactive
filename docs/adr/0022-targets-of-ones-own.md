# ADR 0022: Targets of one's own in the Sandbox

**Status:** Accepted

## Context

Problems check a design against targets, scenarios and several seeds, and explain a failure with a bottleneck.
The Sandbox had none of that: a learner could watch the numbers, but not ask whether a design of their own meets a
goal. Phase 5 lists a problem authoring UI; writing whole problems (stories, locks, hidden scenarios, guides) is
content work done in code, but setting goals for a design and checking it is the part a learner can use alone.

## Decision

- **A design can carry `targets`**, in the same format as a problem's: latency p99, error rate and monthly cost in
  the editor, any target metric in a file. The field is optional, so older designs and files are unchanged, and
  targets travel with an exported design.
- **The Sandbox's design overview sets them** (an empty field means no target) and offers **Check against
  targets**. The check builds a problem from the design: one scenario of a minute at the design's own traffic, with
  a 10-second warm-up, three seeds, nothing locked, and runs it like Check solution, in the same worker, with the
  same result sheet and bottleneck report. Such a problem is never marked solved.
- **The live tiles show the design's targets** in the Sandbox, as they show a problem's.

## Consequences

- A design file with targets is a small challenge another learner can import and check.
- Scenarios beyond the design's own traffic (spikes, outages) and hidden scenarios are still only for problems.
