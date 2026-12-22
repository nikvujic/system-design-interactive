# ADR 0025: Problems made in the app and shared as files

**Status:** Accepted

## Context

A Sandbox design can carry targets and be checked against them ([ADR 0022](0022-targets-of-ones-own.md)), but it is not
a problem: it has no story, no separate starting point, nothing the solver must keep, and no traffic beyond its own.
Writing one meant editing `packages/content`. The app has no accounts or backend, so problems cannot be published to
a shared library.

## Decision

- **A form in the Sandbox builds a problem from two designs** taken from the canvas: the one learners start from and
  one that solves it. The rest is a short set of choices rather than the whole problem format: texts, difficulty, the
  common targets, which components stay as they are, and a check of one minute with an optional peak, extra traffic and
  failure. The form's content is kept on the device.
- **A problem must be proven before it leaves the form.** The test runs Check solution on both designs, in the same
  worker: the starting design must miss a target, and the solution must meet every target and break none of the
  problem's rules. Any change afterwards asks for a new test.
- **The users are always fixed**, since changing the traffic would solve anything. A component that fails during the
  check must stay in the design, though its settings stay free unless the author fixes them, so that removing it is not
  a way out.
- **The file is a problem in the existing format**, with no wrapper. Reading one validates it like any untrusted input
  and upgrades the designs inside it from older formats. Its id gets a prefix that the app's own problems do not
  have, so a file cannot replace one of them. A file opened where the other kind belongs says where to open it.
- **Own problems are kept in a store of their own**, which the workspace looks problems up in. Opening, phases, hints,
  drafts and results work as for any other problem. They are not counted in the Foundations total.

## Consequences

- Someone who opens a problem file can read its solution in it, as with any file that must be checked on the
  device.
- Adding a new version of a problem forgets the learner's design and progress for the old one, because its locks and
  starting design may differ.
- A problem in the list can be edited: the form is filled from the problem itself, so no second copy of the form's
  content has to be kept. This works only when the form would make exactly the same problem again. One written by hand
  with a guide, phases or more elaborate scenarios has no Edit button, since the form would lose those parts; such
  problems are still written in code. The same goes for a problem that offers every component, once the app has gained
  a new kind of component since: its list then looks like a hand-picked one, and guessing could change it.
