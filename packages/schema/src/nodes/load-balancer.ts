import { z } from "zod";
import { DnsWeight, field, NodeBase, RegionLocation } from "./parts";

export const LoadBalancerNodeSchema = z.object({
  ...NodeBase,
  type: z.literal("load_balancer"),
  algorithm: z
    .enum(["round_robin", "least_connections"])
    .default("round_robin")
    .meta(
      field({
        title: "Algorithm",
        description:
          "Round robin: each target gets the next request in turn. Least connections: each request goes to the target with the fewest requests still in progress from this load balancer, so slower or smaller targets get fewer.",
      }),
    ),
  /** How often the load balancer asks each server whether it is up; 0 never asks. */
  healthCheckIntervalMs: z
    .number()
    .int()
    .min(0)
    .max(60_000)
    .default(0)
    .meta(
      field({
        title: "Health check every",
        unit: "ms",
        description:
          "How often the load balancer checks that each server answers. A server that fails enough checks in a row gets no more requests until it passes one again. 0: no health checks, so a crashed server keeps getting its share.",
      }),
    ),
  /** Failed health checks in a row before a server gets no more requests. */
  unhealthyAfter: z
    .number()
    .int()
    .min(1)
    .max(10)
    .default(2)
    .meta(
      field({
        title: "Out after failed checks",
        description:
          "How many health checks in a row a server must fail before the load balancer stops sending to it. One is quickest, but a single slow answer would then take a healthy server out. Only matters with health checks.",
      }),
    ),
  /** Errors in a row from a target before it is taken out for a while (outlier detection); 0 never. */
  ejectAfterErrors: z
    .number()
    .int()
    .min(0)
    .max(20)
    .default(0)
    .meta(
      field({
        title: "Out after errors in a row",
        description:
          "Outlier detection: the load balancer watches the answers to the requests it sends, and a target that answers this many with an error in a row gets no requests for a while. It needs no health checks, and it also catches a server that is up but failing, such as one so slow its queue is full. Errors take a server out only while fewer than half are out, so a fault further down that makes every server fail does not empty the rotation. 0: off.",
      }),
    ),
  /** How long a target taken out by outlier detection stays out. */
  ejectForSeconds: z
    .number()
    .int()
    .min(1)
    .max(300)
    .default(10)
    .meta(
      field({
        title: "Out for",
        unit: "s",
        description:
          "How long a target taken out for errors gets no requests. Then it gets its share again, and goes out again if it is still failing. Only matters when errors take targets out.",
      }),
    ),
  location: RegionLocation,
  dnsWeight: DnsWeight,
});

export type LoadBalancerNode = z.infer<typeof LoadBalancerNodeSchema>;
