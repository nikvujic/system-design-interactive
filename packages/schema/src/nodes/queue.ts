import { z } from "zod";
import { field, NodeBase } from "./parts";

/**
 * A message queue: servers hand it work to do later, and workers take that work from it, oldest
 * first. Handing work over and taking it are instant; a full queue refuses new work.
 */
export const QueueNodeSchema = z.object({
  ...NodeBase,
  type: z.literal("queue"),
  /** Jobs it can hold waiting for a worker; beyond this, new jobs are refused. */
  maxDepth: z
    .number()
    .int()
    .min(1)
    .max(10_000_000)
    .meta(
      field({
        title: "Max depth",
        unit: "jobs",
        description:
          "Jobs that can wait for a worker. When the queue is full, new jobs are refused, and so are the requests that tried to add them.",
      }),
    ),
  /** How many more times a failed job is tried before it is given up. */
  retries: z
    .number()
    .int()
    .min(0)
    .max(10)
    .default(0)
    .meta(
      field({
        title: "Retries",
        unit: "per job",
        description:
          "How many more times a job is tried after something it called refused or failed it. After that it is given up; real systems keep such jobs in a dead-letter queue. 0: a failed job is lost at once.",
      }),
    ),
  /** The wait before a job's first retry; it doubles for each one after. */
  retryDelayMs: z
    .number()
    .int()
    .min(0)
    .max(60_000)
    .default(1000)
    .meta(
      field({
        title: "First retry after",
        unit: "ms",
        description:
          "How long a failed job waits before its first retry. The wait doubles for each retry after that. Only matters with retries.",
      }),
    ),
});

export type QueueNode = z.infer<typeof QueueNodeSchema>;
