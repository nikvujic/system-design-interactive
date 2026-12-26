import { z } from "zod";
import { field, NodeBase, RegionLocation, ServiceTimeSchema } from "./parts";

/**
 * A serverless function: the provider runs one instance per request in progress, starts new ones on
 * demand (a cold start), keeps idle ones warm for a while, and bills per request and per second of run
 * time rather than per machine.
 */
export const FunctionNodeSchema = z.object({
  ...NodeBase,
  type: z.literal("function"),
  serviceTime: ServiceTimeSchema.meta(
    field({
      title: "Run time",
      description:
        "How long one request's work takes on a warm instance, not counting a cold start or waiting for the database.",
    }),
  ),
  /** Instances running at once; a request beyond them is refused (throttled). */
  maxConcurrency: z
    .number()
    .int()
    .min(1)
    .max(3000)
    .default(1000)
    .meta(
      field({
        title: "Most at once",
        unit: "instances",
        description:
          "The limit on instances running at the same time, one request each. A request that finds them all busy is refused at once (throttled); nothing waits in a queue.",
      }),
    ),
  coldStartMs: z
    .number()
    .int()
    .min(0)
    .max(10_000)
    .default(500)
    .meta(
      field({
        title: "Cold start",
        unit: "ms",
        description:
          "How long a new instance takes to start before it can run a request: loading the code and setting up connections. A request that finds no idle warm instance waits this long first.",
      }),
    ),
  keepWarmSeconds: z
    .number()
    .int()
    .min(1)
    .max(3600)
    .default(300)
    .meta(
      field({
        title: "Kept warm for",
        unit: "s",
        description:
          "How long the provider keeps an idle instance before shutting it down. A request that arrives while one is idle and warm starts at once.",
      }),
    ),
  alwaysWarm: z
    .number()
    .int()
    .min(0)
    .max(1000)
    .default(0)
    .meta(
      field({
        title: "Always warm",
        unit: "instances",
        description:
          "Instances kept running whether used or not (provisioned concurrency), so the first requests of a rise skip the cold start. They are paid for all the time.",
      }),
    ),
  location: RegionLocation,
});
