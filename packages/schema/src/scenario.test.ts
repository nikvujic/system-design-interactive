import { describe, expect, it } from "vitest";
import { parseDesign } from "./design";
import { parseScenario, zoneOutageServers } from "./scenario";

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
        outages: [],
        zoneOutages: [],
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

describe("outages", () => {
  const withService = {
    ...design,
    nodes: [
      ...design.nodes,
      { id: "payments", type: "external_service", responseTime: { kind: "constant", ms: 50 } },
    ],
    edges: [...design.edges, { from: "api", to: "payments" }],
  };
  const parsed = parseDesign(withService);
  if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
  const errors = (outages: object[]) => {
    const result = parseScenario({ name: "Outage", durationSeconds: 60, outages }, parsed.design);
    return result.ok ? [] : result.errors;
  };

  it("name an external service, a server or an unsharded database of the design", () => {
    expect(errors([{ node: "payments", atSeconds: 20, durationSeconds: 20 }])).toEqual([]);
    expect(errors([{ node: "api", atSeconds: 20, durationSeconds: 20 }])).toEqual([]);
    expect(errors([{ node: "users", atSeconds: 20, durationSeconds: 20 }])).toEqual([
      'outages[0].node: "users" is not an external service, server, unsharded database or NoSQL database of the design',
    ]);
  });

  it("can take a database down, but not one split into shards", () => {
    const withDatabase = (shards: number) => {
      const result = parseDesign({
        ...design,
        nodes: [
          ...design.nodes,
          {
            id: "db",
            type: "database",
            cores: 4,
            maxConnections: 100,
            shards,
            readTime: { kind: "constant", ms: 1 },
            writeTime: { kind: "constant", ms: 2 },
          },
        ],
        edges: [...design.edges, { from: "api", to: "db" }],
      });
      if (!result.ok) throw new Error(result.errors.join("\n"));
      return parseScenario(
        {
          name: "Database down",
          durationSeconds: 60,
          outages: [{ node: "db", atSeconds: 20, durationSeconds: 20 }],
        },
        result.design,
      ).ok;
    };
    expect(withDatabase(1)).toBe(true);
    expect(withDatabase(2)).toBe(false);
  });

  it("can slow a server or an external service instead of taking it down, but not the clients", () => {
    expect(errors([{ node: "api", atSeconds: 20, durationSeconds: 20, slowerBy: 10 }])).toEqual([]);
    expect(errors([{ node: "payments", atSeconds: 20, durationSeconds: 20, slowerBy: 10 }])).toEqual([]);
    expect(errors([{ node: "users", atSeconds: 20, durationSeconds: 20, slowerBy: 10 }])).toEqual([
      'outages[0].node: "users" is not a server, unsharded database, NoSQL database or external service of the design',
    ]);
  });

  it("end early enough for the requests that waited for them to finish within the scenario", () => {
    expect(errors([{ node: "payments", atSeconds: 40, durationSeconds: 20 }])).toHaveLength(1);
    expect(errors([{ node: "payments", atSeconds: 35, durationSeconds: 20 }])).toEqual([]);
    // Exactly 5 s before the end, though 25.4 - 20.3 - 0.1 is a little less in floating point.
    const exact = {
      name: "Exact",
      durationSeconds: 25.4,
      outages: [{ node: "payments", atSeconds: 20.3, durationSeconds: 0.1 }],
    };
    expect(parseScenario(exact, parsed.design).ok).toBe(true);
  });

  it("last long enough to notice", () => {
    expect(errors([{ node: "payments", atSeconds: 10, durationSeconds: 1e-7 }])).toHaveLength(1);
  });

  it("do not overlap", () => {
    const first = { node: "payments", atSeconds: 10, durationSeconds: 20 };
    expect(errors([first, { ...first, atSeconds: 25 }])).toHaveLength(1);
    expect(errors([first, { ...first, atSeconds: 30 }])).toEqual([]);
  });
});

describe("zone outages", () => {
  const zoned = parseDesign({
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: 100, writeShare: 0 },
      { id: "lb-eu", type: "load_balancer", location: "europe" },
      { id: "lb-na", type: "load_balancer", location: "north_america" },
      ...["eu-1", "eu-2", "na-1"].map((id) => ({
        id,
        type: "server",
        cores: 1,
        queueCapacity: 10,
        serviceTime: { kind: "constant", ms: 1 },
        zone: id === "eu-2" ? "b" : "a",
      })),
    ],
    edges: [
      { from: "users", to: "lb-eu" },
      { from: "lb-eu", to: "eu-1" },
      { from: "lb-eu", to: "eu-2" },
      { from: "lb-na", to: "na-1" },
    ],
  });
  if (!zoned.ok) throw new Error(zoned.errors.join("\n"));

  it("crash the servers in their zone of their region, the place a server takes from its load balancer", () => {
    const outage = { zone: "a" as const, location: "europe" as const, atSeconds: 10, durationSeconds: 10 };
    expect(zoneOutageServers(zoned.design, outage)).toEqual(["eu-1"]);
  });

  it("take servers whose zone was not chosen as running in zone a", () => {
    const unchosen = {
      ...zoned.design,
      nodes: zoned.design.nodes.map((n) => (n.id === "eu-1" ? { ...n, zone: "none" as const } : n)),
    };
    const outage = { zone: "a" as const, location: "europe" as const, atSeconds: 10, durationSeconds: 10 };
    expect(zoneOutageServers(unchosen, outage)).toEqual(["eu-1"]);
  });

  it("must name a place where some server runs, though its zone may be empty", () => {
    const parse = (location: string, zone: string) =>
      parseScenario(
        {
          name: "Zone",
          durationSeconds: 60,
          zoneOutages: [{ zone, location, atSeconds: 10, durationSeconds: 10 }],
        },
        zoned.design,
      ).ok;
    expect(parse("europe", "c")).toBe(true);
    expect(parse("none", "a")).toBe(false);
  });

  it("must end before the scenario does, as other outages", () => {
    const result = parseScenario(
      { name: "Zone", durationSeconds: 30, zoneOutages: [{ zone: "a", atSeconds: 20, durationSeconds: 10 }] },
      zoned.design,
    );
    expect(result.ok).toBe(false);
  });
});
