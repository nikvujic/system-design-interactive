import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { runScenario } from "./run-design";
import { trafficSchedule } from "./traffic";

function design(input: unknown): Design {
  const result = parseDesign(input);
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
}

const server = (id: string, cores: number) => ({
  id,
  type: "server",
  cores,
  queueCapacity: 1_000_000,
  serviceTime: { kind: "constant", ms: 1 },
});

/** Two clients nodes sending to one roomy server. */
const twoClients = design({
  schemaVersion: 2,
  nodes: [
    { id: "web", type: "clients", requestsPerSecond: 1000, writeShare: 0 },
    { id: "mobile", type: "clients", requestsPerSecond: 500, writeShare: 0 },
    server("api", 64),
  ],
  edges: [
    { from: "web", to: "api" },
    { from: "mobile", to: "api" },
  ],
});

describe("trafficSchedule", () => {
  it("changes every clients node at once when an event names none", () => {
    expect(trafficSchedule(twoClients, [{ atSeconds: 10, requestsPerSecond: 3000, rampSeconds: 0 }])).toEqual(
      [
        { atMicros: 10_000_000, clients: "web", requestsPerSecond: 3000 },
        { atMicros: 10_000_000, clients: "mobile", requestsPerSecond: 3000 },
      ],
    );
  });

  it("ramps in a straight line, in tenth-of-a-second steps, from the rate in effect when the ramp starts", () => {
    const steps = trafficSchedule(twoClients, [
      { atSeconds: 2, clients: "web", requestsPerSecond: 2000, rampSeconds: 0.5 },
    ]);
    expect(steps).toEqual([
      { atMicros: 2_100_000, clients: "web", requestsPerSecond: 1200 },
      { atMicros: 2_200_000, clients: "web", requestsPerSecond: 1400 },
      { atMicros: 2_300_000, clients: "web", requestsPerSecond: 1600 },
      { atMicros: 2_400_000, clients: "web", requestsPerSecond: 1800 },
      { atMicros: 2_500_000, clients: "web", requestsPerSecond: 2000 },
    ]);
  });

  it("starts a ramp from the rate an event at the same moment set", () => {
    const steps = trafficSchedule(twoClients, [
      { atSeconds: 1, clients: "web", requestsPerSecond: 5000, rampSeconds: 0 },
      { atSeconds: 1, clients: "web", requestsPerSecond: 3000, rampSeconds: 0.2 },
    ]);
    expect(steps).toEqual([
      { atMicros: 1_000_000, clients: "web", requestsPerSecond: 5000 },
      { atMicros: 1_100_000, clients: "web", requestsPerSecond: 4000 },
      { atMicros: 1_200_000, clients: "web", requestsPerSecond: 3000 },
    ]);
  });

  it("lets a later event cut short an earlier ramp, continuing from where the ramp had got to", () => {
    const steps = trafficSchedule(twoClients, [
      { atSeconds: 0, clients: "mobile", requestsPerSecond: 1500, rampSeconds: 1 },
      { atSeconds: 0.5, clients: "mobile", requestsPerSecond: 0, rampSeconds: 0 },
    ]);
    // The ramp's steps up to 0.4 s stay (500 -> 900); from 0.5 s the new event takes over.
    expect(steps.map((step) => step.atMicros)).toEqual([100_000, 200_000, 300_000, 400_000, 500_000]);
    expect(steps.at(-2)?.requestsPerSecond).toBe(900);
    expect(steps.at(-1)?.requestsPerSecond).toBe(0);
  });
});

describe("runScenario", () => {
  const single = design({
    schemaVersion: 2,
    nodes: [{ id: "users", type: "clients", requestsPerSecond: 1000, writeShare: 0 }, server("api", 64)],
    edges: [{ from: "users", to: "api" }],
  });

  it("sends the scenario's traffic: a step from 1,000 to 3,000 requests per second halfway", () => {
    const run = runScenario(
      single,
      {
        name: "Step",
        durationSeconds: 40,
        warmupSeconds: 0,
        events: [{ atSeconds: 20, requestsPerSecond: 3000, rampSeconds: 0 }],
        outages: [],
        zoneOutages: [],
      },
      1,
    );
    // 20 s at 1,000/s and 20 s at 3,000/s: 80,000 requests expected. Poisson counts vary by about
    // the square root (about 280), so 1.5% is several standard deviations.
    expect(Math.abs(run.requests.completed - 80_000) / 80_000).toBeLessThan(0.015);
  });

  it("averages the start and end rates over a ramp", () => {
    const run = runScenario(
      single,
      {
        name: "Ramp",
        durationSeconds: 30,
        warmupSeconds: 0,
        events: [{ atSeconds: 0, requestsPerSecond: 3000, rampSeconds: 30 }],
        outages: [],
        zoneOutages: [],
      },
      2,
    );
    // From 1,000 to 3,000 in a straight line: 2,000/s on average for 30 s, 60,000 requests. The
    // tenth-of-a-second steps lag the line by half a step, about 100 requests.
    expect(Math.abs(run.requests.completed - 60_000) / 60_000).toBeLessThan(0.015);
  });

  it("uses the scenario's duration and warm-up", () => {
    const run = runScenario(
      single,
      { name: "Steady", durationSeconds: 12, warmupSeconds: 2, events: [], outages: [], zoneOutages: [] },
      3,
    );
    expect(run.durationSeconds).toBe(12);
    expect(run.warmupSeconds).toBe(2);
  });
});
