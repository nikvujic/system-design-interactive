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
 * searches, in milliseconds.
 */
export const TargetSchema = z.object({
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
  ]),
  max: z.number().positive(),
});

export type Target = z.infer<typeof TargetSchema>;
export type TargetMetric = Target["metric"];
