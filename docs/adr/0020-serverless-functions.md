# ADR 0020: Serverless functions

**Status:** Accepted

## Context

Wave 4 of the component rollout lists serverless functions. They teach a different model from servers: capacity
that appears per request, a cold start when no instance is ready, a concurrency limit instead of a queue, and a
bill per request instead of per machine. Those trade-offs (cheap and effortless at low traffic, slower at the
start of a rise, expensive at high steady traffic, and many instances opening many database connections) are what
a learner needs to see.

## Decision

- **A `function` component** with a run time, `maxConcurrency` (default 1,000), `coldStartMs` (default 500),
  `keepWarmSeconds` (default 300) and `alwaysWarm` (provisioned concurrency, default 0). The defaults are initial
  estimates. Clients, load balancers, API gateways and CDNs can send to it; it can call one cache, database, queue
  and external service, as a server does.
- **One instance per request.** It is built as a server whose cores are its concurrency limit, with no queue: a
  request that finds every instance busy is refused at once (throttled). An instance stays with its request while
  it waits for the database, so a slow database means more instances, and more database connections.
- **Warm and cold instances.** An instance that finishes waits, warm, for `keepWarmSeconds`. A request takes an
  always-warm instance first, then the most recently used warm one; with none, it starts a new instance and waits
  `coldStartMs` first. Instances are interchangeable and have no memory size. A new keep-warm time applies to the
  instances idle at that moment too.
- **The random draws do not depend on cold starts.** The run time is drawn for every request, and a cold start
  only adds to it.
- **Billed by use.** The static price is the always-warm instances; a run adds $0.20 per million requests run
  and about $0.0000167 per second an instance is busy (an instance of about 1 GB), measured after the warm-up
  and kept up for a month, so the cold starts of a run's first requests do not count. These are
  initial estimates in the range of public prices. Throttled requests are not billed.

## Consequences

- A function cannot crash or be slowed yet, and queues cannot trigger functions; workers still take queued jobs.
- Cost checks of problems with functions count what the run used, as they do for server groups.
- At high steady traffic a function costs more than servers doing the same work, which the cost model shows.
