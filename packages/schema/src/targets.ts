import { z } from "zod";

/**
 * A target a design must meet, measured after the warm-up: the value must stay below `max`. Latency
 * (at the clients) is in milliseconds, the error rate is a share from 0 to 1, cost is dollars per
 * month, the job wait is the longest any queued job waited for a worker, in milliseconds, and the job
 * error rate is the share of jobs whose work failed after they left the queue, from 0 to 1. Stale reads
 * are the share of database reads that returned out-of-date data from a read replica or a NoSQL database's copy, from 0 to 1. Went
 * without is the share of calls to external services their requests can go without that brought no answer.
 * Lost writes count the writes users were told were saved that a database copy never got before it took
 * over from its source, over the whole run. Search lag is the longest a saved change took to show up in
 * searches, in milliseconds. Late dropped is the share of a stream's events left out of the counts of their
 * windows for coming too late, from 0 to 1, and the result delay the longest from a window's end until its
 * count was out, in milliseconds; both need workers that count in windows.
 *
 * With `clients`, a limit on the job wait counts only the jobs that the requests of that clients node caused.
 */
export const TargetSchema = z
  .object({
    metric: z.enum([
      "latencyP99Ms",
      "errorRate",
      "monthlyCost",
      "jobWaitMs",
      "jobErrorRate",
      "staleReadShare",
      "wentWithoutShare",
      "lostWrites",
      "searchLagMs",
      "lateDroppedShare",
      "resultDelayMs",
    ]),
    max: z.number().positive(),
    clients: z.string().min(1).optional(),
  })
  .refine((target) => target.clients === undefined || target.metric === "jobWaitMs", {
    message: "Only the job wait can be measured for some users alone",
    path: ["clients"],
  });

/** A target people set for a design of their own, in the Sandbox: always for all users together. */
export const OwnTargetSchema = z.object({ metric: TargetSchema.shape.metric, max: TargetSchema.shape.max });

export type Target = z.infer<typeof TargetSchema>;
export type TargetMetric = Target["metric"];
