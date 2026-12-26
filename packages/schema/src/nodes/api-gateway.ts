import { z } from "zod";
import { DnsWeight, field, NodeBase, RegionLocation } from "./parts";

/**
 * An API gateway: the one entry point in front of a system's servers. It can refuse requests above a
 * rate limit, adds a little work of its own to every request (checking who is calling, routing), and
 * passes the rest to its targets in turn.
 */
export const ApiGatewayNodeSchema = z.object({
  ...NodeBase,
  type: z.literal("api_gateway"),
  /** Requests per second it lets through, refilling a token bucket; 0 means no limit. */
  rateLimitPerSecond: z
    .number()
    .int()
    .min(0)
    .max(1_000_000)
    .meta(
      field({
        title: "Rate limit",
        unit: "req/s",
        description:
          "Requests per second it lets through for all users together; the rest are refused at once, before they reach any server. 0: no limit.",
      }),
    ),
  /** Requests it lets through at once after a quiet spell: the token bucket's size. */
  burst: z
    .number()
    .int()
    .min(1)
    .max(1_000_000)
    .meta(
      field({
        title: "Burst",
        unit: "requests",
        description:
          "How many requests can go through in a quick bunch after a quieter moment, above the steady rate (the size of the token bucket). Only matters with a rate limit.",
      }),
    ),
  /** Time it spends on every request, such as checking who is calling; it adds latency but no limit. */
  overheadMs: z
    .number()
    .min(0)
    .max(100)
    .meta(
      field({
        title: "Overhead",
        unit: "ms",
        description:
          "Time the gateway spends on every request, such as checking the caller's key and picking a route. It adds to latency; gateways scale out, so it does not run out of room.",
      }),
    ),
  location: RegionLocation,
  dnsWeight: DnsWeight,
});

export type ApiGatewayNode = z.infer<typeof ApiGatewayNodeSchema>;
