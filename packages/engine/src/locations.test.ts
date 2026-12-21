import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { runDesign } from "./run-design";

const server = (id: string) => ({
  id,
  type: "server",
  cores: 8,
  queueCapacity: 100,
  serviceTime: { kind: "constant", ms: 2 },
});

function parsed(design: unknown): Design {
  const result = parseDesign(design);
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
}

/** Users connected straight to one load balancer with one server, each with the given settings. */
function direct(users: Record<string, unknown>, balancer: Record<string, unknown>): Design {
  return parsed({
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: 200, writeShare: 0, ...users },
      { id: "lb", type: "load_balancer", ...balancer },
      server("app"),
    ],
    edges: [
      { from: "users", to: "lb" },
      { from: "lb", to: "app" },
    ],
  });
}

/**
 * Users in Europe and in North America, half the traffic each, behind one DNS in front of a region in
 * each place: a load balancer with health checks and two servers.
 */
function twoContinents(
  dns: Record<string, unknown>,
  options: { europeUsers?: Record<string, unknown>; europeRegion?: string } = {},
): Design {
  const balancer = (id: string, location: string) => ({
    id,
    type: "load_balancer",
    healthCheckIntervalMs: 1000,
    location,
  });
  return parsed({
    schemaVersion: 2,
    nodes: [
      {
        id: "users-eu",
        type: "clients",
        requestsPerSecond: 500,
        writeShare: 0,
        location: "europe",
        ...options.europeUsers,
      },
      { id: "users-na", type: "clients", requestsPerSecond: 500, writeShare: 0, location: "north_america" },
      { id: "dns", type: "dns", healthCheckIntervalMs: 5000, unhealthyAfter: 2, ttlSeconds: 0, ...dns },
      balancer("lb-na", "north_america"),
      server("na-1"),
      server("na-2"),
      balancer("lb-eu", options.europeRegion ?? "europe"),
      server("eu-1"),
      server("eu-2"),
    ],
    edges: [
      { from: "users-eu", to: "dns" },
      { from: "users-na", to: "dns" },
      { from: "dns", to: "lb-na" },
      { from: "dns", to: "lb-eu" },
      { from: "lb-na", to: "na-1" },
      { from: "lb-na", to: "na-2" },
      { from: "lb-eu", to: "eu-1" },
      { from: "lb-eu", to: "eu-2" },
    ],
  });
}

const served = (result: ReturnType<typeof runDesign>, ...ids: string[]) =>
  ids.reduce((sum, id) => sum + result.nodes.find((n) => n.id === id)!.completed!, 0);

describe("locations", () => {
  it("adds the round trip between the users' place and the one they connect to", () => {
    const result = runDesign(direct({ location: "europe" }, { location: "north_america" }), {
      durationSeconds: 10,
      seed: 1,
    });
    // 2 ms of work and 90 ms between Europe and North America.
    expect(result.latency!.meanMs).toBeCloseTo(92, 0);
  });

  it("keeps the users' own network round trip when either place is not set", () => {
    const run = (users: Record<string, unknown>, balancer: Record<string, unknown>) =>
      runDesign(direct({ networkRoundTripMs: 30, ...users }, balancer), { durationSeconds: 10, seed: 1 })
        .latency!.meanMs;
    expect(run({ location: "europe" }, {})).toBeCloseTo(32, 0);
    expect(run({}, { location: "north_america" })).toBeCloseTo(32, 0);
  });
});

describe("DNS routing to the nearest region", () => {
  it("sends each group of users to the region in their own place", () => {
    const result = runDesign(twoContinents({ routing: "nearest" }), { durationSeconds: 20, seed: 1 });
    // Half the traffic each, and everyone 20 ms away from their region.
    const share = served(result, "eu-1", "eu-2") / result.requests.completed;
    expect(share).toBeCloseTo(0.5, 1);
    expect(result.latency!.meanMs).toBeCloseTo(22, 0);
    expect(result.latency!.maxMs).toBeLessThan(23);
  });

  it("sends everyone to the first region with failover routing, so the users far from it travel further", () => {
    const result = runDesign(twoContinents({ routing: "failover" }), { durationSeconds: 20, seed: 1 });
    expect(served(result, "eu-1", "eu-2")).toBe(0);
    // Half at 22 ms, half at 92 ms.
    expect(result.latency!.meanMs).toBeCloseTo(57, 0);
  });

  it("sends users to the next nearest region that passes its checks when theirs fails", () => {
    const outages = [
      { node: "eu-1", atSeconds: 0.5, durationSeconds: 1000 },
      { node: "eu-2", atSeconds: 0.5, durationSeconds: 1000 },
    ];
    // Checks at 5 s and 10 s fail; measured from 15 s, after the switch.
    const result = runDesign(twoContinents({ routing: "nearest" }), {
      durationSeconds: 60,
      warmupSeconds: 15,
      seed: 1,
      outages,
    });
    expect(result.errorRate).toBe(0);
    expect(result.latency!.meanMs).toBeCloseTo(57, 0);
    expect(result.latency!.p99Ms).toBeCloseTo(92, 0);
  });

  it("prefers a region with a location over one without", () => {
    // The European region's place is not set, so European users go to North America, 90 ms away.
    const result = runDesign(twoContinents({ routing: "nearest" }, { europeRegion: "none" }), {
      durationSeconds: 20,
      seed: 1,
    });
    expect(served(result, "eu-1", "eu-2")).toBe(0);
  });

  it("counts the travel to the region it picks towards the users' timeout", () => {
    // 80 ms of patience: enough for the region next door (22 ms), not for one across the ocean (92 ms).
    const europeUsers = { timeoutMs: 80 };
    const near = runDesign(twoContinents({ routing: "nearest" }, { europeUsers }), {
      durationSeconds: 20,
      seed: 1,
    });
    const far = runDesign(twoContinents({ routing: "failover" }, { europeUsers }), {
      durationSeconds: 20,
      seed: 1,
    });
    expect(near.errorRate).toBe(0);
    expect(far.errorRate).toBeCloseTo(0.5, 1);
  });
});

/**
 * Users connected to a load balancer in Europe with one server behind it, which reads from a database:
 * 2 ms on the server and 1 ms in the database, both fixed.
 */
function callsAcross(database: Record<string, unknown>, server: Record<string, unknown> = {}): Design {
  return parsed({
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: 200, writeShare: 0 },
      { id: "lb", type: "load_balancer", location: "europe" },
      {
        ...{ id: "app", type: "server", cores: 8, queueCapacity: 100 },
        serviceTime: { kind: "constant", ms: 2 },
        ...server,
      },
      {
        id: "db",
        type: "database",
        cores: 8,
        maxConnections: 1000,
        readTime: { kind: "constant", ms: 1 },
        writeTime: { kind: "constant", ms: 1 },
        ...database,
      },
    ],
    edges: [
      { from: "users", to: "lb" },
      { from: "lb", to: "app" },
      { from: "app", to: "db" },
    ],
  });
}

describe("calls between places", () => {
  it("make a server wait for the round trip between its place and the one it calls", () => {
    // The server is in Europe because its load balancer is: 3 ms of work and 90 ms to North America and back.
    const result = runDesign(callsAcross({ location: "north_america" }), { durationSeconds: 10, seed: 1 });
    expect(result.latency!.meanMs).toBeCloseTo(93, 0);
  });

  it("take no time within one place, or when the place called is not set", () => {
    const run = (database: Record<string, unknown>) =>
      runDesign(callsAcross(database), { durationSeconds: 10, seed: 1 }).latency!.meanMs;
    expect(run({ location: "europe" })).toBeCloseTo(3, 0);
    expect(run({})).toBeCloseTo(3, 0);
  });

  it("keep the request open on the server while the call travels", () => {
    // 200 requests a second open for 93 ms each is about 19 at once: more than 10 refuses some.
    const limited = { maxInProgress: 10 };
    const far = runDesign(callsAcross({ location: "north_america" }, limited), {
      durationSeconds: 10,
      seed: 1,
    });
    const near = runDesign(callsAcross({ location: "europe" }, limited), { durationSeconds: 10, seed: 1 });
    expect(far.errorRate).toBeGreaterThan(0.2);
    expect(near.errorRate).toBe(0);
  });
});

describe("travel between places", () => {
  /** Users to a load balancer in Europe, one server behind it, which calls a payment service in Asia. */
  const payments = (service: Record<string, unknown>) =>
    parsed({
      schemaVersion: 2,
      nodes: [
        { id: "users", type: "clients", requestsPerSecond: 100, writeShare: 0 },
        { id: "lb", type: "load_balancer", location: "europe" },
        { id: "app", type: "server", cores: 8, queueCapacity: 100, serviceTime: { kind: "constant", ms: 2 } },
        {
          id: "payments",
          type: "external_service",
          responseTime: { kind: "constant", ms: 50 },
          location: "asia",
          ...service,
        },
      ],
      edges: [
        { from: "users", to: "lb" },
        { from: "lb", to: "app" },
        { from: "app", to: "payments" },
      ],
    });

  it("counts the trip to a service towards the caller's timeout for it", () => {
    // 170 ms to Asia and back and 50 ms of work: 220 ms, more than the 200 ms the server waits.
    const short = runDesign(payments({ timeoutMs: 200 }), { durationSeconds: 10, seed: 1 });
    expect(short.errorRate).toBe(1);
    const long = runDesign(payments({ timeoutMs: 300 }), { durationSeconds: 10, seed: 1 });
    expect(long.errorRate).toBe(0);
    expect(long.latency!.meanMs).toBeCloseTo(222, 0);
  });

  it("adds the round trip when a load balancer passes a request to a server in another place", () => {
    // The server says it is in North America, next to the database, but its traffic arrives in Europe.
    const result = runDesign(callsAcross({ location: "north_america" }, { location: "north_america" }), {
      durationSeconds: 10,
      seed: 1,
    });
    expect(result.latency!.meanMs).toBeCloseTo(93, 0);
  });
});

describe("a client timeout with travel between places", () => {
  /** Users who wait 100 ms, and a server that takes a second, behind a load balancer: nobody is answered in time. */
  const slow = (users: Record<string, unknown>, server: Record<string, unknown>) =>
    parsed({
      schemaVersion: 2,
      nodes: [
        { id: "users", type: "clients", requestsPerSecond: 100, writeShare: 0, timeoutMs: 100, ...users },
        { id: "lb", type: "load_balancer", location: "europe" },
        {
          id: "app",
          type: "server",
          cores: 256,
          queueCapacity: 100,
          serviceTime: { kind: "constant", ms: 1000 },
          ...server,
        },
      ],
      edges: [
        { from: "users", to: "lb" },
        { from: "lb", to: "app" },
      ],
    });

  it("gives up as early as when the users themselves are that far away", () => {
    // Either way the request travels 90 ms, so users give up 10 ms after sending, and only those sent in the
    // last 10 ms are still waiting when the run ends.
    const run = (design: Design) => runDesign(design, { durationSeconds: 5, seed: 1 }).requests.rejected;
    const usersFar = run(slow({ networkRoundTripMs: 90 }, {}));
    const serverFar = run(slow({}, { location: "north_america" }));
    expect(serverFar).toBe(usersFar);
  });
});
