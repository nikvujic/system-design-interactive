# 3. Component Catalog

Every block a user can place, what it's configured with, how it behaves in the simulation, and
**realistic default numbers**.

> **On numbers:** defaults are initial estimates, not vendor specifications. Before release, document each
> default's source and assumptions in a `calibration.md` file and review values for consistency.

Components are introduced progressively: problem 1 only unlocks `Clients`, `Server` and `Load Balancer`.
The full palette is only available in Sandbox and later problems.

---

## 3.1 Common properties (all components)

| Property | Notes |
|---|---|
| `name` | User label |
| `region` / `az` | Placement: drives link latency and failure domains |
| `tier` | Size preset (S/M/L/XL): sets capacity and cost together, so users can't max one without paying for it |
| `replicas` | For components that support horizontal scaling (rendered as a stacked node with ×N badge) |
| `cost` | Derived from tier × replicas × hours, plus data transfer. Shown live. |

**Tiers instead of raw numbers:** users choose `Server: Medium (4 vCPU, 8 GB, $X/mo)` rather than typing
`cpu: 4`. That's realistic (cloud instance types work this way) and keeps cost coupled to capacity.
Sandbox allows a "Custom" tier for experiments.

---

## 3.2 Traffic sources

### Clients / Users
| Config | Default | Notes |
|---|---|---|
| Traffic pattern | Poisson | See engine §2.9 |
| RPS (or concurrent users for closed-loop) | 100 | |
| Operation mix | 1 op | read/write ratio etc. |
| Geographic distribution | 100% one region | e.g. 50% NA, 30% EU, 20% APAC. Drives CDN/multi-region problems. |
| Timeout | 10 s | Client-side |
| Retry policy | none | Configurable: count, backoff, jitter |

Timeout: `timeoutMs` (0 to 60,000 ms, default 0, meaning wait for ever) is how long a user's app waits for each
try. A try that takes longer counts as failed at that moment and is retried if the clients retry; the servers do
not know and finish the work anyway, so timed-out requests still load them, and a timeout with retries can
multiply the load on a slow system. The time includes network travel. Live runs report the tries given up on
per second on the clients node.

Network round trip: `networkRoundTripMs` (0 to 1,000 ms, default 0) is the time a request spends travelling
from the users to the data center and back. It is added to every request's latency without delaying its
arrival, so it adds no load ([ADR 0004](adr/0004-cdn-object-storage-and-network-round-trips.md)). With a CDN in
front, the edge's own shorter round trip replaces it for requests answered at the edge.

Location: `location` (North America, Europe, Asia, or not set) says where the users are. When what they connect to,
or the region a DNS sends them to, has a location too, their round trip is the one between the two places instead
of `networkRoundTripMs`: 20 ms within one place, 90 ms between North America and Europe, 150 ms between North
America and Asia and 170 ms between Europe and Asia, initial estimates
([ADR 0013](adr/0013-locations-and-nearest-region-routing.md)). Load balancers, servers, server groups, API
gateways, databases, caches and external services have the same setting, for where they run. A component without
one is where what sends to it is, so servers behind a load balancer in Europe are in Europe; one reached from two
different places has no place. A call from a server or worker to a component in another place waits for the round
trip between them, holding the request open, and counts it towards its timeout for an external service; a load
balancer or gateway passing a request to another place adds the round trip to its latency; within one place nothing
is added
([ADR 0014](adr/0014-calls-between-regions.md)).

**Implemented so far:** Poisson traffic at a set rate, the number of different data items requested (default
100,000), their popularity skew (default 1) and the share of requests that write (default 0.1). These defaults
are initial estimates.

Retries: `retries` (0 to 5, default 0) is how many more times a client sends a request that was rejected,
`retryDelayMs` (default 100) the wait before the first retry, and `retryBackoff` how later waits grow:
`fixed` (always the delay), `exponential` (doubling each time) or `exponential_with_jitter` (a random wait
from zero up to the doubled one, known as full jitter). A retry is a new try of the same request: it goes
through the whole design again and adds load, its latency is counted from the first try, and only the last
try decides whether the request failed. Rejected tries are retried, and with a timeout (below), so are tries that
take too long. Live runs report the failed tries sent again per second on the clients node.

Output metric that matters most: **client-observed latency and success rate**. This is "what the user feels".

---

## 3.3 Edge & networking

### DNS (simple)
Routes users to a region (latency-based, geo, or weighted). Adds ~one-time resolution latency (cached). Mostly relevant for multi-region and failover problems.

**Implemented so far** (`dns`, [ADR 0011](adr/0011-dns-failover.md)): failover routing. Users connect to it, and it
connects to the entry of each region (a load balancer, a server, a server group or an API gateway), in order of
preference. It sends everyone to the first target that passes its health checks (`healthCheckIntervalMs`, default
10 s; `unhealthyAfter`, default 3). A target passes when some server behind it is up and, behind a load balancer, in
rotation; server groups always pass. With none passing it keeps the first. Each user holds the answer given when they
last looked the name up, and those lookups are spread evenly over the time to live (`ttlSeconds`, default 300): after
a switch, the share still sent to the old target falls from all to none over that time, and after a quick switch
back, users who never moved go back at once. Lookups add no latency, and regions add no network
distance between them. Live metrics: the current answer.

With `routing` set to nearest ([ADR 0013](adr/0013-locations-and-nearest-region-routing.md)), it sends each user to
the passing target closest to them, by the location of the users and of each target (§3.2); targets without a
location come after located ones. A region that fails its checks loses its users to the next closest, as their
answers run out.

With `routing` set to weighted ([ADR 0017](adr/0017-weighted-dns-routing.md)), it shares users out among the passing
targets in proportion to each target's `dnsWeight` (a setting of load balancers, servers, server groups and API
gateways; default 1). A failing target's share goes to the others, and targets with weight 0 are standbys, used only
when no target with a weight passes. Weights can change during a run and reach users as their answers run out. Live
metrics: each passing target's share.

### CDN
| Config | Default |
|---|---|
| Cacheable fraction of responses | per op |
| Edge cache size | per tier |
| TTL | 1 h |
| Edge latency to user | 5-20 ms |

Behavior: hit → served at edge (fast, cheap); miss → forwarded to origin. Teaches static asset offloading and egress cost savings.

**Implemented so far** ([ADR 0004](adr/0004-cdn-object-storage-and-network-round-trips.md)): clients connect to
a CDN, and a CDN to exactly one origin (a load balancer, a server or object storage). Settings: the users'
round trip to the nearest edge (`edgeRoundTripMs`, starting at 15 ms), the share of data items that are the same
for every user and may be kept (`cacheableShare`, starting at 0.8, decided per item), the edge's size in items
(starting at 10,000) and the time to live (starting at 1 hour; 0 keeps items until the room is needed). The edge
is an LRU cache like the cache component. A request costs the edge round trip; a hit is answered there, and a
miss travels on to the origin, adding the users' own round trip, and its answer is kept. Writes always go to the
origin. The edge has no capacity limit, and changes at the origin are not pushed to it. Live metrics: requests
answered at the edge per second, hit rate (the share of all its requests answered at the edge, writes and files it
may not keep included) and files kept. These starting values are initial estimates.

### Load Balancer
| Config | Default | Options |
|---|---|---|
| Layer | L7 | L4 / L7 (L7 adds ~0.5-1 ms but enables path routing) |
| Algorithm | Round robin | Round robin, least connections, random, **power of two choices**, consistent hash (sticky) |
| Health check interval / threshold | off / 2 failures | Determines how long a dead backend keeps getting traffic |
| Outlier detection: errors in a row / time out | off / 10 s | Takes out a backend that is up but failing |
| Capacity | very high (tier-dependent) | LBs rarely bottleneck, but they can |

Teaching note: least-connections vs round robin matters a lot when backends are **heterogeneous** or
service time variance is high. That deserves its own problem.

**Implemented so far:** round robin and least connections, with no capacity limit and no added latency.
Least connections sends each request to the target with the fewest requests in progress from this load
balancer, counting a request until it finishes anywhere further along, including time a server spends
waiting for a database. Ties go to targets in turn. Each load balancer only counts its own requests.
Least connections does not take a target's size into account: with a 2-core and a 6-core server it keeps
the small one busier than the large one, though far less than round robin does. Weighted variants are not
modeled.

Health checks (`healthCheckIntervalMs`, default 0 for none, and `unhealthyAfter`, default 2) find crashed servers.
Every interval the load balancer checks each target, starting one interval into the run. A server that fails
`unhealthyAfter` checks in a row gets no more requests; one passed check puts it back. A load balancer behind this
one always passes. With every target out of rotation, the load balancer refuses requests itself, as a real one
answering 503 does. Without health checks a crashed server keeps its turn, and least connections even sends it more
than its share, because it fails requests at once and so never has any in progress. Checks cost no capacity and
are not shown as traffic. Live metrics: the targets out of rotation, and requests refused per second
([ADR 0009](adr/0009-server-crashes-and-health-checks.md)).

Outlier detection (`ejectAfterErrors`, default 0 for off, and `ejectForSeconds`, default 10) watches the answers
to the requests the load balancer sends. A target that answers `ejectAfterErrors` of them in a row with an error is
out of rotation for `ejectForSeconds`, then gets its share again. It needs no health checks and also catches a
server that is up but failing, such as a slowed one whose queue is full. Errors take a target out only while
fewer than half are out of rotation, for errors or failed checks, so a lone target is never taken out ([ADR 0018](adr/0018-outlier-detection.md)).

### API Gateway
LB plus **rate limiting** (token bucket per client / global), auth cost (CPU per request), request routing by operation.

**Implemented so far:** clients or a CDN connect to an API gateway, and it connects to one or more load balancers
or servers, which it sends requests to in turn. A global token bucket enforces `rateLimitPerSecond` (0: no
limit) with room for a `burst` of requests after a quiet spell; a request over the limit is refused at once and
fails at the client, which may retry it. `overheadMs` is the gateway's own time per request (checking the
caller, routing), added to latency without a capacity limit, since gateways scale out. Per-client limits and
routing by operation are not modeled yet. Live metrics: requests passed on and refused per second; the card's
bar shows how close the traffic it passes is to the limit.

---

## 3.4 Compute

### Server (App Server)
| Config | Default (Medium tier) | Notes |
|---|---|---|
| vCPU | 4 | |
| Memory | 8 GB | |
| Concurrency model | thread pool (200) | or async/event loop |
| Accept queue size | 100 | Beyond → 503 |
| Per-request memory | 2 MB | |
| Handlers | from preset | See engine §2.4 |
| Boot time | 90 s | Matters for autoscaling and recovery |
| Outbound call policy | timeout 1 s, no retry | Timeouts, retries, circuit breaker |

Realistic throughput intuition: a typical CRUD API endpoint needs ~2-10 ms CPU per request, so ~400-2,000 RPS per 4 vCPU box.

**Implemented so far:** cores (default 4), queue size (default 100), service time (default median 2 ms, p99 8 ms) and
a limit on requests in progress (`maxInProgress`, default 0 for none). A request gives its core back while it waits
for a cache, database or external service, but still counts as in progress, as a thread or connection held open
does. At the limit, new requests wait in the queue even with idle cores. The inspector offers the limit on servers
that call something ([ADR 0006](adr/0006-external-services-and-requests-in-progress.md)). A server can call one
database, one cache, one queue and one external service. A server can crash, in a scenario's outage or with the
Crash it button in the inspector: the requests inside it are lost and it refuses new ones until it is back. Boot
time is not modeled; a server is back the moment its outage ends. A server can also be slowed, in a scenario or
with the Slow it down button (ten times as long for each request): it keeps answering, so health checks pass,
which is how a slow server differs from a crashed one ([ADR 0012](adr/0012-slow-downs.md)). Outlier detection on
its load balancer can still take it out once its full queue turns requests away
([ADR 0018](adr/0018-outlier-detection.md)). A server can be placed in an availability zone (`zone`, none or a to
c), which changes nothing by itself; Take zone *x* down in its inspector crashes every server in that zone of the
same region (its place, usually taken from its load balancer), and a scenario's `zoneOutages` do the same in checks ([ADR 0019](adr/0019-availability-zones.md)).

### Server Group (Auto Scaling Group)
A server with `replicas` plus scaling policy: target CPU %, min/max instances, cooldown, boot time. Teaches scaling lag.

**Implemented so far** (`server_group`, [ADR 0010](adr/0010-server-groups-that-scale.md)): identical servers, each
with the server's cores, queue size and service time, plus the fewest and most servers (defaults 2 and 10), a target
share of busy cores (default 0.6) and a start-up time (default 90 s). Requests take turns among the running servers.
Every 10 s the group takes the cores that were busy on average since the last check and works out how many servers
would carry them at the target, rounded up and kept between the fewest and the most. It starts the missing servers,
which take requests once their start-up time has passed, and counts those already starting. When fewer would do and
none is starting, it stops one, the newest: it takes no more requests and is paid for until its last request is
finished. A group can call what a server can call (one database, cache, queue and external service), and sits behind
a load balancer, a CDN or an API gateway, or takes the users' requests itself. The static cost counts the fewest
servers; a finished run reports the servers paid for on average (starting ones included) and the most at once. Live
metrics: running and starting servers, and the group's load. A group cannot crash, and its servers have no limit on
requests in progress yet.

### Serverless Function
Per-invocation billing, near-unlimited concurrency, **cold starts** (100 ms-1 s+), concurrency limits. Good contrast problem against servers.

| Config | Default | Notes |
|---|---|---|
| Run time | median 20 ms, p99 80 ms | The work on a warm instance |
| Most at once (`maxConcurrency`) | 1,000 instances | Beyond it, requests are refused (throttled), not queued |
| Cold start (`coldStartMs`) | 500 ms | Added when no idle warm instance is free |
| Kept warm for (`keepWarmSeconds`) | 300 s | How long an idle instance stays ready |
| Always warm (`alwaysWarm`) | 0 | Provisioned instances, paid for all the time |

**Implemented so far** ([ADR 0020](adr/0020-serverless-functions.md)): one instance per request in progress. A request
takes an always-warm instance first, then the most recently used warm one, and otherwise starts a new instance,
waiting the cold start first. An instance keeps its request while it waits for a database, cache, queue or external
service, so a slow database means more instances at once. Live metrics: instances busy and idle but warm, cold
starts, and throttled requests per second. Cost: always-warm instances per month, plus the requests run and the
seconds instances were busy, measured from the run after its warm-up. A function cannot crash or be slowed yet, and queues cannot
trigger one.

### Worker (Queue Consumer)
Like a server, but pulls from a queue at its own pace. Configured with concurrency and handlers.

**Implemented so far:** cores (default 2) and job time (default median 20 ms, p99 80 ms). A worker takes jobs from
exactly one queue, one per core at a time, and may call one external service and write to one database. A job keeps its core until it is
completely done, including the database write, as a worker thread blocked on a query does (servers, by
contrast, free the core while waiting). See [ADR 0003](adr/0003-background-work-through-queues.md).

---

## 3.5 Data stores

### Cache (Redis/Memcached-like)
| Config | Default |
|---|---|
| Memory size | 4 GB |
| Eviction policy | LRU (LFU, TTL-only) |
| TTL | 5 min |
| Op latency | ~0.1-0.5 ms + network |
| Throughput per node | ~100k ops/s (single-threaded model) |
| Mode | single / replicated / clustered (sharded) |

Hit ratio is **emergent**: it comes from size + key distribution + TTL. See engine §2.8.

**Implemented so far:** size in items (default 10,000), max connections (default 10,000) and lookup time (default
0.01 ms, one lookup at a time, about 100,000 lookups/s). These are initial estimates. The network part of the
latency is missing until connections have latency (engine §2.6), so hits are faster than in a real system. Only LRU
eviction and a single cache node are supported. A write removes its item from the cache.

A time to live (`ttlSeconds`, default 0 for none) makes stored items expire: the next lookup after
expiry misses, and the server fetches the item again and stores it with a fresh time to live; reading an
item does not extend it. While a popular item is being fetched, every request for it misses too and,
by default, sends its own database query, which is a cache stampede (thundering herd) when the query is
slow. `onMiss: "first_request_fetches"` turns on request coalescing: on each server, only the first
request that misses an item queries the database, and the others wait for that answer and share its
outcome, including a refusal. Coalescing is per server, as in-process "single flight" is; a cluster-wide
lock is not modeled. Random jitter on the time to live is not modeled either: in the simulation, items
that expire together are refetched within a moment, so jitter made little difference to the load.

### Relational Database (Postgres/MySQL-like)
| Config | Default (Medium) | Notes |
|---|---|---|
| vCPU / memory | 4 / 16 GB | |
| Max connections | 200 | Connection exhaustion is a classic failure |
| Point read latency | ~1 ms (in buffer) / ~5 ms (disk) | Buffer hit ratio depends on working set vs memory |
| Write latency | ~2-5 ms (fsync, WAL) | |
| Throughput | ~5-15k simple reads/s, ~1-5k writes/s per Medium node | Rough, tier-scaled |
| Read replicas | 0 | Async replication with **replication lag** (ms → seconds under load) |
| Failover | manual | auto: ~30 s promotion with data-loss window |
| Sharding | off | hash / range by key: **hot shards** emerge from Zipf keys |

**Implemented so far:** cores (default 4), max connections (default 200), read time (default median 0.5 ms,
p99 2.5 ms, about 6,000 reads/s on 4 cores), write time (default median 2 ms, p99 6 ms) and up to 5 read replicas
(default 0) with the same settings. These are initial estimates. Memory (and so the buffer hit ratio) and failover
are not modeled.

Sharding is implemented as hash sharding by data item: up to 8 shards (default 1), each a separate database with
the configured cores and connections. A request's item decides its shard, through a multiplicative hash so that the
most popular items do not sit together. Shard load therefore follows the clients' popularity skew, and a single very
popular item keeps one shard busy however many there are. The node's utilization is its busiest shard's, and runs
report every shard separately. Range sharding, resharding while running, and read replicas on a sharded database
are not supported yet; the schema refuses shards combined with replicas.

A database can connect to another database, which then is a copy of it, usually in another region
([ADR 0015](adr/0015-copies-of-a-database-in-other-regions.md)). The copy answers reads where it is and passes
writes on to the database it copies. Each saved change travels to the copy over half the round trip between their
places, so the copy falls behind by at least that, and its reads can be stale. With `replication` set to
synchronous on the copy, a write is answered only after the copy has applied it and confirmed it, adding the round
trip to every write. A copy has one source and no replicas, shards or copies of its own; a sharded database has no
copies.

A database without shards can go down, in a scenario's outage or with the Take it down button in the inspector. Its
read replicas go down with it, queries inside it are lost and queries sent to it fail until it is back. Changes on
their way to a copy wait for it, and a copy that was down gets the changes it missed when it is back, so a copy
only falls behind. While a synchronous copy is down, its source's writes wait until it is back. Live and run metrics count queries lost to the outage.

A copy can take over (`takeOverAfterSeconds`, 0 for never): once the database it copies has been down that long,
the copy becomes the database for the rest of the run. It saves writes itself, and calls to the old database go to
it instead, with the round trip from the caller's place. Changes that had not reached it are dropped, and those of
writes already confirmed are reported as lost writes; a synchronous copy loses none. A database whose copy can take
over has no other copies ([ADR 0016](adr/0016-database-outages-and-copies-that-take-over.md)).

### NoSQL / Key-Value Store (DynamoDB/Cassandra-like)
Partitioned by key, horizontally scalable, per-partition throughput limits (hot partitions!),
tunable consistency (read your quorum: latency vs staleness).

**Implemented so far:** 1 to 24 equal machines (default 3) and 1 to 5 copies of each item (default 3), with cores
and max connections per machine. An item's key picks its first machine and the next ones hold its other copies.
Every write goes to all copies and is confirmed once enough have saved it; a read asks as many copies as it needs
and takes the newest answer. How many that is, one, a quorum (more than half) or all, is chosen separately for
reads and writes and can change during a run. The card shows each machine's load, so a hot partition stands out.
Taking the database down, or slowing it, affects its first machine: reads and writes that still have enough copies
carry on, the others fail at once, and the machine catches up on the writes it missed when it returns. Servers,
functions and workers use one database of either kind, and a cache works in front of both. It costs $60 per core a
month for every machine, an initial estimate. Zones for machines, time between machines, queries without the key
and per-partition throughput limits are not modeled
([ADR 0023](adr/0023-nosql-database-with-copies-and-consistency.md)).

### Object Storage (S3-like)
High latency (~20-100 ms first byte), effectively infinite throughput and capacity, cheap storage,
**egress cost**. Usually paired with a CDN.

**Implemented so far:** clients or a CDN connect to object storage; it sends nothing on. Each request takes the
time to first byte (starting at a median of 30 ms with a p99 of 100 ms, an initial estimate), and any number run
at once, so it never queues or refuses. Request rate limits and data transfer pricing are not modeled.

### Search Index
Elasticsearch-like: expensive queries, indexing lag.

**Implemented so far:** clients set a search share, the part of their reads that search by words instead of reading
one item. Servers, server groups and functions send searches to the search index they are connected to, or without
one to their database, which reads through its rows for each (`searchTime`, a median of 40 ms to start with). A NoSQL
or sharded database finds items only by key, so searches there need an index. Caches and CDNs do not hold search
answers.

An index has 1 to 12 shards (default 2) with 1 to 5 copies each (default 1), and cores and max connections per
machine. Every search asks all shards and waits for the slowest; with more shards each one does less, at least a
tenth of a full search. Copies of a shard take turns at searches. The database connected to the index passes it each
write it has confirmed, and every copy of the item's shard works it in between searches. Changes are never refused,
so an index with too much to do falls behind: the search lag is how long a saved change stays invisible to searches,
shown on the card and usable as a target (`searchLagMs`). It costs $60 per core a month for every machine, an initial
estimate. Refresh intervals, ranking, outages of the index and feeding it through a stream are not modeled
([ADR 0024](adr/0024-search-indexes-fed-by-a-database.md)).

---

## 3.6 Asynchronous messaging

### Message Queue (SQS/RabbitMQ-like)
| Config | Default |
|---|---|
| Max depth | unbounded (configurable) |
| Visibility timeout | 30 s |
| Delivery | at-least-once |
| Dead-letter queue | off |

Key metrics: **queue depth, consumer lag (oldest message age)**, end-to-end processing time.
Teaches: absorbing spikes, decoupling, and the fact that a queue hides overload until it doesn't.

**Implemented so far:** max depth (default 100,000 jobs). A server connected to a queue hands it one job per
request, after its own work (and any cache or database call) succeeds, and answers the client without waiting
for the job. A job goes straight to a worker with a free core, otherwise waits, oldest first; a full queue
refuses the job, and the request that tried to add it fails. Several workers can take jobs from one queue.
Live metrics: jobs waiting (depth), the oldest job's age (consumer lag), and jobs taken in and refused per
second. A job that fails can be tried again (`retries`, default 0, up to 10) after `retryDelayMs` (default 1,000),
doubling for each retry; once its retries are used up it is lost, where a real system would move it to a
dead-letter queue ([ADR 0007](adr/0007-retrying-failed-jobs.md)). There is no visibility timeout, and no job is
done twice.

### Log / Stream (Kafka-like)
Partitions, consumer groups, ordering per partition, retention, throughput per partition. Teaches partition count as a parallelism cap.

**Implemented so far** ([ADR 0021](adr/0021-event-streams.md)): `partitions` (default 4). Servers, server groups and
functions publish events to it and answer at once. An event's partition is its data item modulo the partitions, so
a skewed popularity makes a hot partition. The workers reading the stream are one consumer group: partition `p`
belongs to worker `p` modulo their number, each partition hands over one event at a time, in order, and a worker
reads at most as many partitions at once as it has cores, taking them in turn. Workers beyond the partitions get
nothing. A server publishes to a queue or a stream, not both. An event its worker fails is counted as a failed job
and skipped, not read again. The log keeps
every event; retention, offsets and several consumer groups are not modeled. Live metrics: events in per second,
unread events per partition and in all, and the oldest unread event's age. Price: $15 a partition a month.

---

## 3.7 Observability blocks (optional, maybe never)

Real systems have monitoring, but here **the app itself is the monitoring**: every node shows metrics,
so no simulated block is needed to see what happens. A design can still show where its logs, metrics and
traces go: **Logging** is a planned component (drawn, not simulated). Shipping logs is usually done off the
request path, in batches, so leaving it out of the simulation changes little; a log pipeline that slows
or blocks requests would be a reason to simulate it later.

### External service

A service run by someone else, such as a payment or email provider. **Implemented so far**
([ADR 0006](adr/0006-external-services-and-requests-in-progress.md)): servers and workers call it, before their
database. Settings: response time (default median 150 ms, p99 800 ms), a limit on calls per second (default 0 for
none, with room for one second's worth at once), the share of calls that fail (default 0), and how long callers
wait before giving up (`timeoutMs`, default 0 for as long as it takes). It never runs out of room. A call that is
refused, fails or times out fails the request or job that made it, unless it can do without (`onFailure`). A circuit
breaker (`breakerFailures`, default 0 for none) stops the calls for `breakerOpenMs` (default 5,000) after that many
failures in a row ([ADR 0008](adr/0008-circuit-breakers-and-optional-calls.md)). While it is down, by a scenario's
outage or the Take it down button in the inspector, it answers no calls. Live metrics: calls answered, failed and
refused per second. The default response times are initial estimates.

---

## 3.8 Failure modes per component (for chaos & scenarios)

| Component | Failure modes |
|---|---|
| Server | crash, slow (CPU steal), memory leak, bad deploy (error rate %) |
| LB | (rare) crash, health check misconfig |
| Cache | crash (cold restart → thundering herd), eviction storm |
| DB | primary crash (failover), slow queries, replication lag spike, disk full |
| Queue | consumer crash (backlog grows) |
| Network | link latency increase, packet loss, partition |
| Region/AZ | entire failure domain down |

---

## 3.9 Cost model

Simple, transparent, representative (not tied to one vendor's live pricing):

```
monthlyCost = Σ (tierHourlyPrice × replicas × 730)
            + dataTransferGB × egressPrice
            + storageGB × storagePrice
            + requests × perRequestPrice   (serverless, managed queues, object storage)
```

Prices are roughly calibrated to public cloud on-demand pricing and stored in one versioned config file.
Displayed as "$/month at this traffic level". Cost is part of every problem's score.

**Implemented so far:** a monthly price per component, from one versioned price table (`PRICES` in
`packages/engine/src/cost.ts`). All values are initial estimates, not a provider's prices:

| Component | Price per month |
|---|---|
| Server | $30 per core |
| Database | $60 per core, for the primary and for each read replica or shard |
| Cache | $25, plus $15 per GB of memory, estimated at 10 KB per item |
| Worker | $30 per core, like a server |
| Queue | $10 flat; per-message charges are not modeled |
| CDN | $20 flat; charges for data delivered are not modeled |
| API gateway | $25 flat; per-request charges are not modeled |
| Object storage | $25 flat, about 1 TB stored; request and data transfer charges are not modeled |
| External service | none; providers charge per call, which is not modeled |
| Load balancer | $20 |
| Clients | none (they are the users) |

Cost does not depend on traffic yet: data transfer, storage and per-request prices are not modeled. The Sandbox
shows the design's total in a metric tile under the canvas, the cost of each component in the side panel's
overview, and each component's price, with how it is made up, when it is selected. The palette lists each
component's price at its starting size. The command-line runner prints the total.

The total therefore covers only the machines. A real bill for the same design is typically several times higher,
because data sent to users, traffic-based load balancer fees, storage, backups, monitoring and redundant copies
in other locations all add to it. Data transfer alone can exceed the cost of the servers at high traffic. The
number is meant for comparing designs ("a cache adds $27, three replicas add $360"), not for predicting a bill.

The interface states this scope wherever totals appear: the cost tile reads "machines only", and the
overview and the palette explain that data transfer and storage are not included.

Planned: request and response sizes become configurable, so data transfer and traffic-based prices can be
estimated.

---

## 3.10 Component rollout order

| Wave | Components | Unlocks problems about |
|---|---|---|
| 1 (MVP) | Clients, Server, Load Balancer, Database, Cache | Scaling, LB algorithms, caching, read replicas, connection pools |
| 2 | Queue, Worker, CDN, Object Storage, API Gateway | Async processing, static content, rate limiting |
| 3 | Regions/AZs, DNS, Server Group (autoscaling), chaos events | High availability, failover, autoscaling |
| 4 | Sharding, NoSQL, Kafka-like stream, Serverless | Partitioning, hot keys, event-driven architectures (all are built) |
| 5 | Search, multi-region data replication | Global systems (both are built) |
