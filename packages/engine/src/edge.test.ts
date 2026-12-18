import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { LiveRun } from "./live-run";
import { type RunResult, runDesign } from "./run-design";
import { seconds } from "./time";

const parse = (input: unknown): Design => {
  const result = parseDesign(input);
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
};

const users = (rate: number, roundTripMs: number, extra: Record<string, unknown> = {}) => ({
  id: "users",
  type: "clients",
  requestsPerSecond: rate,
  writeShare: 0,
  networkRoundTripMs: roundTripMs,
  dataItems: 100,
  ...extra,
});

/** A server with plenty of room and a fixed 2 ms service time, so latency is easy to predict. */
const api = {
  id: "api",
  type: "server",
  cores: 64,
  queueCapacity: 100,
  serviceTime: { kind: "constant", ms: 2 },
};

const cdn = (settings: Record<string, unknown> = {}) => ({
  id: "edge",
  type: "cdn",
  edgeRoundTripMs: 10,
  cacheableShare: 1,
  capacityItems: 1000,
  ttlSeconds: 0,
  ...settings,
});

/** Users -> CDN -> server. */
const throughCdn = (rate: number, settings: Record<string, unknown> = {}, roundTripMs = 100) =>
  parse({
    schemaVersion: 2,
    nodes: [users(rate, roundTripMs), cdn(settings), api],
    edges: [
      { from: "users", to: "edge" },
      { from: "edge", to: "api" },
    ],
  });

const run = (design: Design, durationSeconds = 10, warmupSeconds = 2): RunResult =>
  runDesign(design, { durationSeconds, warmupSeconds, seed: 1 });
const node = (result: RunResult, id: string) => result.nodes.find((n) => n.id === id)!;
// Latency percentiles come from a histogram with buckets a few percent wide.
const near = (value: number | undefined, expected: number) =>
  expect(Math.abs((value ?? Number.NaN) - expected)).toBeLessThanOrEqual(0.5 + expected * 0.03);

describe("network round trip", () => {
  it("adds the users' round trip to every request's latency, without adding load", () => {
    const direct = (roundTripMs: number) =>
      parse({
        schemaVersion: 2,
        nodes: [users(200, roundTripMs), api],
        edges: [{ from: "users", to: "api" }],
      });
    const near0 = run(direct(0));
    const far = run(direct(100));
    near(near0.latency?.p50Ms, 2);
    near(far.latency?.p50Ms, 102);
    expect(node(far, "api").completed).toBe(node(near0, "api").completed);
  });
});

describe("CDN", () => {
  it("answers files it holds at the edge, so the origin sees about one request per file", () => {
    const result = run(throughCdn(500));
    // Every one of the 100 files is fetched from the origin once; a few more when two requests miss
    // the same file before the first answer arrives.
    expect(node(result, "api").completed).toBeGreaterThanOrEqual(100);
    expect(node(result, "api").completed).toBeLessThan(130);
    // Over the whole run (5,000 requests) only those first fetches miss: about 1 - 100 / 5,000.
    expect(node(result, "edge").hitRate).toBeGreaterThan(0.97);
    // A hit costs only the trip to the edge.
    near(result.latency?.p50Ms, 10);
  });

  it("sends what it may not keep to the origin, which costs the trip there too", () => {
    const result = run(throughCdn(500, { cacheableShare: 0 }));
    // Edge trip, then the users' own trip to the origin, then the server's 2 ms.
    near(result.latency?.p50Ms, 112);
    // Every request reached the origin (which also counts the warm-up's).
    expect(node(result, "api").completed).toBeGreaterThanOrEqual(result.requests.completed);
    expect(node(result, "edge").completed).toBe(0);
  });

  it("keeps a share of the files, picked by file rather than by request", () => {
    const result = run(throughCdn(1000, { cacheableShare: 0.5 }));
    const hits = node(result, "edge").completed!;
    const all = node(result, "api").completed! + hits;
    // About half the files are kept, popular and unpopular ones alike, so about half the requests hit.
    expect(hits / all).toBeGreaterThan(0.3);
    expect(hits / all).toBeLessThan(0.7);
    // The hit rate is the share of all requests answered at the edge, not only of cacheable ones.
    expect(node(result, "edge").hitRate).toBeCloseTo(hits / all, 2);
  });

  it("asks the origin again once a kept file expires", () => {
    const result = run(throughCdn(1000, { ttlSeconds: 1 }), 10, 0);
    // 100 files, each fetched about once a second for 10 seconds.
    expect(node(result, "api").completed).toBeGreaterThan(800);
    expect(node(result, "api").completed).toBeLessThan(1300);
  });

  it("passes writes to the origin and never answers them at the edge", () => {
    const design = parse({
      schemaVersion: 2,
      nodes: [
        users(500, 50, { writeShare: 1 }),
        cdn(),
        { ...api, id: "api" },
        {
          id: "db",
          type: "database",
          cores: 64,
          maxConnections: 1000,
          readTime: { kind: "constant", ms: 1 },
          writeTime: { kind: "constant", ms: 1 },
        },
      ],
      edges: [
        { from: "users", to: "edge" },
        { from: "edge", to: "api" },
        { from: "api", to: "db" },
      ],
    });
    const result = run(design);
    expect(node(result, "edge").completed).toBe(0);
    near(result.latency?.p50Ms, 10 + 50 + 2 + 1);
  });

  it("reports what it answered at the edge and how many files it holds in a live run", () => {
    const live = new LiveRun(throughCdn(500), { seed: 1 });
    live.advance(seconds(5));
    const edge = live.metrics().nodes.find((n) => n.id === "edge")!;
    expect(edge.completedPerSecond).toBeGreaterThan(450);
    // 2,500 requests in the window, of which about 100 were first fetches.
    expect(edge.hitRate).toBeGreaterThan(0.95);
    expect(edge.storedItems).toBe(100);
  });

  it("takes new settings while running", () => {
    const live = new LiveRun(throughCdn(500), { seed: 1 });
    live.advance(seconds(3));
    const design = throughCdn(500, { cacheableShare: 0 });
    expect(live.retune(design)).toBe(true);
    live.advance(seconds(6));
    expect(live.metrics(2).nodes.find((n) => n.id === "edge")!.completedPerSecond).toBe(0);
  });
});

describe("object storage", () => {
  const files = (rate: number) =>
    parse({
      schemaVersion: 2,
      nodes: [
        users(rate, 0),
        { id: "files", type: "object_storage", responseTime: { kind: "constant", ms: 30 } },
      ],
      edges: [{ from: "users", to: "files" }],
    });

  it("answers in its time to first byte", () => {
    near(run(files(200)).latency?.p50Ms, 30);
  });

  it("never runs out of room, however much traffic arrives", () => {
    const result = run(files(50_000), 3, 1);
    expect(result.errorRate).toBe(0);
    expect(result.throughputPerSecond).toBeGreaterThan(45_000);
  });
});
