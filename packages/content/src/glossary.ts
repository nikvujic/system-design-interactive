/**
 * Plain-language definitions of the terms the lessons and problems use. Content marks a term with
 * `[[id]]` (or `[[id|other words]]`), and the app shows its definition on hover. The project assumes
 * readers know what a server and a database are, but not the system design terms built on them.
 */
export interface GlossaryEntry {
  /** The term as it is usually written. */
  term: string;
  /** One or two sentences, in plain words. */
  definition: string;
}

export const GLOSSARY = {
  request: {
    term: "Request",
    definition:
      "One thing a user asks the system to do, such as loading a page or placing an order. The system answers each request, or fails it.",
  },
  rps: {
    term: "Requests per second",
    definition:
      "How many requests arrive each second, written rps. It is the usual way to say how much traffic a system gets.",
  },
  core: {
    term: "Core",
    definition:
      "One processing unit of a machine. A core works on one request at a time, so a 4-core server handles four requests at once.",
  },
  utilization: {
    term: "Utilization",
    definition:
      "The share of time a component's cores are busy, shown as a percentage. In this app a component is Busy from 70% and Saturated from 90%.",
  },
  queue: {
    term: "Queue",
    definition:
      "A waiting line for requests that arrive while every core is busy. Each component's queue has a size; when it is full, new requests are turned away.",
  },
  messageQueue: {
    term: "Message queue",
    definition:
      "A waiting line for work to be done later. Servers put jobs in it and answer the user straight away; workers take jobs out, oldest first, at their own pace.",
  },
  worker: {
    term: "Worker",
    definition:
      "A machine that takes jobs from a queue and does them, such as resizing photos or sending email. Users do not wait for it.",
  },
  backlog: {
    term: "Backlog",
    definition:
      "The jobs waiting in a queue. If it keeps growing, the workers cannot keep up, and how long the oldest job has waited shows how far behind they are.",
  },
  leaderlessReplication: {
    term: "Leaderless replication",
    definition:
      "Keeping copies of data on several replicas with no primary: clients write to and read from several replicas at once, and the replicas sort out which value is newest.",
  },
  quorum: {
    term: "Quorum",
    definition:
      "The number of replicas that must take part for an operation to count: W replicas confirm a write, and a read asks R replicas and keeps the newest answer.",
  },
  nosqlDatabase: {
    term: "NoSQL database",
    definition:
      "A database that gives up joins and queries across items so it can spread them over many machines. The kind meant here is a key-value store: each item is read and written by its key and kept on several machines, so it grows by adding machines and survives losing one.",
  },
  sharding: {
    term: "Sharding",
    definition:
      "Splitting data across several databases, called shards, so each holds and serves only part of it. Replicas copy all of the data; shards divide it.",
  },
  shardKey: {
    term: "Shard key",
    definition:
      "The field that decides which shard a record lives on, such as a user id. Every query that knows the key goes to one shard; queries that do not must ask them all.",
  },
  hotKey: {
    term: "Hot key",
    definition:
      "A single key value that gets a large share of the traffic, such as a celebrity's account. All of it lands on the one shard holding that key.",
  },
  consistentHashing: {
    term: "Consistent hashing",
    definition:
      "Placing servers and keys at positions on a ring of hash values, with each key going to the next server along. Adding or removing a server moves only the keys next to it.",
  },
  bTree: {
    term: "B-tree",
    definition:
      "A storage structure that keeps data sorted in fixed-size pages arranged as a shallow tree. Lookups read a few pages; updates rewrite the affected page in place.",
  },
  lsmTree: {
    term: "LSM tree",
    definition:
      "A log-structured merge tree: writes collect in memory and are flushed to disk as sorted, never-modified files, which background compaction merges. Writes are cheap; reads may check several files.",
  },
  compaction: {
    term: "Compaction",
    definition:
      "Background work in an LSM tree that merges sorted files, dropping overwritten and deleted values. It keeps reads fast and saves space, at the cost of rewriting data more than once.",
  },
  bloomFilter: {
    term: "Bloom filter",
    definition:
      "A small summary of the keys in a file that can say a key is definitely not there, so a read can skip the file without opening it.",
  },
  multiLeaderReplication: {
    term: "Multi-leader replication",
    definition:
      "More than one replica accepts writes, for example one per region, and they exchange changes. Writes are fast everywhere, but two leaders can accept conflicting changes to the same data.",
  },
  readYourWrites: {
    term: "Read-your-writes",
    definition:
      "A guarantee that after you change something, your own later reads show the change, even if other users may still briefly see the old value.",
  },
  region: {
    term: "Region",
    definition:
      "A cloud provider's group of data centers in one geographic area, such as Frankfurt. Regions fail independently, so running in two protects against losing one.",
  },
  writeAheadLog: {
    term: "Write-ahead log",
    definition:
      "The file in which a database notes each change before it applies it, so that it can finish or undo work after a crash. Kept in a safe place, it can also bring a backup up to date.",
  },
  pointInTimeRecovery: {
    term: "Point-in-time recovery",
    definition:
      "Restoring a database to any chosen moment, such as just before a mistake: the last full backup is loaded, and the log of changes kept since then is replayed up to that moment.",
  },
  signedUrl: {
    term: "Signed URL",
    definition:
      "A link that lets whoever has it upload or download one file for a short time. The app signs it with its own key, and the storage service checks the signature without asking the app.",
  },
  rpo: {
    term: "RPO",
    definition:
      "Recovery point objective: how much recent data a failure may lose, measured as time. An RPO of zero means no confirmed write may be lost.",
  },
  rto: {
    term: "RTO",
    definition:
      "Recovery time objective: how long a service may be unavailable after a failure before it is back.",
  },
  activeActive: {
    term: "Active-active",
    definition:
      "Running a service in several places that all serve users at once, rather than keeping one on standby. Failover is fast, but writes in several places can conflict.",
  },
  dnsTtl: {
    term: "DNS TTL",
    definition:
      "How long resolvers may cache a DNS answer. After a switch to a new address, some users keep reaching the old one until their cached answer expires.",
  },
  latencyRouting: {
    term: "Latency-based routing",
    definition:
      "DNS that answers each user with the region closest to them, among those passing their health checks, so requests travel less. Also called geographic routing when it goes by where users are.",
  },
  weightedRouting: {
    term: "Weighted routing",
    definition:
      "DNS that shares users out among regions in proportion to a weight set on each, among those passing their health checks. Used to match traffic to each region's size and to move users gradually.",
  },
  canaryRelease: {
    term: "Canary release",
    definition:
      "Sending a small share of users to something new, such as a new version or region, and watching it before sending everyone, so a problem reaches few users and is easy to undo.",
  },
  failover: {
    term: "Failover",
    definition:
      "Switching to a replacement when a component fails, such as promoting a replica to primary when the primary goes down.",
  },
  healthCheck: {
    term: "Health check",
    definition:
      "A small request a load balancer sends to each server every few seconds. A server that fails several in a row gets no more traffic until it passes one again.",
  },
  virtualMachine: {
    term: "Virtual machine",
    definition:
      "A machine made of software: one of several on a large computer, each with its own operating system and its share of cores and memory. It is what cloud providers usually rent out as a server.",
  },
  container: {
    term: "Container",
    definition:
      "An app packed with everything it needs to run, such as libraries and settings, so that it runs the same on any machine. Containers on one machine share its operating system.",
  },
  kubernetes: {
    term: "Kubernetes",
    definition:
      "Software that runs containers on many machines: it decides where each one goes, replaces those that fail, and rolls out new versions. Programs of this kind are called orchestrators.",
  },
  stateless: {
    term: "Stateless",
    definition:
      "Keeping nothing between requests that another server would need, such as files or sessions. Any stateless server can answer any request, so servers can be added, removed and replaced freely.",
  },
  serverless: {
    term: "Serverless function",
    definition:
      "Code a cloud provider runs for you, one instance per request, starting instances when needed and billing per request and per second of run time. There are no servers to size, but cold starts, a concurrency limit and a price that grows with traffic.",
  },
  coldStart: {
    term: "Cold start",
    definition:
      "The wait while a new function instance starts, loading its code before it can run a request. Only requests that find no idle warm instance pay it.",
  },
  provisionedConcurrency: {
    term: "Provisioned concurrency",
    definition:
      "Function instances kept warm all the time, so a sudden rise starts on them without cold starts. They are paid for whether they run anything or not.",
  },
  throttling: {
    term: "Throttling",
    definition:
      "Refusing requests beyond a limit at once, rather than letting them wait, such as a function past its limit on instances.",
  },
  availabilityZone: {
    term: "Availability zone",
    definition:
      "One of the separate data centers that make up a cloud region, each with its own power, cooling and network, a millisecond or two from the others. Spreading servers and database copies over zones keeps a region running when one data center fails.",
  },
  outlierDetection: {
    term: "Outlier detection",
    definition:
      "A load balancer taking a server out of rotation for a while after it answers several requests in a row with an error. It watches real traffic instead of sending checks, so it also catches servers that are up but failing.",
  },
  redundancy: {
    term: "Redundancy",
    definition:
      "Running more copies than the load needs, so the rest can carry it when one fails. N+1 means one more than enough: any single copy can fail without overloading the others.",
  },
  backOfTheEnvelope: {
    term: "Back-of-the-envelope estimate",
    definition:
      "A quick calculation with rounded numbers to find the rough size of something, such as requests per second or storage per year, good enough to choose a design.",
  },
  fanout: {
    term: "Fan-out",
    definition:
      "Spreading one event to many places, such as copying a new post into each follower's feed (fan-out on write) or gathering posts from many accounts when a feed loads (fan-out on read).",
  },
  splitBrain: {
    term: "Split brain",
    definition:
      "Two nodes both acting as leader at once, usually after a network partition, each accepting writes the other does not know about.",
  },
  majority: {
    term: "Majority",
    definition:
      "More than half of a cluster's nodes, such as 3 of 5. Any two majorities share a node, which is why decisions that need one cannot be made twice on opposite sides of a partition.",
  },
  consensus: {
    term: "Consensus",
    definition:
      "Several machines agreeing on the same writes in the same order, even when some of them crash. A write counts once a majority has it, so any later leader is sure to know it.",
  },
  heartbeat: {
    term: "Heartbeat",
    definition:
      "A short message sent at regular intervals to show that a machine is still running. When several in a row are missing, the others assume that it has stopped.",
  },
  fencingToken: {
    term: "Fencing token",
    definition:
      "A number that grows with each new leader, sent with every write, so storage can reject writes from an old leader that still thinks it is in charge.",
  },
  index: {
    term: "Index",
    definition:
      "A separate structure a database keeps, sorted by one or more columns, that leads straight to matching rows instead of reading the whole table. Every index must also be updated on each write.",
  },
  denormalization: {
    term: "Denormalization",
    definition:
      "Storing a copy of data where it is read, such as an author's name with each post, so reads need no join, at the cost of updating every copy when it changes.",
  },
  webhook: {
    term: "Webhook",
    definition:
      "A request that another company's system sends to an address you gave it when something happens, such as a payment going through. It replaces asking again and again.",
  },
  webSocket: {
    term: "WebSocket",
    definition:
      "A connection between an app and a server that stays open, so either side can send messages at any time without a new request.",
  },
  transaction: {
    term: "Transaction",
    definition:
      "A group of database reads and writes that succeed or fail as a whole. How much transactions running at the same time can see of each other depends on the isolation level.",
  },
  isolationLevel: {
    term: "Isolation level",
    definition:
      "How strictly a database keeps transactions running at the same time from affecting each other, from read committed (common as a default) to serializable (as if they ran one after another).",
  },
  rowLock: {
    term: "Row lock",
    definition:
      "What keeps two transactions from changing the same row of a database at once: the first one has the row to itself until it is done, and others that want to change it wait. Rows that many transactions change are a bottleneck of their own.",
  },
  lostUpdate: {
    term: "Lost update",
    definition:
      "Two transactions read the same value, each changes it, and the later write silently overwrites the earlier one, as if it never happened.",
  },
  retry: {
    term: "Retry",
    definition:
      "Sending a failed request again. It helps with brief, random failures, and makes things worse when many clients retry into a service that is down or overloaded.",
  },
  exponentialBackoff: {
    term: "Exponential backoff",
    definition:
      "Waiting longer before each retry, typically doubling the wait each time, so a failing service gets room to recover.",
  },
  jitter: {
    term: "Jitter",
    definition:
      "A random part added to a retry's wait, so clients that failed at the same moment do not all come back at the same moment.",
  },
  thunderingHerd: {
    term: "Thundering herd",
    definition:
      "Many clients doing the same thing at the same moment, such as retrying together after an outage, and overwhelming a service just as it recovers.",
  },
  retryBudget: {
    term: "Retry budget",
    definition:
      "A limit on retries as a share of requests, such as 10%. Once it is used up, failures are returned at once instead of retried, which caps the extra load.",
  },
  rateLimiting: {
    term: "Rate limiting",
    definition:
      "Capping how many requests a client may make in a period, rejecting the rest, so one client cannot overload a service or use more than its share.",
  },
  tokenBucket: {
    term: "Token bucket",
    definition:
      "A rate limiter that holds up to a fixed number of tokens, refilled at a steady rate, and spends one per request, rejecting requests when none are left. It allows short bursts but caps the sustained rate.",
  },
  idempotency: {
    term: "Idempotency",
    definition:
      "An operation is idempotent when doing it twice has the same effect as once. Retries are only safe for idempotent operations, or ones made so with an idempotency key.",
  },
  writeThrough: {
    term: "Write-through",
    definition:
      "A caching approach where every write updates the cache and the database together, so the cache never holds data the database lacks.",
  },
  writeBack: {
    term: "Write-back",
    definition:
      "A caching approach where writes go to the cache first and reach the database later, in the background. Writes are fast, but the cache can lose them if it fails first.",
  },
  cacheControl: {
    term: "Cache-Control",
    definition:
      "The header of an HTTP answer that says who may keep a copy and for how long, such as max-age=600 for ten minutes. Browsers and CDNs follow it.",
  },
  etag: {
    term: "ETag",
    definition:
      "A label for one version of a file or page, sent along with it. A browser that sends the label back learns whether its copy is still good, without getting the contents again.",
  },
  ttl: {
    term: "TTL",
    definition:
      "Time to live: how long a cached item may be kept before it expires and the next read fetches it again.",
  },
  cacheStampede: {
    term: "Cache stampede",
    definition:
      "When a popular cached item expires and every request for it misses at the same moment, so each one runs the same database query. If the query is slow, enough of them pile up to overload the database.",
  },
  requestCoalescing: {
    term: "Request coalescing",
    definition:
      "Combining identical requests that arrive while one is already in progress: only the first goes to the database, and the others wait for its answer. Also called single flight.",
  },
  atLeastOnce: {
    term: "At-least-once delivery",
    definition:
      "A queue's promise that every job is delivered until a worker confirms it, so none is lost, though a job can be delivered more than once.",
  },
  eventLog: {
    term: "Event log",
    definition:
      "A message store that keeps events in the order they were written, so consumers read them in sequence and can read them again later, as in Kafka. Unlike a queue, reading does not remove an event.",
  },
  eventSourcing: {
    term: "Event sourcing",
    definition:
      "Storing everything that happened to a thing as a list of events that is only added to, and working out its current state from them. The history is the data, not a by-product.",
  },
  cqrs: {
    term: "CQRS",
    definition:
      "Command query responsibility segregation: changing data and reading it use separate models, each shaped for its job. The one for reading follows the other and can be slightly behind.",
  },
  logPartition: {
    term: "Partition (of a log)",
    definition:
      "One of the independent sequences an event log is split into so several consumers can read in parallel. Order is kept within a partition, not across partitions.",
  },
  partitionKey: {
    term: "Partition key",
    definition:
      "The value that decides which partition an event goes to, such as an order id. Events with the same key always share a partition, so they stay in order.",
  },
  schemaMigration: {
    term: "Schema migration",
    definition:
      "A change to a database's structure, such as adding, renaming or removing a column, applied to a database that already holds data.",
  },
  rollingDeploy: {
    term: "Rolling deploy",
    definition:
      "Updating an app a few servers at a time, so it keeps serving throughout. Until it finishes, old and new versions run side by side.",
  },
  backfill: {
    term: "Backfill",
    definition:
      "Filling a new column or table with values for the rows that already existed, usually in small batches so the database keeps serving.",
  },
  api: {
    term: "API",
    definition:
      "Application programming interface: the requests a service accepts and the answers it gives, which other programs, such as a mobile app, are written against.",
  },
  pagination: {
    term: "Pagination",
    definition:
      "Returning a long list in pages, a few items per request, so no single answer is huge. The client asks for the next page when it needs it.",
  },
  cursorPagination: {
    term: "Cursor pagination",
    definition:
      'Asking for the next page by where the last one ended, such as "10 posts older than post 42", instead of by how many to skip. Pages stay consistent while items are added or removed.',
  },
  backwardCompatible: {
    term: "Backward compatible",
    definition:
      "A change that existing clients keep working with, such as adding an optional field. Removing or renaming a field is not backward compatible.",
  },
  expandContract: {
    term: "Expand and contract",
    definition:
      "Changing a schema without downtime in steps that each work with the code running at the time: add the new structure, move code and data over to it, then remove the old one.",
  },
  deadLetterQueue: {
    term: "Dead-letter queue",
    definition:
      "A separate queue for jobs that keep failing, so they stop being retried and someone can look at them later.",
  },
  networkPartition: {
    term: "Network partition",
    definition:
      "A failure that splits machines into groups that cannot reach each other, although each group keeps running, such as two data centers losing the link between them.",
  },
  cap: {
    term: "CAP theorem",
    definition:
      "During a network partition, a replicated system must choose between consistency (refusing requests it cannot answer with up-to-date data) and availability (answering anyway, possibly with stale or conflicting data).",
  },
  littlesLaw: {
    term: "Little's law",
    definition:
      "The average number of requests open in a system is how many arrive per second times how long each one stays. 200 a second staying half a second each means 100 open at once, whatever they are doing.",
  },
  timeout: {
    term: "Timeout",
    definition: "A limit on how long to wait for an answer, after which the call is treated as failed.",
  },
  loadTest: {
    term: "Load test",
    definition:
      "Sending made-up traffic to a system, usually more and more of it, to find out how much it can take and which part runs out first.",
  },
  failureDrill: {
    term: "Failure drill",
    definition:
      "Breaking a part of a system on purpose, in a controlled way, to check that the rest behaves as expected. Also called chaos engineering.",
  },
  circuitBreaker: {
    term: "Circuit breaker",
    definition:
      "A guard around calls to a dependency that, after many failures, stops calling it for a while and fails at once instead, then tries again carefully.",
  },
  cascadingFailure: {
    term: "Cascading failure",
    definition:
      "A failure that spreads: one slow or broken component makes the components that call it fail too, and so on up the chain.",
  },
  bulkhead: {
    term: "Bulkhead",
    definition:
      "A separate, limited share of a resource, such as threads or connections, for each dependency or feature, so one that hangs can only use up its own share. Named after the walls that divide a ship's hull.",
  },
  fallback: {
    term: "Fallback",
    definition:
      "What a service returns when a dependency fails, instead of an error: a default, a cached value, or the page without that part.",
  },
  gracefulDegradation: {
    term: "Graceful degradation",
    definition:
      "Keeping the main function working when a part fails, by leaving out or simplifying what depends on it.",
  },
  connectionPool: {
    term: "Connection pool",
    definition:
      "A small set of database connections that a server opens once and reuses for query after query, instead of opening a new one each time. It also caps how many queries one server can send at once.",
  },
  loadShedding: {
    term: "Load shedding",
    definition:
      "Turning some requests away on purpose, and quickly, when a component has more work than it can do, so the requests it accepts stay fast instead of every request waiting.",
  },
  latency: {
    term: "Latency",
    definition:
      "How long one request takes, from the moment it is sent until its answer arrives. It includes any time spent waiting in queues.",
  },
  tailLatency: {
    term: "Tail latency",
    definition:
      "The latency of the slowest requests, such as the p99 or p99.9, rather than the typical one. It decides how the worst-served users experience a service.",
  },
  hedgedRequest: {
    term: "Hedged request",
    definition:
      "A second copy of a call, sent to another replica when the first has not answered in the usual time; whichever answers first is used. It trims the slow tail for a little extra load.",
  },
  observability: {
    term: "Observability",
    definition:
      "How well a system's behavior can be understood from what it reports: metrics (numbers over time), logs (records of events) and traces (one request's path through every service).",
  },
  distributedTrace: {
    term: "Distributed trace",
    definition:
      "The record of one request's path through every service it touched, with how long each step took, so a slow request can be traced to the step that made it slow.",
  },
  percentile: {
    term: "Percentile",
    definition:
      "A way to describe many measurements with one number: the 99th percentile is the value that 99% of the measurements stay below.",
  },
  p50: {
    term: "p50",
    definition:
      "The typical latency: half of requests finish faster than this and half slower. Also called the median.",
  },
  p99: {
    term: "p99",
    definition:
      "The latency that 99% of requests stay below; only the slowest 1% take longer. It shows what your unluckiest users wait for.",
  },
  throughput: {
    term: "Throughput",
    definition:
      "How many requests the system completes per second. It can never be more than the capacity of its busiest component.",
  },
  errorRate: {
    term: "Error rate",
    definition:
      "The share of requests that fail. In this app a request fails when a component has no room left for it.",
  },
  capacity: {
    term: "Capacity",
    definition:
      "The most requests per second a component can finish. It depends on how many cores it has and how long each request takes.",
  },
  bottleneck: {
    term: "Bottleneck",
    definition:
      "The component that limits the whole system: the first to run out of capacity. Improving anything else does not help until it is fixed.",
  },
  loadBalancer: {
    term: "Load balancer",
    definition:
      "A component that receives every request and passes each one to one of several servers, so the servers share the work.",
  },
  roundRobin: {
    term: "Round robin",
    definition:
      "A load balancing rule that sends each request to the next server in turn, whatever their size or load.",
  },
  leastConnections: {
    term: "Least connections",
    definition:
      "A load balancing rule that sends each request to the server with the fewest requests in progress, so a server that falls behind gets fewer.",
  },
  autoscaling: {
    term: "Autoscaling",
    definition:
      "Starting servers when they get busy and stopping them when they are idle, so the number follows the traffic. New servers take a while to start, so it reacts late to a sudden rise.",
  },
  scalingOut: {
    term: "Scaling out",
    definition:
      "Adding more machines that share the work, also called horizontal scaling. It needs something, such as a load balancer, to spread the requests.",
  },
  scalingUp: {
    term: "Scaling up",
    definition:
      "Giving one machine more capacity, such as more cores, also called vertical scaling. Simple, but every machine has a largest size.",
  },
  singlePointOfFailure: {
    term: "Single point of failure",
    definition: "A part whose failure takes the whole system down, because nothing else can do its job.",
  },
  cache: {
    term: "Cache",
    definition:
      "A fast store that keeps copies of data that is read often, so it does not have to be fetched from the slower database every time.",
  },
  cacheHit: {
    term: "Cache hit",
    definition:
      "A lookup that finds its data in the cache. A cache miss does not, and the data has to come from the database.",
  },
  hitRate: {
    term: "Hit rate",
    definition:
      "The share of cache lookups that are hits. The higher it is, the less work reaches the database.",
  },
  cacheAside: {
    term: "Cache-aside",
    definition:
      "A common way to use a cache: the server checks the cache first and, on a miss, reads the database and stores the answer in the cache for next time.",
  },
  readReplica: {
    term: "Read replica",
    definition:
      "A copy of a database that answers reads. All writes still go to the main database (the primary), which passes every change on to its replicas.",
  },
  asyncReplication: {
    term: "Asynchronous replication",
    definition:
      "Copying changes to another database after confirming them to the user, so writes stay fast but a copy that takes over loses the changes still on their way. Synchronous replication waits for the copy before confirming, so it loses none, and every write takes longer.",
  },
  replicationLag: {
    term: "Replication lag",
    definition:
      "How far a read replica is behind the primary: the time before it has applied the latest changes.",
  },
  staleRead: {
    term: "Stale read",
    definition:
      "A read that returns old data, because the replica or copy it went to has not applied a recent change yet.",
  },
  warmup: {
    term: "Warm-up",
    definition:
      "The first seconds of a run, left out of the results while the system fills up: queues build and caches load.",
  },
  uuid: {
    term: "UUID",
    definition:
      "A 128-bit identifier that any machine can create on its own, usually mostly random, so two machines practically never pick the same one. Some versions start with the time, so they sort by when they were made.",
  },
  streamProcessing: {
    term: "Stream processing",
    definition:
      "Handling events continuously as they arrive, such as counting clicks per minute, instead of collecting them and processing a whole day at once later (batch processing).",
  },
  watermark: {
    term: "Watermark",
    definition:
      "In stream processing, the point in event time up to which a counter assumes it has seen every event. Once it passes the end of a window, that window's result is published, and events for it that arrive later are late.",
  },
  eventTime: {
    term: "Event time",
    definition:
      "When an event happened, as opposed to when it reached the system that handles it (processing time). The two differ when events are sent late, as from a phone that was offline.",
  },
  sortedSet: {
    term: "Sorted set",
    definition:
      "A set kept in order by a score, as in Redis, built on a skip list or tree. It adds or updates a member, finds a member's rank and lists the top members in a few steps each, even with millions of members.",
  },
  countMinSketch: {
    term: "Count-min sketch",
    definition:
      "A small table of counters that estimates how often each item appeared in a stream. Each item adds to one counter per row, picked by hashing; its estimate is the smallest of those counters, never too low and only sometimes too high.",
  },
  embedding: {
    term: "Embedding",
    definition:
      "A list of numbers a trained model makes from a text or picture, so that things with similar meanings get numbers that are close together. Finding similar things becomes finding close points.",
  },
  token: {
    term: "Token",
    definition:
      "The piece of text a language model reads and writes at a time: a short word or part of a longer one. Work, limits and prices for these models are usually counted in tokens.",
  },
  continuousBatching: {
    term: "Continuous batching",
    definition:
      "Writing many language-model answers on one GPU at once and giving a finished answer's place to the next waiting request right away, instead of waiting for the whole batch to finish.",
  },
  hyperLogLog: {
    term: "HyperLogLog",
    definition:
      "A sketch that estimates how many different items a stream contains, in a few kilobytes. It hashes each item and keeps, per register, the longest run of leading zero bits seen; the typical error is about 1.04 divided by the square root of the register count.",
  },
  operationalTransformation: {
    term: "Operational transformation",
    definition:
      "A way to merge edits made at the same time on shared text: an incoming edit is adjusted for the edits already applied (for example, its position moved along by text inserted before it), so every copy ends up the same.",
  },
  crdt: {
    term: "CRDT",
    definition:
      "Conflict-free replicated data type: data built so that copies can be changed independently and merged in any order with the same result, for example by giving every character its own permanent id. It needs no central server to order edits.",
  },
  timeSeries: {
    term: "Time series",
    definition:
      "A sequence of measurements of one thing over time, such as one server's CPU use every 10 seconds. A metric with labels is stored as one time series per combination of label values.",
  },
  downsampling: {
    term: "Downsampling",
    definition:
      "Replacing old, detailed measurements with summaries over longer periods, such as minute or hour averages, maximums and counts, so months of history take a small part of the space.",
  },
  lease: {
    term: "Lease",
    definition:
      "A lock that expires on its own after a set time unless its holder renews it. If the holder crashes, the lease runs out and another machine can take over, so a crash never leaves something locked forever.",
  },
  invertedIndex: {
    term: "Inverted index",
    definition:
      "For each word, the list of documents that contain it (its postings). A search reads only the lists of its words and combines them, instead of reading every document.",
  },
  searchIndex: {
    term: "Search index",
    definition:
      "Machines that keep an inverted index of data stored elsewhere, so searches by words are quick and stay off the database. It is a copy: every change must reach it before searches can find it.",
  },
  searchLag: {
    term: "Search lag",
    definition:
      "How long a change that is saved in the database stays invisible to searches, until the search index has worked it in. It is also called indexing lag.",
  },
  consumerGroup: {
    term: "Consumer group",
    definition:
      "Consumers that share the reading of a log's partitions: each partition is read by exactly one of them, so they split the work and each partition stays in order. Different groups read the same messages independently.",
  },
  offset: {
    term: "Offset",
    definition:
      "A message's position in a log partition. A consumer records the offset it has processed up to, so after a restart it carries on from there.",
  },
  orderBook: {
    term: "Order book",
    definition:
      "The list of buy and sell orders waiting for one stock, each at its limit price. A new order trades with the best-priced orders on the other side first, and among equal prices, the earliest.",
  },
  deduplication: {
    term: "Deduplication",
    definition:
      "Storing identical data only once. Chunks named by a hash of their contents make it easy: two chunks with the same name are the same, so the second is never stored or uploaded again.",
  },
  longPolling: {
    term: "Long polling",
    definition:
      "A client sends a request that the server holds open until it has something new to say, or until a timeout; the client then sends the next one. Changes arrive quickly without a stream of empty answers.",
  },
  objectStorage: {
    term: "Object storage",
    definition:
      "A service that stores files of any size by name and keeps several copies of each, at low cost. It suits photos, videos and backups, which are written once and read whole.",
  },
  evictionPolicy: {
    term: "Eviction policy",
    definition:
      "The rule by which a full cache picks what to drop when something new comes in. The most common one drops what has gone unused the longest.",
  },
  deadlock: {
    term: "Deadlock",
    definition:
      "Two or more transactions that each hold a lock another one needs, so that none can go on. Databases notice it and end one of them.",
  },
  snapshotIsolation: {
    term: "Snapshot isolation",
    definition:
      "A level at which a transaction sees all data as it was at the moment it started, whatever others change meanwhile.",
  },
  shuffle: {
    term: "Shuffle",
    definition:
      "The step of a large job in which rows change machines, so that all rows with the same key end up on one. It is often the slowest part.",
  },
  featureFlag: {
    term: "Feature flag",
    definition:
      "A setting, read while the app runs, that turns a feature on or off, for everyone or for some users. It needs no new release.",
  },
  postmortem: {
    term: "Postmortem",
    definition:
      "A written account of an outage: what happened, how it was noticed and ended, and what will change. It looks for weak spots in the system, not for someone to blame.",
  },
  multiTenancy: {
    term: "Multi-tenancy",
    definition:
      "Serving many customers, called tenants, from one system. Each sees only its own data and should not notice the others.",
  },
  gossip: {
    term: "Gossip protocol",
    definition:
      "A way for many machines to share news without a leader. Each regularly tells a few others, chosen at random, what it knows, so news reaches all of them within a few rounds.",
  },
  ddos: {
    term: "DDoS attack",
    definition:
      "A flood of traffic from many machines at once, meant to leave no room for real users. DDoS stands for distributed denial of service.",
  },
  dns: {
    term: "DNS",
    definition:
      "The system that turns names such as example.com into the addresses of servers. Its answers are kept for a set time by devices and by resolvers on the way.",
  },
  erasureCoding: {
    term: "Erasure coding",
    definition:
      "Cutting data into pieces and computing a few spare ones, so that any large enough part of them gives the data back. It survives as many failures as copies do, in much less space.",
  },
  checksum: {
    term: "Checksum",
    definition:
      "A short number computed from data and kept with it. Computing it again later shows whether the data has changed.",
  },
  apiGateway: {
    term: "API gateway",
    definition:
      "The single entry point in front of a system's services. It checks who is calling, enforces rate limits and routes each request to the right service, so the services behind it do not each have to.",
  },
  cdn: {
    term: "CDN",
    definition:
      "A content delivery network: servers in many cities that keep copies of files close to users. Requests travel a short distance to the nearest copy instead of to the origin data center.",
  },
  geohash: {
    term: "Geohash",
    definition:
      "A short text name for a rectangle on the map, where each extra character picks a smaller rectangle inside the previous one. Places in the same small rectangle share a longer prefix.",
  },
  twoPhaseCommit: {
    term: "Two-phase commit",
    definition:
      "A way to make several databases commit one change together: a coordinator asks each to prepare and promise, then tells all of them to commit only if every one agreed. A crashed coordinator can leave the others waiting with rows locked.",
  },
  saga: {
    term: "Saga",
    definition:
      "A change spread over several services as a series of local transactions, each with an action that undoes it. If a step fails, the steps already done are undone in reverse order.",
  },
  availability: {
    term: "Availability",
    definition:
      "The share of time, or of requests, in which a system works, often written in nines: 99.9% is three nines. Over a 30-day month, 99.9% allows about 43 minutes of downtime.",
  },
  sli: {
    term: "SLI (service level indicator)",
    definition:
      "A measurement of how well a service works for its users, such as the share of requests answered successfully within 300 ms.",
  },
  slo: {
    term: "SLO (service level objective)",
    definition: "A target for an SLI over a period, such as 99.9% of requests succeeding over 30 days.",
  },
  sla: {
    term: "SLA (service level agreement)",
    definition:
      "A promise to customers about a service's level, with a penalty such as a refund if it is broken. It is usually looser than the internal SLO.",
  },
  errorBudget: {
    term: "Error budget",
    definition:
      "The failure an SLO allows: with 99.9%, 0.1% of requests may fail. While budget remains a team can take risks; once it is spent, reliability work comes first.",
  },
  backpressure: {
    term: "Backpressure",
    definition:
      "Letting a busy part of a system slow down the parts that send it work, by refusing, delaying or limiting new work, instead of falling further and further behind.",
  },
  outbox: {
    term: "Outbox pattern",
    definition:
      "Saving an event in an outbox table in the same transaction as the change it describes, so both commit or neither does. A separate relay publishes unsent outbox rows to a message queue.",
  },
  oltp: {
    term: "OLTP",
    definition:
      "Online transaction processing: the many small reads and writes of a running app, such as placing an order or showing a profile, each touching a few rows.",
  },
  olap: {
    term: "OLAP",
    definition:
      "Online analytical processing: queries that summarize large amounts of data, such as sales per country this year, each scanning many rows but few columns.",
  },
  columnStore: {
    term: "Column store",
    definition:
      "A database that stores each column's values together instead of each row's. Scans of a few columns read much less, and similar values compress well; fetching one whole row is slower.",
  },
  dataWarehouse: {
    term: "Data warehouse",
    definition:
      "A separate database, usually a column store, that collects data from the production systems for analysis, so heavy reports do not slow the app.",
  },
  etl: {
    term: "ETL",
    definition:
      "Extract, transform, load: copying data out of production systems, reshaping it, and loading it into a data warehouse, in batches or continuously.",
  },
  changeDataCapture: {
    term: "Change data capture",
    definition:
      "Turning each change a database commits into an event, by reading the database's own log of changes. Other systems can then follow every change without the application publishing anything.",
  },
  linearizability: {
    term: "Linearizability",
    definition:
      "The strongest common consistency guarantee: the system behaves as if there were one copy of the data. Once a write has finished, every later read, on any replica, returns it or something newer.",
  },
  eventualConsistency: {
    term: "Eventual consistency",
    definition:
      "The guarantee that replicas end up with the same data once writes stop. Until then, a read may return an old value, with no promise of how old.",
  },
  causalConsistency: {
    term: "Causal consistency",
    definition:
      "The guarantee that a write is never seen before the writes it depends on, such as a reply before its question. Unrelated writes may appear in different orders on different replicas.",
  },
  lastWriteWins: {
    term: "Last write wins",
    definition:
      "Resolving two versions of the same data by keeping the one with the later timestamp. It is simple, but it silently discards concurrent writes, and clocks on different machines can disagree.",
  },
  versionVector: {
    term: "Version vector",
    definition:
      "A small set of counters, one per replica, stored with each version of a value. Comparing two of them shows whether one version replaced the other or both were written independently.",
  },
  hintedHandoff: {
    term: "Hinted handoff",
    definition:
      "When a replica is briefly unreachable, another machine accepts its writes with a note of who they belong to, and passes them on when the replica returns.",
  },
  merkleTree: {
    term: "Merkle tree",
    definition:
      "A tree of hashes in which each node is the hash of the nodes below it. Two machines compare trees from the top and only look further where the hashes differ, which finds differences without sending all the data.",
  },
  seed: {
    term: "Seed",
    definition:
      "A number that fixes the simulation's random choices. The same design and seed always give the same result; another seed gives another plausible run.",
  },
  elt: {
    term: "ELT",
    definition:
      "Extract, load, transform: copying raw data into the data warehouse first and reshaping it there. The raw copy stays, so a mistake in the reshaping can be fixed by running it again.",
  },
  batchJob: {
    term: "Batch job",
    definition:
      "Work done on a whole set of data at once, such as all of yesterday's orders, usually on a schedule. It is simpler to run and repeat than handling each event as it arrives, but its results are as old as the last run.",
  },
  dataPipeline: {
    term: "Data pipeline",
    definition:
      "The steps that move data from where it is made to where it is used, such as from an app's database to the reports of a data warehouse, reshaping it on the way.",
  },
  grain: {
    term: "Grain",
    definition:
      "What one row of a table stands for, such as one order or one item of an order. Adding up a value stored at another grain counts it more than once.",
  },
  normalization: {
    term: "Normalization",
    definition:
      "Storing each fact in one place, such as a customer's address in the customer's row only, so a change touches one row and copies cannot disagree.",
  },
  starSchema: {
    term: "Star schema",
    definition:
      "A layout for analysis: a large fact table with one row per thing that happened, such as an item sold, joined to small dimension tables that describe who, what, where and when.",
  },
  slowlyChangingDimension: {
    term: "Slowly changing dimension",
    definition:
      "A descriptive table whose rows change now and then, such as a customer's country. Overwriting a row (type 1) changes old reports; adding a new row with dates (type 2) keeps them as they were.",
  },
  summaryTable: {
    term: "Summary table",
    definition:
      "A table of results worked out in advance, such as sales per day and country, so a report reads a few rows instead of adding up millions. It must be refreshed when the data behind it changes.",
  },
  sortKey: {
    term: "Sort key",
    definition:
      "In many NoSQL databases, the part of a key that orders the items sharing a partition key, such as a message's time within its conversation, so a range of them is read together.",
  },
  datePartition: {
    term: "Partition by date",
    definition:
      "Storing a large table as separate pieces, one for each day or hour. A query for one week reads seven pieces instead of everything, and a day can be replaced without touching the rest.",
  },
  orchestration: {
    term: "Orchestration",
    definition:
      "Running the jobs of a data pipeline in the right order: each starts when the ones it depends on have succeeded, is retried when it fails, and can be run again for a past day.",
  },
  freshness: {
    term: "Freshness",
    definition:
      "How old the newest data in a report or table is. A target for it, such as under an hour, decides whether data must be streamed or can be loaded in batches.",
  },
  tls: {
    term: "TLS",
    definition:
      "The protocol that encrypts a connection and proves which server is at the other end; HTTPS is HTTP over TLS. Setting it up costs a round trip before the first request, on top of the one for the connection itself.",
  },
  grpc: {
    term: "gRPC",
    definition:
      "A way for services to call each other's functions, with a shared definition of every message and a compact binary format, over HTTP/2. It suits calls between a company's own services.",
  },
  graphql: {
    term: "GraphQL",
    definition:
      "An API style where the client writes exactly which fields it wants, across several kinds of data, in one request. It saves round trips and unused data, and makes the cost of a request harder for the server to predict.",
  },
  serverSentEvents: {
    term: "Server-sent events (SSE)",
    definition:
      "An HTTP response that stays open while the server sends messages down it one by one. It goes one way, from server to client, and browsers reconnect by themselves.",
  },
  layer4Balancing: {
    term: "Layer 4 load balancing",
    definition:
      "Sharing out connections without looking inside them: every request on a connection goes to the same server. A layer 7 load balancer reads the requests and can send each one to a different server.",
  },
  authorization: {
    term: "Authorization",
    definition:
      "Deciding whether a known user may do something, such as open one particular order. Authentication comes before it and establishes who the user is.",
  },
  passwordHash: {
    term: "Password hash",
    definition:
      "A value computed from a password and a random salt that cannot practically be turned back into the password. It is slow to compute on purpose, so that guessing passwords from a stolen copy takes too long.",
  },
  oauth: {
    term: "OAuth",
    definition:
      "A standard way to let an app act for a user at another service without seeing the user's password. OpenID Connect builds on it to tell the app who the user is.",
  },
  monolith: {
    term: "Monolith",
    definition:
      "An application that is built and released as a whole. It can still run as many copies behind a load balancer.",
  },
  microservices: {
    term: "Microservices",
    definition:
      "An application split into small services that are released separately, keep their own data and call each other over the network.",
  },
  serviceDiscovery: {
    term: "Service discovery",
    definition:
      "How a service finds the current addresses of another one by its name, although copies come and go. Copies that fail their health checks are left out.",
  },
  signedToken: {
    term: "Signed token",
    definition:
      "A piece of text that says who a user is and until when, signed by the service that logged them in, such as a JWT. Any server with the key can check it without a lookup, but it stays valid until it expires.",
  },
} as const satisfies Record<string, GlossaryEntry>;

export type GlossaryId = keyof typeof GLOSSARY;

/** A piece of text with glossary terms and emphasis marked, split for display. */
export type RichTextPart =
  | { kind: "text"; text: string }
  | { kind: "strong"; text: string }
  | { kind: "term"; text: string; id: string; strong?: true };

/**
 * Splits content text into plain text, `**emphasis**` and `[[term]]` or `[[term|shown words]]`
 * references. A term may stand inside emphasis. Term ids are not checked here; the content tests check that
 * every id exists.
 */
export function parseRichText(text: string): RichTextPart[] {
  const parts: RichTextPart[] = [];
  const pattern = /\[\[([A-Za-z0-9]+)(?:\|([^\]]+))?\]\]|\*\*([^*]+)\*\*/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) parts.push({ kind: "text", text: text.slice(last, match.index) });
    if (match[3] !== undefined) {
      for (const part of parseRichText(match[3]))
        parts.push(part.kind === "term" ? { ...part, strong: true } : { kind: "strong", text: part.text });
    } else {
      const id = match[1]!;
      const entry = (GLOSSARY as Record<string, GlossaryEntry>)[id];
      parts.push({ kind: "term", id, text: match[2] ?? entry?.term.toLowerCase() ?? id });
    }
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push({ kind: "text", text: text.slice(last) });
  return parts;
}

/** Every term id a piece of text refers to. */
export function termsIn(text: string): string[] {
  return parseRichText(text).flatMap((part) => (part.kind === "term" ? [part.id] : []));
}
