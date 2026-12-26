# ADR 0030: Charges for traffic, shown beside the price of the machines

**Status:** Accepted

## Context

The monthly cost of a design counts its machines. On a real bill, data sent to users and fees per request or per gigabyte
are often larger, and they are what a CDN, smaller pictures or a batch of messages change. Leaving them out teaches that
servers are where the money goes. The engine does not know how large an answer is, though, and every problem limits the
cost of the machines, so adding assumed charges to that number would change what counts as a solution.

## Decision

- **A second number, not a larger first one.** `trafficCharges` in `packages/engine/src/traffic-cost.ts` takes the traffic
  measured on each connection and an average size of an answer, and returns what a month of it would add: data sent to
  users, what a CDN sends, data through load balancers, and requests to API gateways, queues and object storage.
  `monthlyCost`, the cost tile and the targets stay as they were.
- **The size of an answer is chosen where the estimate is shown**, from four sizes, and is not part of the design. It
  has no effect on the simulation, so a setting on the clients would suggest one that is not there.
- **Prices fall in steps** with the amount, as they do in reality, and refused requests send no data.
- **The amounts are rounded to two digits**, since the size is assumed and the traffic of a moment stands for a month.

## Consequences

- The overview of a running design answers "what would this traffic cost?" for any design, also within a problem.
- Peaks and nights are not taken into account: a run at the evening peak shows what a month of evenings would cost.
- Stored data, backups, logs, and data between zones and regions are not priced. The lesson on costs covers them.
- Serverless functions already have their price per request in the cost of the design, so they are not listed again. The
  overview shows that cost at what the running simulation uses, as the cost tile does.
