import { z } from "zod";
import { CalledLocation, field, NodeBase, ServiceTimeSchema } from "./parts";

/**
 * A service run by someone else that servers and workers call over the internet, such as a payment or
 * email provider. It has room for any number of calls but may be slow, refuse calls above an agreed
 * rate, or fail, and nothing in the design can make it faster.
 */
export const ExternalServiceNodeSchema = z.object({
  ...NodeBase,
  type: z.literal("external_service"),
  responseTime: ServiceTimeSchema.meta(
    field({
      title: "Response time",
      description: "How long it takes to answer a call, including the trip there and back.",
    }),
  ),
  /** Calls per second it accepts, with a burst of one second's worth; 0 means no limit. */
  rateLimitPerSecond: z
    .number()
    .int()
    .min(0)
    .max(1_000_000)
    .default(0)
    .meta(
      field({
        title: "Rate limit",
        unit: "calls/s",
        description:
          "Calls per second it accepts from you; it refuses the rest at once, and the work that made them fails. 0: no limit.",
      }),
    ),
  /** Share of accepted calls that end in an error, from 0 to 1. */
  failureShare: z
    .number()
    .min(0)
    .max(1)
    .default(0)
    .meta(
      field({
        title: "Failing calls",
        description:
          "The share of calls it answers with an error, such as 0.05 for one in twenty. Set it to 1 to see what an outage does.",
      }),
    ),
  /** How long callers wait for an answer before they give up and fail; 0 means as long as it takes. */
  timeoutMs: z
    .number()
    .int()
    .min(0)
    .max(600_000)
    .default(0)
    .meta(
      field({
        title: "Callers give up after",
        unit: "ms",
        description:
          "How long your servers and workers wait for an answer, counting the travel there and back when the service is in another place. After that the call counts as failed and they move on; a wait shorter than the round trip still lasts the round trip. 0: they wait as long as it takes.",
      }),
    ),
  /** What a failed, refused or skipped call means for the request or job that made it. */
  onFailure: z
    .enum(["fail_request", "go_without"])
    .default("fail_request")
    .meta(
      field({
        title: "When a call fails",
        description:
          "Fail request: the request or job that made the call fails too, as it must for a payment. Go without: it carries on as if the answer were not needed, such as a page shown without its recommendations.",
      }),
    ),
  /** Calls that must fail in a row before callers stop calling for a while; 0 means they never stop. */
  breakerFailures: z
    .number()
    .int()
    .min(0)
    .max(10_000)
    .default(0)
    .meta(
      field({
        title: "Circuit breaker after",
        unit: "failures in a row",
        description:
          "After this many calls in a row failed or took too long, your servers stop calling for a while, and each call counts as failed at once. Then they let one call through: if it works, they go back to calling. 0: they never stop calling.",
      }),
    ),
  /** How long callers stay away once the breaker opened, before trying one call. */
  breakerOpenMs: z
    .number()
    .int()
    .min(1)
    .max(600_000)
    .default(5000)
    .meta(
      field({
        title: "Breaker stays open for",
        unit: "ms",
        description:
          "How long your servers stay away before they try one call again. Only matters with a circuit breaker.",
      }),
    ),
  location: CalledLocation,
});

export type ExternalServiceNode = z.infer<typeof ExternalServiceNodeSchema>;
