# ADR 0031: A limit on the job wait for some users alone

**Status:** Accepted

## Context

A target on the job wait (`jobWaitMs`) took the longest wait of any job in the design. Some problems hinge on jobs that
matter differently: a sign-in code must go out within seconds, while a campaign to all customers may take minutes. One
limit for both either lets the codes wait as long as the campaign, or demands of the campaign what only the codes need.

## Decision

- **A target may name a clients node** (`clients`, only with `jobWaitMs`), and then counts only the jobs that the requests
  of that node caused. A problem sets such a target next to one for all jobs.
- **By the users, not by the queue.** The learner decides which queues exist and what goes into each, so a limit on a
  named queue would give the solution away, and could be met by moving the jobs elsewhere.
- **Each job carries the clients node it came from.** The queue keeps the longest wait for each, and looks through the
  jobs still waiting once, when the run ends.

## Consequences

- Runs report `longestJobWaitMsOf`, by clients node, beside `longestJobWaitMs`.
- During a practice run the metric tile still shows the oldest job of all; each queue's card shows its own.
- A clients node none of whose requests caused a job has nothing to measure, which counts as missed, as elsewhere.
