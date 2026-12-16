import { z } from "zod";

/**
 * A target a design must meet, measured at the clients after the warm-up: the value must stay below
 * `max`. Latency is in milliseconds, the error rate is a share from 0 to 1, and cost is dollars per month.
 */
export const TargetSchema = z.object({
  metric: z.enum(["latencyP99Ms", "errorRate", "monthlyCost"]),
  max: z.number().positive(),
});

export type Target = z.infer<typeof TargetSchema>;
export type TargetMetric = Target["metric"];
