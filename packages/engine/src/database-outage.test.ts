import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { checkDesign } from "./check";
import { LiveRun } from "./live-run";
import { runDesign } from "./run-design";
import { seconds } from "./time";

const database = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  type: "database",
  cores: 8,
  maxConnections: 1000,
  readTime: { kind: "constant", ms: 1 },
  writeTime: { kind: "constant", ms: 1 },
  ...extra,
});

/** 200 requests a second to one server, 2 ms each, that queries one database, 1 ms per query. */
function oneDatabase(users: Record<string, unknown> = {}, db: Record<string, unknown> = {}): Design {
  const result = parseDesign({
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: 200, writeShare: 0, ...users },
      { id: "app", type: "server", cores: 8, queueCapacity: 100, serviceTime: { kind: "constant", ms: 2 } },
      database("db", db),
    ],
    edges: [
      { from: "users", to: "app" },
      { from: "app", to: "db" },
    ],
  });
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
}

/** As in the copies test: a server in Europe reading from a copy in Europe of a database in North America. */
function europeanCopy(users: Record<string, unknown> = {}, copy: Record<string, unknown> = {}): Design {
  const result = parseDesign({
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: 200, writeShare: 0, ...users },
      { id: "lb", type: "load_balancer", location: "europe" },
      { id: "app", type: "server", cores: 8, queueCapacity: 100, serviceTime: { kind: "constant", ms: 2 } },
      database("db-eu", { location: "europe", ...copy }),
      database("db-na", { location: "north_america" }),
    ],
    edges: [
      { from: "users", to: "lb" },
      { from: "lb", to: "app" },
      { from: "app", to: "db-eu" },
      { from: "db-na", to: "db-eu" },
    ],
  });
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
}

const node = (result: ReturnType<typeof runDesign>, id: string) => result.nodes.find((n) => n.id === id)!;
const copyMetrics = (run: LiveRun) => run.metrics(1).nodes.find((n) => n.id === "db-eu")!;

describe("a database that goes down", () => {
  it("fails the queries sent to it until it is back", () => {
    const result = runDesign(oneDatabase(), {
      durationSeconds: 10,
      seed: 1,
      outages: [{ node: "db", atSeconds: 4, durationSeconds: 2 }],
    });
    // Down for 2 of the 10 seconds, so about a fifth of the requests fail.
    expect(result.errorRate).toBeGreaterThan(0.18);
    expect(result.errorRate).toBeLessThan(0.22);
    expect(node(result, "db").lost).toBeGreaterThan(350);
  });

  it("takes its read replicas down with it", () => {
    const result = runDesign(oneDatabase({}, { readReplicas: 2 }), {
      durationSeconds: 10,
      seed: 1,
      outages: [{ node: "db", atSeconds: 4, durationSeconds: 2 }],
    });
    expect(result.errorRate).toBeGreaterThan(0.18);
    expect(result.errorRate).toBeLessThan(0.22);
  });

  it("is shown as down in a live run", () => {
    const run = new LiveRun(oneDatabase(), { seed: 1 });
    run.advance(seconds(1));
    run.setOutage("db", true);
    run.advance(seconds(1));
    const db = run.metrics(1).nodes.find((n) => n.id === "db")!;
    expect(db.down).toBe(true);
    expect(db.lostPerSecond).toBeGreaterThan(150);
  });
});

describe("a copy whose source goes down", () => {
  it("keeps answering reads, while writes passed on to its source fail", () => {
    const result = runDesign(europeanCopy({ writeShare: 0.5 }), {
      durationSeconds: 10,
      seed: 1,
      outages: [{ node: "db-na", atSeconds: 4, durationSeconds: 2 }],
    });
    // Only the writes fail, half the requests, for 2 of the 10 seconds.
    expect(result.errorRate).toBeGreaterThan(0.08);
    expect(result.errorRate).toBeLessThan(0.12);
  });

  it("gets the changes it was missing once its source is back", () => {
    const run = new LiveRun(europeanCopy({ writeShare: 0.5 }), { seed: 1 });
    run.advance(seconds(2));
    run.setOutage("db-na", true);
    run.advance(seconds(2));
    // Changes on their way when the source went down wait for it, so the copy falls further behind.
    expect(copyMetrics(run).replicationLagMs).toBeGreaterThan(1900);
    run.setOutage("db-na", false);
    run.advance(seconds(1));
    expect(copyMetrics(run).replicationLagMs).toBeLessThan(47);
  });

  it("with synchronous copying, fails the writes still waiting for the copy at once", () => {
    const result = runDesign(europeanCopy({ writeShare: 1 }, { replication: "synchronous" }), {
      durationSeconds: 10,
      seed: 1,
      outages: [{ node: "db-na", atSeconds: 4, durationSeconds: 2 }],
    });
    // A write takes about 184 ms; none waits out the outage for its confirmation.
    expect(result.latency!.maxMs).toBeLessThan(200);
  });
});

describe("a copy that goes down", () => {
  it("with synchronous copying, makes its source's writes wait until it is back", () => {
    const result = runDesign(europeanCopy({ writeShare: 1 }, { replication: "synchronous" }), {
      durationSeconds: 10,
      seed: 1,
      outages: [{ node: "db-eu", atSeconds: 2, durationSeconds: 2 }],
    });
    // Nothing fails: writes saved during the outage are answered once their change reaches the copy after it.
    expect(result.errorRate).toBe(0);
    expect(result.latency!.maxMs).toBeGreaterThan(1900);
  });

  it("gets the changes it missed once it is back", () => {
    const run = new LiveRun(europeanCopy({ writeShare: 0.5 }), { seed: 1 });
    run.advance(seconds(2));
    run.setOutage("db-eu", true);
    run.advance(seconds(2));
    expect(copyMetrics(run).down).toBe(true);
    expect(copyMetrics(run).replicationLagMs).toBeGreaterThan(1900);
    run.setOutage("db-eu", false);
    run.advance(seconds(1));
    expect(copyMetrics(run).replicationLagMs).toBeLessThan(47);
  });
});

/**
 * Users in North America on a server there that queries the database there, which has a copy in Europe
 * that takes over after 1 s. Fixed times: 2 ms on the server, 1 ms per query.
 */
function americanDatabase(copy: Record<string, unknown> = {}): Design {
  const result = parseDesign({
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: 200, writeShare: 0.5 },
      {
        id: "app",
        type: "server",
        cores: 8,
        queueCapacity: 100,
        serviceTime: { kind: "constant", ms: 2 },
        location: "north_america",
      },
      database("db-na", { location: "north_america" }),
      database("db-eu", { location: "europe", takeOverAfterSeconds: 1, ...copy }),
    ],
    edges: [
      { from: "users", to: "app" },
      { from: "app", to: "db-na" },
      { from: "db-na", to: "db-eu" },
    ],
  });
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
}

describe("a copy that takes over", () => {
  it("becomes the database once its source has been down for the set time", () => {
    const result = runDesign(americanDatabase(), {
      durationSeconds: 10,
      seed: 1,
      outages: [{ node: "db-na", atSeconds: 2, durationSeconds: 6 }],
    });
    // Every request fails for the 1 s before it takes over, a tenth of the run; after that they are served.
    expect(result.errorRate).toBeGreaterThan(0.09);
    expect(result.errorRate).toBeLessThan(0.11);
    const copy = node(result, "db-eu");
    expect(copy.tookOverAtSeconds).toBeCloseTo(3, 5);
  });

  it("is reached across the distance by the servers that used its source", () => {
    const run = new LiveRun(americanDatabase(), { seed: 1 });
    run.advance(seconds(2));
    run.setOutage("db-na", true);
    run.advance(seconds(2));
    const metrics = run.metrics(0.5);
    // 2 ms on the server, 90 ms to Europe and back, 1 ms for the query, for reads and writes alike.
    expect(metrics.latency!.p50Ms).toBeCloseTo(93, 0);
    expect(metrics.errorRate).toBe(0);
    const copy = metrics.nodes.find((n) => n.id === "db-eu")!;
    expect(copy.tookOver).toBe(true);
    expect(copy.completedPerSecond).toBeGreaterThan(180);
  });

  it("keeps the writes it saves itself when its old source is back", () => {
    const run = new LiveRun(americanDatabase(), { seed: 1 });
    run.advance(seconds(2));
    run.setOutage("db-na", true);
    run.advance(seconds(2));
    run.setOutage("db-na", false);
    run.advance(seconds(2));
    const metrics = run.metrics(1);
    expect(metrics.latency!.p50Ms).toBeCloseTo(93, 0);
    expect(metrics.nodes.find((n) => n.id === "db-na")!.completedPerSecond).toBe(0);
  });

  it("loses the confirmed writes that had not reached it", () => {
    const run = new LiveRun(americanDatabase(), { seed: 1 });
    run.advance(seconds(2));
    run.setOutage("db-na", true);
    run.advance(seconds(2));
    // About 100 writes a second, each 45 ms on its way: some four or five were lost on the way.
    const lost = run.metrics(1).nodes.find((n) => n.id === "db-eu")!.lostWrites!;
    expect(lost).toBeGreaterThan(0);
    expect(lost).toBeLessThan(15);
  });

  it("counts the writes lost for the whole run and live, for a target to check", () => {
    const outages = [{ node: "db-na", atSeconds: 2, durationSeconds: 6 }];
    const result = runDesign(americanDatabase(), { durationSeconds: 10, seed: 1, outages });
    expect(result.lostWrites).toBeGreaterThan(0);
    expect(result.lostWrites).toBe(node(result, "db-eu").lostWrites);
    const check = checkDesign(americanDatabase(), {
      scenarios: [
        { name: "down", durationSeconds: 10, warmupSeconds: 0, events: [], outages, zoneOutages: [] },
      ],
      seeds: [1],
      targets: [{ metric: "lostWrites", max: 1 }],
    });
    expect(check.passed).toBe(false);
    const run = new LiveRun(americanDatabase(), { seed: 1 });
    run.advance(seconds(2));
    run.setOutage("db-na", true);
    run.advance(seconds(2));
    const live = run.metrics(1);
    expect(live.lostWrites).toBe(live.nodes.find((n) => n.id === "db-eu")!.lostWrites);
    // Without a takeover nothing is lost, so the total is 0 rather than missing.
    expect(
      runDesign(americanDatabase({ takeOverAfterSeconds: 0 }), { durationSeconds: 10, seed: 1, outages })
        .lostWrites,
    ).toBe(0);
  });

  it("loses none with synchronous copying, whose writes were not yet confirmed", () => {
    const run = new LiveRun(americanDatabase({ replication: "synchronous" }), { seed: 1 });
    run.advance(seconds(2));
    run.setOutage("db-na", true);
    run.advance(seconds(2));
    const copy = run.metrics(1).nodes.find((n) => n.id === "db-eu")!;
    expect(copy.tookOver).toBe(true);
    expect(copy.lostWrites).toBe(0);
  });

  it("does not take over when its source is back in time", () => {
    const result = runDesign(americanDatabase(), {
      durationSeconds: 10,
      seed: 1,
      outages: [{ node: "db-na", atSeconds: 2, durationSeconds: 0.5 }],
    });
    expect(node(result, "db-eu").tookOverAtSeconds).toBeUndefined();
    expect(node(result, "db-na").completed).toBeGreaterThan(1500);
  });
});
