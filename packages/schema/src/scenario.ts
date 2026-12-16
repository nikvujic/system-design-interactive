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
 * A script over simulated time: how long a run lasts, how much of the start is left out of the
 * results while the system fills up, and how the traffic changes along the way. The design's own
 * request rates apply until the first event.
 */
export const ScenarioSchema = z
  .object({
    name: z.string().min(1),
    durationSeconds: z.number().positive().max(3600),
    warmupSeconds: z.number().min(0).default(0),
    events: z.array(TrafficEventSchema).default([]),
  })
  .superRefine((scenario, ctx) => {
    if (scenario.warmupSeconds >= scenario.durationSeconds) {
      ctx.addIssue({
        code: "custom",
        path: ["warmupSeconds"],
        message: "The warm-up must end before the scenario does",
      });
    }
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
export type Scenario = z.infer<typeof ScenarioSchema>;

export type ScenarioParseResult = { ok: true; scenario: Scenario } | { ok: false; errors: string[] };

/**
 * Validates untrusted input as a scenario for `design`: the scenario's own rules, and that every
 * event that names a clients node names one of the design's.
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
  return errors.length > 0 ? { ok: false, errors } : { ok: true, scenario: result.data };
}
