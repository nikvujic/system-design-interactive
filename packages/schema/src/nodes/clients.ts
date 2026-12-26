import { z } from "zod";
import { field, LOCATION_LABELS, LOCATIONS, NodeBase } from "./parts";

export const ClientsNodeSchema = z.object({
  ...NodeBase,
  type: z.literal("clients"),
  /** Average request rate, with random (Poisson) arrivals. */
  requestsPerSecond: z
    .number()
    .positive()
    .max(1_000_000)
    .meta(
      field({
        title: "Requests per second",
        unit: "req/s",
        description:
          "Average requests sent by all users together. They arrive at random moments, not evenly.",
      }),
    ),
  /** How many different data items requests ask for. Decides, with the skew, how well a cache works. */
  dataItems: z
    .number()
    .int()
    .min(1)
    .max(1_000_000)
    .default(100_000)
    .meta(
      field({
        title: "Data items",
        unit: "items",
        description:
          "How many different things users ask for, such as products or posts. Only matters with a cache or read replicas.",
      }),
    ),
  /** Zipf exponent of item popularity. */
  popularitySkew: z
    .number()
    .min(0)
    .max(3)
    .default(1)
    .meta(
      field({
        title: "Popularity skew",
        description:
          "0: every item is equally popular. Around 1: a few items get most of the requests, as is common on real sites. Only matters with a cache or read replicas.",
      }),
    ),
  /** Share of requests that change data; the rest read it. */
  writeShare: z
    .number()
    .min(0)
    .max(1)
    .meta(
      field({
        title: "Write share",
        description:
          "Share of requests that change data, from 0 to 1 (0.1 is 10%), such as placing an order. The rest only read. Only matters with a database.",
      }),
    ),
  /** Share of the reads that search by words instead of reading one item. */
  searchShare: z
    .number()
    .min(0)
    .max(1)
    .default(0)
    .meta(
      field({
        title: "Search share",
        description:
          "Share of the reads that search the data by words, from 0 to 1, such as typing in a search box. A search index answers them; without one, the database reads through its rows for each. Caches do not hold their answers. Only matters with a database or a search index.",
      }),
    ),
  /** Time a request spends traveling between the users and the servers and back. */
  networkRoundTripMs: z
    .number()
    .int()
    .min(0)
    .max(1000)
    .default(0)
    .meta(
      field({
        title: "Network round trip",
        unit: "ms",
        description:
          "Time a request spends traveling from the users to the servers' data center and back, added to every request's latency. 0: the users are right next to it. Users in the same country are often 10 to 40 ms away; users on another continent 100 to 250 ms.",
      }),
    ),
  /** How long a user's app waits for an answer before giving up; 0 waits for ever. */
  timeoutMs: z
    .number()
    .int()
    .min(0)
    .max(60_000)
    .default(0)
    .meta(
      field({
        title: "Timeout",
        unit: "ms",
        description:
          "How long the app waits for an answer before giving up and counting the request as failed (and retrying it, with retries). The servers do not know and keep working on it. 0: wait for ever.",
      }),
    ),
  /** How many more times a client sends a request that failed. */
  retries: z
    .number()
    .int()
    .min(0)
    .max(5)
    .default(0)
    .meta(
      field({
        title: "Retries",
        description:
          "How many more times a user's app sends a request that failed, before showing the error. Latency is counted from the first try, and only the last try decides whether the request failed.",
      }),
    ),
  /** The wait before the first retry. */
  retryDelayMs: z
    .number()
    .min(1)
    .max(10_000)
    .default(100)
    .meta(
      field({
        title: "Retry delay",
        unit: "ms",
        description:
          "How long the app waits after a failure before the first retry. Only matters with retries.",
      }),
    ),
  /** How the wait changes from one retry to the next. */
  retryBackoff: z
    .enum(["fixed", "exponential", "exponential_with_jitter"])
    .default("fixed")
    .meta(
      field({
        title: "Backoff",
        description:
          "Fixed: every retry waits the retry delay. Exponential: each wait is twice the one before. Exponential with jitter: each wait is a random time from zero up to that doubled wait, so apps that failed together do not all retry together. Only matters with retries.",
      }),
    ),
  /** Where the users are; with a located region, decides their travel time to it. */
  location: z
    .enum(LOCATIONS)
    .default("none")
    .meta(
      field({
        title: "Location",
        choices: LOCATION_LABELS,
        description:
          "Where these users are. When what they connect to has a location too, their travel time is the round trip between the two places, in place of the network round trip: about 20 ms within one, 90 ms between North America and Europe, 150 ms between North America and Asia and 170 ms between Europe and Asia (initial estimates).",
      }),
    ),
  /** Share of the events that reach the servers some time after they happened. */
  lateShare: z
    .number()
    .min(0)
    .max(1)
    .default(0)
    .meta(
      field({
        title: "Late events",
        description:
          "Share of the events that are sent some time after they happened, from 0 to 1, as from phones that were offline. Only matters with workers that count a stream's events in windows.",
      }),
    ),
  /** How long after they happened those events are sent, on average. */
  lateBySeconds: z
    .number()
    .positive()
    .max(3600)
    .default(10)
    .meta(
      field({
        title: "Late by",
        unit: "s",
        description:
          "How long after they happened the late events are sent, on average. Most are sent sooner and a few much later. Only matters with late events.",
      }),
    ),
});

export type ClientsNode = z.infer<typeof ClientsNodeSchema>;
