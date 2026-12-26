# 9. Glossary

Plain-language definitions of the concepts used in these docs. The app has its own glossary, whose terms appear with their
definitions wherever a lesson or problem uses them.

## Traffic & performance

- **RPS / QPS**: requests (queries) per second. The basic unit of load.
- **Throughput**: how many requests the system actually *completes* per second. If throughput < incoming RPS,
  something is queueing or failing.
- **Latency**: time from sending a request to getting the response.
- **Percentiles (p50, p95, p99)**: sort all request latencies; p99 is the value 99% of requests are faster than.
  **p50** = typical user, **p99** = the unlucky 1%. At scale the 1% is a lot of people, and one page load may make 50
  requests, so most users hit a p99 somewhere. That's why companies set targets on p99, not averages.
- **Tail latency**: the slow end of the distribution (p99, p999).
- **SLO (Service Level Objective)**: a target like "p99 < 300 ms and 99.9% success". Problems are graded on SLOs.
- **Utilization (ρ)**: fraction of time a resource is busy. 0.8 = 80% busy.
- **Saturation**: the resource is at 100%, so work queues up.

## Queueing (the math behind "why it gets slow")

- **Queue**: requests waiting for a free worker/CPU.
- **Little's Law**: `L = λ × W`: average number in the system = arrival rate × average time in system. Holds for any
  stable system. Used everywhere for capacity planning.
- **M/M/1, M/M/c**: standard queue models (random arrivals, random service times, 1 or c servers). Their key lesson:
  **wait time grows non-linearly with utilization.** In an M/M/1 queue, the average time a request spends in the
  system (waiting plus service) is 5× longer at 90% utilization than at 50%, and 50× longer at 99%. That's why servers
  are not run near 100%.
- **Poisson arrivals**: the standard model for many independent users sending requests randomly.
- **Back-pressure**: a slow component signals upstream to slow down instead of being overwhelmed.
- **Load shedding**: deliberately rejecting some requests when overloaded, so the rest stay fast.

## Scaling

- **Vertical scaling (scale up)**: bigger machine. Simple, but limited and expensive at the top.
- **Horizontal scaling (scale out)**: more machines behind a load balancer. Needs **stateless** servers.
- **Stateless service**: keeps no user data in its own memory between requests, so any instance can handle any request.
- **Load balancer (LB)**: distributes requests across servers. **L4** works on TCP connections (fast, blind to
  content); **L7** understands HTTP (can route by path, header).
- **Round robin / least connections / power of two choices**: LB strategies. P2C: pick 2 random servers, send to the
  less busy one. Surprisingly close to optimal.
- **Autoscaling**: automatically adding/removing servers based on load. New servers take time to boot, so autoscaling
  reacts with **lag**.

## Data

- **Cache**: fast in-memory store (Redis, Memcached) holding copies of frequently read data.
- **Cache hit ratio**: % of reads served from cache. 90% hit ratio = the DB sees only 10% of reads.
- **Cache-aside**: app checks cache → on miss reads DB → writes result to cache. The most common pattern.
- **Write-through**: writes go to cache and DB together.
- **TTL (time to live)**: how long a cached entry is valid.
- **Eviction (LRU, LFU)**: when the cache is full, remove least-recently / least-frequently used items.
- **Thundering herd / cache stampede**: cache empties (restart, expiry), so all requests hit the DB at once and the DB
  falls over.
- **Zipf distribution**: popularity skew where a few items get most of the traffic. Real-world access patterns look
  like this.
- **Row lock**: a row being changed belongs to one transaction until it is saved, and others wait. A row that many
  requests change, such as a popular product's stock, is a bottleneck however large the database is.
- **Hot key / hot partition**: one key (a celebrity's profile) gets so much traffic that the single node holding it is
  overloaded.
- **Read replica**: a copy of the database that serves reads; the primary handles writes and streams changes to replicas.
- **Replication lag**: delay before a write on the primary appears on replicas. Reading from a replica can return
  **stale** data.
- **Asynchronous / synchronous replication**: asynchronous confirms a write before the copy has it (fast, but a copy
  that takes over loses the writes still on their way); synchronous waits for the copy (nothing lost, every write
  slower).
- **Sharding (partitioning)**: splitting data across multiple databases by key (e.g. user_id). Scales writes, but adds
  complexity.
- **NoSQL / key-value database**: spreads items over many machines by key and keeps several copies of each. Grows by
  adding machines; gives up joins and queries without the key.
- **Quorum**: more than half of an item's copies. When reads and writes each involve a quorum, a read always meets the
  latest confirmed write.
- **Consensus**: several machines agreeing on the same writes in the same order despite crashes. A write is confirmed
  once a majority has it.
- **Search index (inverted index)**: for every word, the list of items that contain it, so a search reads a few lists
  instead of every row.
- **Search lag (indexing lag)**: how long a change saved in the database stays invisible to searches, until the index
  has worked it in.
- **Consistent hashing**: a way of assigning keys to shards so adding/removing a shard moves only a small fraction of keys.
- **Connection pool**: a fixed set of reusable DB connections. DBs support limited connections; too many app servers
  can exhaust them.
- **Consistency (strong vs eventual)**: strong = every read sees the latest write; eventual = reads may be briefly
  stale but converge.
- **CAP theorem**: during a network partition, a distributed system must choose between consistency and availability.

## Async & messaging

- **Message queue**: a buffer where producers put work and consumers process it later. Smooths spikes and decouples services.
- **Consumer lag**: how far behind consumers are (queue depth or age of the oldest message).
- **At-least-once delivery**: messages may be delivered more than once, so consumers must be **idempotent**
  (processing twice has the same effect as once).
- **Dead-letter queue (DLQ)**: where messages go after failing repeatedly.
- **Stream / log (Kafka)**: an ordered, durable, replayable sequence of events split into **partitions**.
- **Event time**: when an event happened, as opposed to when it reached the system that handles it.
- **Window**: a stretch of time, such as a minute, whose events are counted together. An event that arrives after its
  window's count was published is **late**.

## Data for analysis

- **Grain**: what one row of a table stands for, such as one item of an order.
- **Star schema**: a fact table with one row per thing that happened, joined to small dimension tables that describe it.
- **Slowly changing dimension**: a descriptive table whose rows change now and then. Overwriting them changes old
  reports; adding dated rows keeps history.
- **Summary table**: results worked out in advance, so a report reads a few rows instead of adding up millions.

## Serverless

- **Serverless function**: code the provider runs per request, starting instances on demand and billing per request
  and run time instead of per machine.
- **Cold start**: the delay while a new function instance starts, paid by the request that found no warm instance.
- **Provisioned concurrency**: function instances kept warm all the time, so a rise in traffic skips cold starts, paid
  for whether used or not.
- **Throttling**: refusing requests beyond a limit, such as a function's concurrency limit, instead of queueing them.

## Reliability

- **Availability**: % of time the system works. "Three nines" (99.9%) ≈ 8.8 hours of downtime per year; "four nines" ≈
  53 minutes.
- **Redundancy**: running more than one copy so a failure doesn't cause an outage.
- **Failure domain**: things that fail together (a server, a rack, an **availability zone (AZ)**, a **region**).
- **Availability zone**: an isolated datacenter within a region. Spreading across AZs survives a datacenter outage.
- **Failover**: switching to a backup when the primary fails. Takes time, and may lose recent data.
- **Health check**: the LB periodically pings servers and stops sending traffic to unhealthy ones.
- **Outlier detection**: the LB watches the answers to real requests and takes a server out of rotation for a while
  after several errors in a row; at most half the servers are out at once.
- **Timeout**: give up waiting after X ms. Without timeouts, slow dependencies hold your resources forever.
- **Retry with exponential backoff + jitter**: retry after 100 ms, 200 ms, 400 ms... with randomness, so clients don't
  retry in sync.
- **Retry storm**: everyone retries a struggling service at once, multiplying its load and keeping it down.
- **Circuit breaker**: after many failures, stop calling a dependency for a while (fail fast), then test it again.
- **Cascading failure**: one component's failure overloads others, which fail in turn.
- **Rate limiting**: capping how many requests a client can make (e.g. token bucket).
- **Graceful degradation**: serving a reduced experience (cached/stale data, fewer features) instead of failing completely.

## Network & edge

- **RTT (round-trip time)**: time for a packet to go there and back. Bounded by the speed of light: US ↔ EU ≈ 80-90 ms RTT.
- **Bandwidth**: bytes/sec a link can carry. Large payloads take time even on fast links.
- **CDN (Content Delivery Network)**: servers at the "edge" near users caching static content (images, video, JS),
  which cuts latency and origin load.
- **Egress cost**: cloud providers charge for data leaving their network. Often a big part of the bill for media-heavy apps.
- **DNS**: translates domain names to IPs; can also route users to the nearest/healthy region.
- **Latency-based routing**: DNS that answers each user with the closest region passing its health checks.
- **Weighted routing**: DNS that shares users out among healthy regions in proportion to a weight set on each.
- **Canary release**: sending a small share of users to something new first, and watching it before sending everyone.

## Simulation terms

- **Discrete-Event Simulation (DES)**: simulating a system by jumping from event to event ("request arrives at
  t=1.2034s") instead of ticking a clock.
- **Seed**: starting number for the random generator. Same seed = same "random" run, which makes results reproducible.
- **Scenario**: a scripted timeline of traffic and failures for a simulation run.
- **Warmup**: initial period excluded from metrics (caches filling, queues stabilizing).
- **Practice run**: the live simulation of a problem's or lesson's design, before checking it.
- **Check solution**: running a design through a problem's scenarios with several seeds and comparing the results with
  its targets.
- **Planned component**: a part of a sketch that is drawn but not simulated.
