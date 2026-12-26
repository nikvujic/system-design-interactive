import { z } from "zod";
import { field, NodeBase } from "./parts";

/**
 * Sends users to a region whose health checks pass: the first in the order of its connections (a primary
 * and backups), or the one nearest the users. Users' devices keep its answer for the time to live, so
 * after a switch some still go to the old region for a while.
 */
export const DnsNodeSchema = z.object({
  ...NodeBase,
  type: z.literal("dns"),
  routing: z
    .enum(["failover", "nearest", "weighted"])
    .default("failover")
    .meta(
      field({
        title: "Routing",
        choices: { failover: "Failover", nearest: "Nearest region", weighted: "Weighted" },
        description:
          "Failover: everyone goes to the first region that passes its checks, in the order of its connections. Nearest region: users go to the passing region closest to them, by the Location of the users and of each region; regions without a location come after the located ones. Weighted: users are shared out among the passing regions by each region's DNS weight.",
      }),
    ),
  healthCheckIntervalMs: z
    .number()
    .int()
    .min(1000)
    .max(300_000)
    .default(10_000)
    .meta(
      field({
        title: "Health check every",
        unit: "ms",
        description:
          "How often it checks that each region answers: that some server behind it is up and taking requests.",
      }),
    ),
  unhealthyAfter: z
    .number()
    .int()
    .min(1)
    .max(10)
    .default(3)
    .meta(
      field({
        title: "Switch after failed checks",
        description: "Failed checks in a row before it sends users to the next region instead.",
      }),
    ),
  ttlSeconds: z
    .number()
    .int()
    .min(0)
    .max(86_400)
    .default(300)
    .meta(
      field({
        title: "Time to live (TTL)",
        unit: "s",
        description:
          "How long users' devices and their providers keep an answer before asking again. After a switch, users with an older answer keep going to the old region until it runs out. Shorter moves them sooner, at the price of more lookups.",
      }),
    ),
});

export type DnsNode = z.infer<typeof DnsNodeSchema>;
