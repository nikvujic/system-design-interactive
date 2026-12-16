import { describe, expect, it } from "vitest";
import { parseDesign } from "./design";
import { parseScenario } from "./scenario";

const design = (() => {
  const parsed = parseDesign({
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: 1000, writeShare: 0 },
      {
        id: "api",
        type: "server",
        cores: 4,
        queueCapacity: 100,
        serviceTime: { kind: "constant", ms: 1 },
      },
    ],
    edges: [{ from: "users", to: "api" }],
  });
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  return parsed.design;
})();

describe("parseScenario", () => {
  it("accepts a scenario with a warm-up and traffic changes, filling in defaults", () => {
    const result = parseScenario(
      {
        name: "Spike",
        durationSeconds: 120,
        warmupSeconds: 10,
        events: [
          { atSeconds: 30, requestsPerSecond: 8000, rampSeconds: 5 },
          { atSeconds: 60, clients: "users", requestsPerSecond: 2000 },
        ],
      },
      design,
    );
    expect(result).toEqual({
      ok: true,
      scenario: {
        name: "Spike",
        durationSeconds: 120,
        warmupSeconds: 10,
        events: [
          { atSeconds: 30, requestsPerSecond: 8000, rampSeconds: 5 },
          { atSeconds: 60, clients: "users", requestsPerSecond: 2000, rampSeconds: 0 },
        ],
      },
    });
  });

  it("needs the warm-up to end before the scenario does", () => {
    const result = parseScenario({ name: "Short", durationSeconds: 10, warmupSeconds: 10 }, design);
    expect(result.ok).toBe(false);
  });

  it("needs events to happen during the scenario, in time order", () => {
    const late = parseScenario(
      { name: "Late", durationSeconds: 10, events: [{ atSeconds: 12, requestsPerSecond: 100 }] },
      design,
    );
    expect(late.ok).toBe(false);
    const shuffled = parseScenario(
      {
        name: "Shuffled",
        durationSeconds: 60,
        events: [
          { atSeconds: 30, requestsPerSecond: 100 },
          { atSeconds: 10, requestsPerSecond: 200 },
        ],
      },
      design,
    );
    expect(shuffled.ok).toBe(false);
  });

  it("names a clients node of the design when an event targets one", () => {
    const result = parseScenario(
      {
        name: "Typo",
        durationSeconds: 60,
        events: [{ atSeconds: 5, clients: "api", requestsPerSecond: 100 }],
      },
      design,
    );
    expect(result).toEqual({
      ok: false,
      errors: ['events[0].clients: "api" is not a clients node of the design'],
    });
  });
});

describe("parseScenario errors", () => {
  it("point at the field, the same way design errors do", () => {
    const result = parseScenario(
      { name: "Late", durationSeconds: 10, events: [{ atSeconds: 12, requestsPerSecond: 100 }] },
      design,
    );
    expect(result).toEqual({
      ok: false,
      errors: ["events[0].atSeconds: Events must happen before the scenario ends"],
    });
  });
});

describe("ramps", () => {
  it("must finish by the end of the scenario", () => {
    const result = parseScenario(
      {
        name: "Long ramp",
        durationSeconds: 60,
        events: [{ atSeconds: 0, requestsPerSecond: 100, rampSeconds: 1e9 }],
      },
      design,
    );
    expect(result.ok).toBe(false);
  });
});
