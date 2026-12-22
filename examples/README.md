# Example designs

Design files for the command-line runner. Run one from the repository root:

```bash
pnpm sim run examples/two-servers.json
```

In the examples that use a database, 10% of requests write. A write takes about four times as long as a read in
the database, and a cache cannot answer it.

`pnpm sim run` also prints each design's monthly cost at representative prices: fixing the database bottleneck
with a cache adds about $27 a month, with three read replicas about $360.

| File | What it shows |
|---|---|
| `two-servers.json` | Users → load balancer → two 4-core servers at 2,000 requests/second. Enough capacity: about 60% busy, no errors. |
| `one-server-overloaded.json` | The same traffic on a single 4-core server. Demand exceeds capacity, so the queue fills and requests are rejected. |
| `uneven-servers.json` | The same traffic and the same 8 cores in total, split into a 2-core and a 6-core server. Round robin gives each half the requests, so the small server is overloaded and about 8% of requests fail. Switching the load balancer to least connections sends more to the large server: no errors, at the same cost. |
| `database-bottleneck.json` | Three servers sharing one 2-core database at 4,000 requests/second. The servers have capacity to spare, but the database is saturated and refuses over a third of the traffic. Giving the database 4 cores fixes it; adding servers does not. |
| `read-replicas.json` | The bottleneck design with three read replicas instead of a cache. The primary does only the writes (about 45% busy); each replica applies every write as well and answers a third of the reads (about 83% busy). No errors, and about 1.5% of reads return data that a recent write has already changed. With one replica, errors rise above the no-replica case, because that replica does all the writes and all the reads. |
| `database-with-cache.json` | The same overloaded design with a cache that holds 10,000 of the 100,000 data items. Because some items are much more popular than others, it answers about 65% of lookups, and the 2-core database copes with no errors, though at about 85% busy: the writes still all reach it. With no writes, the hit rate is about 73% and the database is about 35% busy. |
| `sharded-database.json` | Three servers in front of a database split into four 2-core shards, at 3,000 requests/second with half of them writes. With one shard, over half the requests fail. With four, nothing fails, but the shards are not equally busy (about 78%, 54%, 43% and 42%): the most popular items take a large share of the traffic, each lives on one shard, and the first shard happens to hold three of the six most popular. With every item equally popular, all four are about 54% busy. |
| `background-jobs.json` | Users → load balancer → two servers that hand each request's slow part to a queue, taken by three 4-core workers that write to a database. Clients get answers in a few milliseconds while workers spend about 20 ms per job, about two thirds busy. Lowering the workers or raising the traffic makes the queue's backlog and oldest-job age grow, while client latency stays the same. |
| `cdn-images.json` | Users 150 ms away from the data center load images through a CDN in front of object storage. The edge holds 2,000 of 20,000 images and answers about 69% of requests in the 15 ms trip to it (the p50); a miss travels on to the storage and takes about 195 ms. Without the CDN, half the requests take about 180 ms; with room for every image at the edge, about 91% are answered there. Object storage never refuses a request, however many arrive. |
| `external-payments.json` | Two checkout servers call a payment provider run by someone else, then save each order. The provider answers in about 150 ms, fails 1% of calls, and is given up on after 1 second, so about 1.4% of checkouts fail while the servers are 9% busy. Make the provider ten times slower (1,500 and 8,000 ms) and remove the timeout, and two thirds of the checkouts are refused with the servers only 3% busy: each has 100 requests in progress, its limit, nearly all waiting for the provider. |
| `autoscaling.json` | A server group of 2 to 12 servers, each finishing about 340 requests a second, aims to be 60% busy; a new server takes 30 seconds to start. With `scenarios/morning-rush.json` it follows the climb without errors; with a 90% target about 11% of requests fail while new servers start. |
| `two-regions.json` | Users reach two regions through DNS that checks every 5 seconds, switches after two failed checks, and has a 30-second TTL. With `scenarios/region-outage.json` east fails for two minutes and about 8.5% of requests fail before everyone is in west; with a 300-second TTL, about 34%. |
| `serverless-api.json` | Users call a serverless function (about 20 ms of work, 500 ms cold starts) that queries a database, at 200 requests/second. After the first instances start, the p99 is about 80 ms. The run costs about $560 a month: the database's $240, and about $320 for the requests and the seconds instances ran. At 20 requests/second the function's part falls to about a tenth. |
| `event-stream.json` | A server publishes 300 orders a second to a stream of 6 partitions, read by three 2-core workers taking about 9 ms per event. Each worker has two partitions and is about 45% busy, and no event waits long. With 1 partition, only one worker has work, it gets through about 110 events a second, and the rest pile up. |
| `late-events.json` | 600 clicks a second go through a stream to a worker that counts them in windows of 10 seconds. One click in ten is sent late, 4 seconds after it happened on average. The worker keeps each window open for 8 seconds after it ends, so its counts come out about 8 seconds late and miss about 0.5% of the clicks. Without the wait they come out at once and miss about 3.7%. |
| `scheduled-batch.json` | 50 scans a second wait in a queue for an 8-core worker that runs every minute. Each run takes 10 seconds to start and about 7 to work through a minute of scans, so a scan waits up to a minute and the worker pays for about 2.2 of its 8 cores on average: about $107 a month for the design. Always on, the worker takes every scan at once and the design costs $280. Run it for at least five minutes (`--duration 300`): the price needs whole periods. |
| `nosql-database.json` | Shopping carts in a NoSQL database of six 2-core machines with three copies of each cart, at 1,500 requests/second with 40% of them writes. Reads ask two copies and writes wait for two, so no read is out of date, and each machine is about 38% busy. With reads asking one copy and writes waiting for one, that falls to about 29%. With three machines, each holds every cart and is about 77% busy: adding machines spreads the writes, which read replicas cannot do. Take machine 1 down in the app and nothing fails, since two copies are left. |
| `product-search.json` | A shop at 400 requests/second where 30% of the reads search by words. A search index of two 2-core shards answers them, about 40% busy, and a saved change is searchable within about 30 ms. Without the index the 4-core database scans its rows for each search: it is full, about 26% of requests fail and half of the rest take over 300 ms. At 1,200 requests/second with 60% of them writes, as in a large import, two shards are full and results fall over 2 seconds behind; four shards keep up, while a second copy of each does not help enough, since every copy works in every change. |
| `photo-sharing-plan.json` | A sketch of a photo-sharing system for planning: users, a load balancer, two servers, a cache and a database are simulated (about 45% busy, no errors), while a CDN, photo storage, a search index and an analytics warehouse are planned components joined by labelled links, inside a region boundary with a note. The simulation ignores the planned parts. |

## Scenarios

`scenarios/` holds scenario files: a run's duration, warm-up and how the traffic changes over time. Run one
with a design:

```bash
pnpm sim run examples/two-servers.json --scenario examples/scenarios/traffic-spike.json
```

| File | What it shows |
|---|---|
| `scenarios/traffic-spike.json` | 60 seconds: traffic ramps from the design's rate to 3,500 requests/second at 20 s and back to 2,000 at 40 s, 5 seconds each way. On `two-servers.json` the peak is just above what the two servers can finish, so about 2% of requests fail. |
| `scenarios/morning-rush.json` | 6 minutes: traffic climbs from the design's rate to 2,400 requests a second over two minutes, starting at 60 s. For `autoscaling.json`. |
| `scenarios/region-outage.json` | 5 minutes: both of east's servers crash at 60.5 s for two minutes. For `two-regions.json`. |
| `scenarios/server-crash.json` | 60 seconds: server `api-1` crashes at 20 s and is back at 40 s. On `two-servers.json`, without health checks, the load balancer keeps sending it every other request, so about 18% of requests fail. Set the load balancer's `healthCheckIntervalMs` to 1000 and it stops after two failed checks, losing about 1,000 requests, but about 6.5% still fail: one server alone cannot finish 2,000 requests a second. |

