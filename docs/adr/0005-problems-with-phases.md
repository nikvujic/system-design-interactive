# ADR 0005: Problems with phases

**Status:** Accepted

## Context

Real systems grow in steps: what fixes launch day stops working when traffic grows, and the next fix builds on
the last. A single problem shows one step. A series of separate problems loses the thread, because each starts
from its own design instead of the one the learner built.

## Decision

- **A problem may have later phases.** Each phase has its own title, story, scenarios, targets, hints,
  reference solutions and guide, and `traffic`: new request rates for clients nodes. The problem's own fields are
  its first phase, named by `phaseTitle`.
- **A phase is a view of the problem.** `problemPhase(problem, i)` returns the problem as it stands in phase
  `i`, with the phase's fields in place of the first phase's and its traffic applied to the starting design.
  Everything that already reads a problem (rule checks, locks, Check solution, the brief, the guide) works per
  phase without knowing about phases. Locked traffic is compared with the phase's own rate.
- **The design carries over.** Passing a phase offers "Next phase", which applies the new traffic to the open
  design and moves the problem on, with a fresh undo history (undoing into the previous phase would bring back
  traffic the new phase's locks no longer allow). The design brought into a phase is that phase's starting
  design, so "Starting design" never throws away earlier phases' work. The phase and its starting design are
  saved with the other workspace state, "Start over from phase 1" resets them, and the problem counts as solved
  when its last phase passes.
- **Content tests check each phase.** Its reference solutions pass, and the previous phase's first reference
  solution, with the new traffic, keeps the rules but misses the new targets, so every phase asks for a change.

## Consequences

- One story can teach a sequence of fixes, such as scaling out, then caching, then sharding, on the learner's own
  design.
- A phase can change only traffic. Changing other things between phases (new locks, distant users) would need
  more fields; none is needed yet.
- Later phases carry more traffic, so their checks and tests take longer.
