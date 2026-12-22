# ADR 0028: Workers that run on a schedule

**Status:** Accepted

## Context

The first question about a data pipeline is often whether to handle events as they come or to collect them and run a
batch job now and then. The answer depends on how old the results may be and on the price. Workers were always on and
paid for all month, so a design could show neither the saving of a batch nor what it costs in freshness.

## Decision

- **A worker can run on a schedule**, every `runEverySeconds`; 0, the default, keeps it always on. This is a setting of
  the worker rather than a component of its own, since the work, its source and what it calls stay the same.
- **A run takes `startupSeconds` to start**, then works through everything that had come by the moment its work began,
  and stops. Work that comes later, including a failed job due for another try, waits for the next run. A run that is
  due while another is still going is left out.
- **It is paid for from the start of a run to its end**, startup included, at the price per core of any worker. The
  average is taken over whole periods, from one due run to a later one, so where a measurement ends does not change the
  price. A run without a whole period has no cost to compare, so a target on cost is missed. Before a run its price is unknown and shown as $0 with an explanation, like that of a serverless function.
- **A planned wait is not a bottleneck.** A queue or stream read on a schedule counts as behind only when its work waits
  longer than two periods and a startup, which allows for one run left out after a busy stretch. A scheduled worker is
  never named for being busy, since a run is meant to use the cores it pays for. A check that fails because the period
  or the startup alone is longer than the allowed wait names the worker instead (`starts_rarely`). When the schedule
  would do and work still waits too long, the runs take too long, and the queue or stream is named.
- **Counts in windows come out during runs.** A worker that is off has not read what came since its last run, so a
  window that ended meanwhile is published by the next one.
- **Problems fix the startup time**, as they fix how long work takes. The schedule is the design's choice. Changing it
  starts the simulation over; cores and job time can change while it runs.

## Consequences

- The price of a schedule has two parts: the work, which does not depend on the period, and the startups, which grow as
  the period shrinks. Data grows older as the period grows, so the best period is the longest that is fresh enough.
- Each job takes as long in a batch as on its own. Real batches are often faster per item, because they write many rows
  at once, so the model understates what a batch saves.
- Real cloud prices may round the time of a run up, to a minute for example. This is not modeled.
- A scenario lasts at most an hour, so schedules are minutes long. A nightly batch follows the same rules on a longer
  scale.
