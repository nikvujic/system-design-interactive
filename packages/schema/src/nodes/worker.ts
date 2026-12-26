import { z } from "zod";
import { field, NodeBase, ServiceTimeSchema } from "./parts";

/**
 * A worker: takes jobs from a queue and does them, one per core at a time. A job keeps its core
 * until it is completely done, including a write to the database, as a worker thread does.
 */
export const WorkerNodeSchema = z.object({
  ...NodeBase,
  type: z.literal("worker"),
  cores: z
    .number()
    .int()
    .min(1)
    .max(256)
    .meta(
      field({
        title: "Cores",
        description: "Jobs done at the same time, one per core. A job holds its core until it is finished.",
      }),
    ),
  serviceTime: ServiceTimeSchema.meta(
    field({
      title: "Job time",
      description:
        "How long one job takes to process, not counting waiting in the queue or for the database.",
    }),
  ),
  /** How often it runs; 0 keeps it always on. */
  runEverySeconds: z
    .number()
    .int()
    .min(0)
    .max(3600)
    .default(0)
    .meta(
      field({
        title: "Run every",
        unit: "s",
        description:
          "Runs as a batch job this often: each run works through what had come by then and stops, and only the time it runs is paid for. 0: always on, taking work as it comes. A run that is due while the last one is still going is left out.",
      }),
    ),
  /** How long its machine takes to start before each run; paid for too. */
  startupSeconds: z
    .number()
    .min(0)
    .max(600)
    .default(30)
    .meta(
      field({
        title: "Startup",
        unit: "s",
        description:
          "How long each run takes to start before it does any work: getting a machine and loading the program. It is paid for like the rest of the run. Only matters when running on a schedule.",
      }),
    ),
  /** The length of the windows of time it counts a stream's events in; 0 counts in none. */
  windowSeconds: z
    .number()
    .int()
    .min(0)
    .max(3600)
    .default(0)
    .meta(
      field({
        title: "Window",
        unit: "s",
        description:
          "Counts a stream's events per window of this length, by when each event happened: 60 gives a count for every minute. 0: no windows. Only matters when reading a stream.",
      }),
    ),
  /** How long after a window's end it waits for late events before its count is published. */
  waitForLateSeconds: z
    .number()
    .min(0)
    .max(3600)
    .default(0)
    .meta(
      field({
        title: "Wait for late events",
        unit: "s",
        description:
          "How long after a window ends its count stays open for events that come late. Then the count is published, and events of that window that come later are dropped. Waiting longer loses fewer events and makes every result later. Only matters with a window.",
      }),
    ),
});

export type WorkerNode = z.infer<typeof WorkerNodeSchema>;
