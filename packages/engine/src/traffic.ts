import type { Design, TrafficEvent } from "@sdi/schema";
import { type Micros, ms, seconds } from "./time";

/** A ramp changes the rate in steps this far apart, so it follows a straight line closely. */
export const RAMP_STEP: Micros = ms(100);

/** One rate change of one clients node at a moment of simulated time. */
export interface TrafficStep {
  atMicros: Micros;
  clients: string;
  requestsPerSecond: number;
}

/**
 * Turns a scenario's traffic events into the rate changes they cause, in time order. Each clients
 * node starts at its rate in the design. An event changes the rate at once, or ramps it in a straight
 * line, in `RAMP_STEP` steps, from the rate in effect when the ramp starts. A later event for the
 * same node replaces whatever an earlier one had planned from its moment on, so a ramp can be cut
 * short; a ramp listed after an event at the same moment starts from that event's rate.
 */
export function trafficSchedule(design: Design, events: readonly TrafficEvent[]): TrafficStep[] {
  const clients = design.nodes.filter((node) => node.type === "clients");
  const steps = new Map<string, TrafficStep[]>(clients.map((node) => [node.id, []]));
  const designRate = new Map(clients.map((node) => [node.id, node.requestsPerSecond]));

  for (const event of events) {
    const start = seconds(event.atSeconds);
    for (const id of event.clients === undefined ? designRate.keys() : [event.clients]) {
      const planned = steps.get(id);
      if (!planned) continue;
      // An event replaces what was planned from its moment on. A ramp keeps a change planned for the
      // same moment, so events listed together (a jump, then a ramp) build on each other.
      const ramps = event.rampSeconds > 0;
      const kept = planned.filter((step) => step.atMicros < start || (ramps && step.atMicros === start));
      const from = kept.at(-1)?.requestsPerSecond ?? designRate.get(id)!;
      if (event.rampSeconds === 0) {
        kept.push({ atMicros: start, clients: id, requestsPerSecond: event.requestsPerSecond });
      } else {
        const length = seconds(event.rampSeconds);
        const count = Math.max(1, Math.round(length / RAMP_STEP));
        for (let k = 1; k <= count; k++) {
          kept.push({
            atMicros: start + Math.round((length * k) / count),
            clients: id,
            requestsPerSecond: from + ((event.requestsPerSecond - from) * k) / count,
          });
        }
      }
      steps.set(id, kept);
    }
  }
  // A stable sort keeps the design's order of clients nodes for changes at the same moment.
  return [...steps.values()].flat().sort((a, b) => a.atMicros - b.atMicros);
}
