import { z } from "zod";
import { type Design, formatPath } from "./design";

/**
 * A change in the traffic one clients node (or every clients node) sends, at a moment of the
 * scenario. With `rampSeconds`, the rate moves in a straight line from its value at `atSeconds` to
 * the new one over that time; without, it changes at once.
 */
export const TrafficEventSchema = z.object({
  atSeconds: z.number().min(0),
  /** The clients node whose traffic changes; every clients node when left out. */
  clients: z.string().min(1).optional(),
  requestsPerSecond: z.number().min(0).max(1_000_000),
  rampSeconds: z.number().min(0).max(3600).default(0),
});

/**
 * A time during which an external service answers no calls, or a server is crashed. Calls made to a
 * service meanwhile wait until it is back, or until their callers give up. A crashed server loses the
 * requests inside it and refuses new ones until it is back.
 */
export const OutageSchema = z.object({
  node: z.string().min(1),
  atSeconds: z.number().min(0),
  durationSeconds: z.number().min(0.1),
  /**
   * When set, the node does not go down but takes this many times as long for each request or call: a
   * slow disk, a busy neighbour, a long pause. Servers, databases without shards and external services can
   * be slowed.
   */
  slowerBy: z.number().min(2).max(100).optional(),
});

/**
 * What a scenario leaves after an outage. Requests still open when a run ends are not counted, so those
 * that waited for the service need time to finish, or the outage would look harmless. Enough for a service
 * that answers within a few seconds; a slower one needs more.
 */
const AFTER_OUTAGE_SECONDS = 5;

/**
 * A script over simulated time: how long a run lasts, how much of the start is left out of the
 * results while the system fills up, how the traffic changes along the way, and which external services
 * and servers go down. The design's own request rates apply until the first event.
 */
export const ScenarioSchema = z
  .object({
    name: z.string().min(1),
    durationSeconds: z.number().positive().max(3600),
    warmupSeconds: z.number().min(0).default(0),
    events: z.array(TrafficEventSchema).default([]),
    outages: z.array(OutageSchema).default([]),
  })
  .superRefine((scenario, ctx) => {
    if (scenario.warmupSeconds >= scenario.durationSeconds) {
      ctx.addIssue({
        code: "custom",
        path: ["warmupSeconds"],
        message: "The warm-up must end before the scenario does",
      });
    }
    scenario.outages.forEach((outage, i) => {
      const left = scenario.durationSeconds - outage.atSeconds - outage.durationSeconds;
      // In whole microseconds, the engine's unit, so that rounding does not refuse an exact fit.
      if (Math.round(left * 1e6) < AFTER_OUTAGE_SECONDS * 1e6) {
        ctx.addIssue({
          code: "custom",
          path: ["outages", i, "durationSeconds"],
          message: `An outage must end at least ${AFTER_OUTAGE_SECONDS} seconds before the scenario does`,
        });
      }
      const overlaps = scenario.outages
        .slice(0, i)
        .some(
          (other) =>
            other.node === outage.node &&
            other.atSeconds < outage.atSeconds + outage.durationSeconds &&
            outage.atSeconds < other.atSeconds + other.durationSeconds,
        );
      if (overlaps) {
        ctx.addIssue({
          code: "custom",
          path: ["outages", i, "atSeconds"],
          message: "Outages of the same component must not overlap",
        });
      }
    });
    scenario.events.forEach((event, i) => {
      if (event.rampSeconds > 0 && event.atSeconds + event.rampSeconds > scenario.durationSeconds) {
        ctx.addIssue({
          code: "custom",
          path: ["events", i, "rampSeconds"],
          message: "A ramp must finish by the end of the scenario",
        });
      }
      if (event.atSeconds >= scenario.durationSeconds) {
        ctx.addIssue({
          code: "custom",
          path: ["events", i, "atSeconds"],
          message: "Events must happen before the scenario ends",
        });
      }
      const previous = scenario.events[i - 1];
      if (previous && event.atSeconds < previous.atSeconds) {
        ctx.addIssue({
          code: "custom",
          path: ["events", i, "atSeconds"],
          message: "Events must be listed in time order",
        });
      }
    });
  });

export type TrafficEvent = z.infer<typeof TrafficEventSchema>;
export type Outage = z.infer<typeof OutageSchema>;
export type Scenario = z.infer<typeof ScenarioSchema>;

export type ScenarioParseResult = { ok: true; scenario: Scenario } | { ok: false; errors: string[] };

/**
 * Validates untrusted input as a scenario for `design`: the scenario's own rules, and that every
 * event that names a clients node, and every outage, of an external service or a server, names one of the design's.
 */
export function parseScenario(input: unknown, design: Design): ScenarioParseResult {
  const result = ScenarioSchema.safeParse(input);
  if (!result.success) {
    return {
      ok: false,
      errors: result.error.issues.map((issue) => `${formatPath(issue.path, "(scenario)")}: ${issue.message}`),
    };
  }
  const clients = new Set(design.nodes.filter((node) => node.type === "clients").map((node) => node.id));
  const errors = result.data.events.flatMap((event, i) =>
    event.clients !== undefined && !clients.has(event.clients)
      ? [`events[${i}].clients: "${event.clients}" is not a clients node of the design`]
      : [],
  );
  const canGoDown = new Set(
    design.nodes
      .filter((node) => node.type === "external_service" || node.type === "server")
      .map((node) => node.id),
  );
  const canSlow = new Set(
    design.nodes
      .filter(
        (node) =>
          node.type === "external_service" ||
          node.type === "server" ||
          (node.type === "database" && node.shards === 1),
      )
      .map((node) => node.id),
  );
  result.data.outages.forEach((outage, i) => {
    if (outage.slowerBy !== undefined) {
      if (!canSlow.has(outage.node))
        errors.push(
          `outages[${i}].node: "${outage.node}" is not a server, unsharded database or external service of the design`,
        );
    } else if (!canGoDown.has(outage.node))
      errors.push(`outages[${i}].node: "${outage.node}" is not an external service or server of the design`);
  });
  return errors.length > 0 ? { ok: false, errors } : { ok: true, scenario: result.data };
}
