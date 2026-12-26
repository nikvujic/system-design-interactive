# 10. Accuracy

How close the simulation is to real systems, what that claim rests on, and where it stops. The aim is that a design
which behaves well here would behave well for the same reasons in production, and that one which fails here fails the
way real ones do. It is not to predict a particular system's numbers from its diagram.

There are four kinds of evidence: theory, a real service, published figures for the defaults, and incidents.

## 10.1 Against theory

Where queueing theory has an exact answer, the validation suite compares the engine with it on every change: waiting
in M/M/1 and M/M/c queues, blocking in a bounded queue, Little's law, cache hit rates, timeouts, rate limits and more,
most within 1 to 3% ([Simulation engine §2.10](02-simulation-engine.md)). Further tests check what must hold for any
design: the same seed gives the same results, and every request ends exactly once.

## 10.2 Against a real service

`pnpm --filter @sdi/engine compare` starts a small real web service and sends it real traffic, then has the engine
predict the result. The service is separate processes that talk HTTP over sockets, with a bounded queue and threads that
keep a processor busy for as long as each request takes. The engine gets only what a designer would know: cores, queue
size, typical and slow service times (median 5 ms, p99 20 ms) and the traffic. Nothing is fitted to the measurements.

One run, on a desktop with 16 hardware threads on 2026-12-22. The engine column has the middle of 40 seeds and, in
brackets, the range that holds about 90% of them:

| Scenario | p50 ms, real | engine | p99 ms, real | engine | Failed, real | engine |
|---|---|---|---|---|---|---|
| One server, 30% busy | 5.7 | 5.4 (5.2–5.6) | 21 | 21 (20–22) | 0% | 0% |
| One server, 60% busy | 7.3 | 6.9 (6.6–7.1) | 29 | 29 (25–35) | 0% | 0% |
| One server, 80% busy | 11.8 | 10.6 (9.7–11.5) | 52 | 48 (39–65) | 0% | 0% |
| One server, 90% busy | 17.3 | 17.5 (14.8–22.7) | 80 | 91 (62–126) | 0% | 0% |
| A third more traffic than fits, queue of 50 | 152 | 149 (146–151) | 202 | 187 (179–194) | 27.3% | 24.9% (23.8–26.6) |
| Servers of 3 cores and 1 core, round robin | 12.0 | 11.2 (10.9–11.6) | 663 | 676 (651–700) | 8.0% | 8.2% (7.0–9.1) |
| The same, least connections | 7.2 | 6.9 (6.7–7.0) | 36 | 37 (34–39) | 0% | 0% |
| After a spike, clients time out and retry, queue of 1,000 | none finish | none finish | none finish | none finish | 100% | 100% |
| After a spike, clients time out and retry, queue of 20 | 8.3 | 8.0 (7.3–8.6) | 41 | 35 (29–47) | 0% | 0% |

What this shows:

- **The shapes hold, and so do most numbers.** Latency climbs at the same load, round robin hurts unequal servers as
  much, and least connections repairs it as well.
- **The retry storm is real.** Six seconds or more after a three-second spike has passed, the service with the long
  queue still answers nobody in time, in the engine and in reality. With a short queue both recover.
- **Real services are slightly slower.** The median is up to about 1 ms higher and an overloaded service refuses about
  two points more. Sockets and handing work to threads take time that the engine does not charge for, which a designer
  can include in the service time.

The service is synthetic: one machine, and work that only uses a processor. It tests how load, queues, balancing,
timeouts and retries interact, not how a particular database or network behaves. Timings depend on the machine, so the
comparison is run by hand rather than in CI.

## 10.3 The defaults against published figures

Defaults are estimates for a small web service. These are the ones a published figure was found for:

| Default | Here | Published | Reading |
|---|---|---|---|
| Round trip, Europe to North America | 90 ms | 83–85 ms, West Europe and East US ([Azure][azure]) | Close |
| Round trip, North America to Asia | 150 ms | 100 ms (West US 2 and Japan) to 224 ms (East US and Singapore) ([Azure][azure]) | In the middle |
| Round trip, Europe to Asia | 170 ms | 140 ms (India), 169 ms (Singapore), 233 ms (Japan), from West Europe ([Azure][azure]) | Close to Singapore; Japan is further |
| Round trip within a continent | 20 ms | 17 ms, West and North Europe; about 70 ms, East and West US ([Azure][azure]) | Neighboring regions, not coast to coast |
| Server price per core a month | $30 | About $37 per vCPU, m7i.xlarge at $0.20 an hour ([DoiT][ec2]) | Close, slightly low |
| Database price per core a month | $60 | About $62 per vCPU, db.m7g.xlarge at $246 a month ([Bytebase][rds]) | Close |
| Data sent to users, per GB | $0.09, falling to $0.05 above 150 TB a month | The same four steps ([AWS price list][transfer-list]) | Same |
| Data sent by a CDN, per GB | $0.085, falling to $0.04 above 150 TB a month | The same four steps in the United States, then $0.03 and less above 500 TB ([AWS price list][cdn-list]) | Same up to 500 TB |
| CDN, per million requests | $1 | $1 over HTTPS, $0.75 over HTTP ([AWS price list][cdn-list]) | Same |
| API gateway, per million requests | $1 | $1 for the first 300 million a month, HTTP APIs; $3.50 for REST APIs ([AWS price list][gateway-list]) | Same as the cheaper kind |
| Queue, per million requests | $0.40 | $0.40 for a standard queue ([AWS price list][queue-list]) | Same |
| Object storage, per million reads | $0.40 | $0.40 ([AWS price list][storage-list]) | Same |
| Database reads per core | About 1,600 a second | About 7,000 queries a second per vCPU in a Sysbench read/write test on db.m6g.xlarge ([AWS][sysbench]) | Benchmark queries fetch single rows by key; the default stands for heavier queries, so it is cautious |
| Cache lookups | 100,000 a second | About 70,000 to 110,000 a second without pipelining ([Redis][redis], [older Redis page][redis-old]) | Close |
| Object storage, time to first byte | 30 ms, slowest 1% 100 ms | "Roughly 100–200 milliseconds" ([AWS][s3]) | Optimistic; raise it for a cautious design |
| Cold start of a function | 500 ms | Under 100 ms to over 1 second ([AWS][lambda]) | Within the range |

Prices from the AWS price list are for US East (N. Virginia), read in December 2026.

Defaults without a row, such as service times, are examples rather than facts: they depend on the code being run. A
number measured on the system being designed is always better than a default.

## 10.4 Against incidents

- **Overload that outlives its cause.** A study of public incident reports found 21 severe failures in which a system
  stayed down after the trigger had gone, and at least 4 of 15 major AWS outages in a decade were of this kind
  ([Huang et al., OSDI 2022][metastable]). Retries are one of the causes it describes. The lesson on retries, problems
  14 and 19 and the last two rows of §10.2 show the same behavior.
- **Losing the latest writes on failover.** AWS gives the typical delay of copies between regions as under a second, and
  says that the data lost in a failover depends on that delay at the moment of failure ([AWS][aurora]). Database copies
  here lose exactly the writes that were still on their way.

## 10.5 What the simulation leaves out

- **Memory, disks and network capacity.** Only processors, queues, connections and rate limits run out. A database does
  not slow down when its data outgrows memory, and large files do not fill a link.
- **Most contention between transactions.** Writes to the same row can wait for each other's lock
  ([ADR 0029](adr/0029-row-locks.md)). Deadlocks and isolation levels are taught in lessons,
  not simulated.
- **Slow changes.** Memory leaks, disks filling up and data growing over months are not modeled.
- **Per-use prices in the cost of a design.** Charges for data and requests can dominate a real bill, above all for a CDN
  or object storage. The app estimates them beside the cost, for an assumed size of answers
  ([ADR 0030](adr/0030-charges-for-traffic-beside-the-price-of-the-machines.md)), and cost targets do not count them.
- **Correlated trouble.** Service times are independent of each other. In reality one garbage collection pause or noisy
  neighbor slows many requests at once, so real tails are often worse than these.
- **Steady randomness.** Arrivals are independent of each other; real traffic is burstier.

The last two mean that a design which only just passes here should be given more room in reality.

[azure]: https://learn.microsoft.com/en-us/azure/networking/azure-network-latency
[ec2]: https://www.doit.com/compute/spot/us-east-1/m7i.xlarge
[rds]: https://www.bytebase.com/dbcost/rds/instance/db.m7g.xlarge/
[transfer-list]: https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSDataTransfer/current/us-east-1/index.json
[cdn-list]: https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonCloudFront/current/index.json
[gateway-list]: https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonApiGateway/current/us-east-1/index.json
[queue-list]: https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSQueueService/current/us-east-1/index.json
[storage-list]: https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonS3/current/us-east-1/index.json
[sysbench]: https://aws.amazon.com/blogs/database/boosting-amazon-rds-with-aws-graviton5-benchmarks/
[redis]: https://redis.io/docs/latest/operate/oss_and_stack/management/optimization/benchmarks/
[redis-old]: https://github.com/antirez/redis/blob/2.2.7/doc/Benchmarks.html
[s3]: https://docs.aws.amazon.com/AmazonS3/latest/userguide/optimizing-performance.html
[lambda]: https://aws.amazon.com/blogs/compute/operating-lambda-performance-optimization-part-1
[metastable]: https://www.usenix.org/conference/osdi22/presentation/huang-lexiang
[aurora]: https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/aurora-global-database-disaster-recovery.html
