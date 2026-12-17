import { z } from "zod";

/**
 * A target a design must meet, measured after the warm-up: the value must stay below `max`. Latency
 * (at the clients) is in milliseconds, the error rate is a share from 0 to 1, cost is dollars per
 * month, and the job wait is the longest any queued job waited for a worker, in milliseconds.
 */
export const TargetSchema = z.object({
  metric: z.enum(["latencyP99Ms", "errorRate", "monthlyCost", "jobWaitMs"]),
  max: z.number().positive(),
});

export type Target = z.infer<typeof TargetSchema>;
export type TargetMetric = Target["metric"];
