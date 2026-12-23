# ADR 0029: Rows locked by the writes that change them

**Status:** Accepted

## Context

A database changes a row for one transaction at a time. When many orders lower the stock of one product, they wait for
each other, and each holds a connection meanwhile, so a sale can take down a shop whose database is nearly idle. Writes
took only a core, so the simulation showed plenty of room where a real database would refuse requests. A hot item that
is read a lot was already covered by caches and copies; one that is written a lot was not.

## Decision

- **Two settings of the database** rather than a component: `rowLockMs`, how long a write keeps its row after its own
  work, and `rowsPerItem`, over how many rows an item's writes are spread. With `rowLockMs` at 0, the default, nothing
  is locked and results are the same as before.
- **A write takes its row when it would start its work.** If the row is locked, it steps aside without a core and waits
  in line for that row, in order of arrival. Once given the row, it still needs a core.
- **It holds a connection the whole time**: while it waits for the row, works, and keeps the row afterwards. This is
  what lets one row stop requests that have nothing to do with it.
- **Reads do not wait**, as in databases that keep older versions of a row for readers.
- **The rows of an item are picked at random**, from a random stream of their own, so splitting an item does not change
  how long any query takes.
- **A check names the locked row** (`locked`) when, on average, at least one write waited for the same row and the
  database's cores were less than 90% busy. Many rows with a short line each do not count. It also comes before a full
  worker or function that calls this database, because those keep a core or an instance while their write waits.
- **Problems fix the lock time**, as they fix how long work takes. The number of rows is the design's choice.

## Consequences

- Cores, shards, replicas and connections do not help a hot row, which is what a learner should find out.
- More rows are never worse in the simulation. In reality the rows have to be added up to show the stock, and the last
  units are harder to find. The problem that uses this explains it, since it cannot be measured.
- One write changes one row. Transactions over several rows, and with them deadlocks, are left out.
- A lock ends before a synchronous copy confirms the write, while many real databases keep it until then, so a hot row
  with a synchronous copy looks faster than it would be.
- Changing either setting starts the simulation over, like changing the number of shards.
