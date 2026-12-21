import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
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
