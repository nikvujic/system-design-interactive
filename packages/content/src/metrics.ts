/**
 * What each number in the interface means, in plain words. The interface shows these when someone
 * asks about a number ("explain this number"); the text lives here, not in UI components.
 */
export interface MetricExplanation {
  /** The name shown next to the number. */
  term: string;
  /** What the number measures. One or two sentences. */
  definition: string;
  /** What it tells you about the design, or what usually changes it. One or two sentences. */
  consequence: string;
}

export const METRICS = {
  latencyP99: {
    term: "Latency p99",
    definition:
      "How long requests take, counting all but the slowest 1%: 99 of every 100 requests finish within this time.",
    consequence:
      "It shows what your unluckiest users wait for. It climbs well before servers are fully busy, because requests start waiting in queues.",
  },
  errorRate: {
    term: "Error rate",
    definition:
      "The share of requests that failed, over the last few seconds of simulated time. A request fails when a server, cache or database has no room left for it and turns it away.",
    consequence:
      "Errors usually mean some component is saturated. Find the node marked Saturated and give it more capacity.",
  },
  throughput: {
    term: "Throughput",
    definition: "Requests completed per second, over the last few seconds of simulated time.",
    consequence:
      "When it falls below the traffic being sent, the difference is failing. Throughput cannot grow past the capacity of the busiest component.",
  },
  cost: {
    term: "Cost",
    definition:
      "What the design's machines would cost per month at representative prices, from each component's size.",
    consequence:
      "Data sent to users and fees per request come on top: with nothing selected, the Inspect tab estimates them. Use this number to compare designs.",
  },
  utilization: {
    term: "Busy",
    definition:
      "The share of time a component's cores spent working, over the last few seconds of simulated time.",
    consequence:
      "From about 70% requests start to queue and latency rises; from 90% the queue grows quickly and requests may be turned away.",
  },
  queue: {
    term: "Queue",
    definition: "Requests waiting for a free core, and how many can wait before new ones are turned away.",
    consequence:
      "A queue that keeps filling means requests arrive faster than the component can finish them.",
  },
  hitRate: {
    term: "Hit rate",
    definition: "The share of cache lookups that found their data, so the database did not have to be asked.",
    consequence:
      "A higher hit rate takes more load off the database. A bigger cache raises it, and writes lower it because they remove items.",
  },
  replicationLag: {
    term: "Replication lag",
    definition:
      "How far behind the read replicas are: the age of the oldest change they have not applied yet.",
    consequence:
      "While a replica lags, reads sent to it can return data that a recent write has already changed.",
  },
  jobAge: {
    term: "Oldest job",
    definition:
      "How long ago the oldest unfinished job in the queue came. A job that failed and is due to be tried again counts too, from when it first came.",
    consequence:
      "Users do not wait for queued jobs, so late work shows up here first, not in errors or latency. If it keeps climbing while jobs wait for a worker, the workers cannot keep up; if none wait, jobs are failing and being tried again.",
  },
  failedJobs: {
    term: "Failed jobs",
    definition:
      "The share of jobs whose work failed after a worker took them, for example because the database refused the write.",
    consequence:
      "Users were answered when the job was queued, so they never see these failures: the work is simply lost. Workers that open more connections than the database accepts are a common cause.",
  },
  staleReads: {
    term: "Stale reads",
    definition:
      "The share of reads that returned old data because the copy they asked had not applied a recent change.",
    consequence:
      "More read replicas share the reads, so each one keeps up better and fewer reads are stale. In a NoSQL database, reads and writes that together ask more copies than there are never miss a confirmed write.",
  },
  wentWithout: {
    term: "Went without",
    definition:
      "The share of calls to a service requests can go without that brought no answer: they failed, took too long, or were not made because the circuit breaker was open.",
    consequence:
      "Users still get their page, only without the extra. During an outage this cannot be avoided; afterwards it should fall back to zero quickly.",
  },
  searchLag: {
    term: "Search lag",
    definition:
      "How long the oldest change the database has saved but searches cannot find yet has waited for the search index. A check counts the longest any change took.",
    consequence:
      "The index works changes in between searches, so it falls behind when both together are more than it can do. More shards split the changes; more copies do not, since every copy works in every change.",
  },
  lostWrites: {
    term: "Writes lost",
    definition:
      "Writes users were told were saved that a copy of a database never got, because it took over from its source while they were still on their way. Counted since the run started.",
    consequence:
      "Those users saved something that is now gone. A copy that waits longer before taking over loses none when its source comes back in time; a synchronous copy loses none at all, but every write waits for it.",
  },
  lateDropped: {
    term: "Late events dropped",
    definition:
      "The share of a stream's events left out of the count of their window, because they came after it was published.",
    consequence:
      "Each dropped event makes a published count too low. Waiting longer after a window ends drops fewer, and makes every result later by as much.",
  },
  resultDelay: {
    term: "Result delay",
    definition:
      "How long after a window of time ended its count was published: the wait for late events, plus the time the workers still needed to read what came before. A check counts the longest.",
    consequence:
      "A shorter wait gives fresher results and drops more late events. When the delay grows well beyond the wait, the workers are behind, and only more reading helps.",
  },
} as const satisfies Record<string, MetricExplanation>;

export type MetricId = keyof typeof METRICS;
