import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { LiveRun } from "./live-run";
import { runDesign } from "./run-design";
import { seconds } from "./time";

/**
 * Users -> DNS -> two regions, each a load balancer with health checks in front of two servers. The
 * DNS sends everyone to the first region while it is healthy.
 */
function twoRegions(dns: Record<string, unknown> = {}): Design {
  const server = (id: string) => ({
    id,
    type: "server",
    cores: 8,
    queueCapacity: 100,
    serviceTime: { kind: "constant", ms: 2 },
  });
  const balancer = (id: string) => ({ id, type: "load_balancer", healthCheckIntervalMs: 1000 });
  const result = parseDesign({
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: 1000, writeShare: 0 },
      { id: "dns", type: "dns", healthCheckIntervalMs: 5000, unhealthyAfter: 2, ttlSeconds: 60, ...dns },
      balancer("lb-east"),
      server("east-1"),
      server("east-2"),
      balancer("lb-west"),
      server("west-1"),
      server("west-2"),
    ],
    edges: [
      { from: "users", to: "dns" },
      { from: "dns", to: "lb-east" },
      { from: "dns", to: "lb-west" },
      { from: "lb-east", to: "east-1" },
      { from: "lb-east", to: "east-2" },
      { from: "lb-west", to: "west-1" },
      { from: "lb-west", to: "west-2" },
    ],
  });
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
}

/** East loses both servers at 30.5 s, between two DNS checks, for a minute. */
const eastDown = [
  { node: "east-1", atSeconds: 30.5, durationSeconds: 60 },
  { node: "east-2", atSeconds: 30.5, durationSeconds: 60 },
];
const served = (result: ReturnType<typeof runDesign>, id: string) =>
  result.nodes.find((n) => n.id === id)!.completed!;

describe("DNS failover", () => {
  it("sends everyone to the first region while it is healthy", () => {
    const result = runDesign(twoRegions(), { durationSeconds: 20, seed: 1 });
    expect(served(result, "west-1") + served(result, "west-2")).toBe(0);
    expect(result.errorRate).toBe(0);
  });

  it("switches to the next region after failed checks, while cached answers keep some users on the old one", () => {
    const result = runDesign(twoRegions(), { durationSeconds: 150, seed: 1, outages: eastDown });
    // Checks at 35 s and 40 s fail; from 40 s answers point west, and the cached ones run out over 60 s:
    // 9.5 s of everyone failing, then on average half of the next 60 s.
    expect((result.errorRate * 150) / (9.5 + 30)).toBeCloseTo(1, 1);
    expect(served(result, "west-1") + served(result, "west-2")).toBeGreaterThan(40_000);
  });

  it("moves users faster with a shorter time to live", () => {
    const slow = runDesign(twoRegions(), { durationSeconds: 150, seed: 1, outages: eastDown });
    const quick = runDesign(twoRegions({ ttlSeconds: 5 }), {
      durationSeconds: 150,
      seed: 1,
      outages: eastDown,
    });
    // 9.5 s of everyone failing and half of 5 s.
    expect((quick.errorRate * 150) / 12).toBeCloseTo(1, 1);
    expect(quick.errorRate).toBeLessThan(slow.errorRate / 2);
  });

  it("sends users back once the first region passes a check again", () => {
    const result = runDesign(twoRegions({ ttlSeconds: 0 }), {
      durationSeconds: 150,
      seed: 1,
      outages: eastDown,
    });
    // East is back at 90.5 s and passes the check at 95 s, so it serves the last 55 s again.
    expect(served(result, "east-1") + served(result, "east-2")).toBeGreaterThan(80_000);
  });

  it("after switching back soon, sends most users to the first region at once, since most never moved", () => {
    const live = new LiveRun(twoRegions({ ttlSeconds: 300 }), { seed: 1 });
    live.advance(seconds(5));
    live.setOutage("east-1", true);
    live.setOutage("east-2", true);
    // Switched west at 10 s; east is back at 30 s, in rotation at 31 s, and passes the check at 35 s.
    live.advance(seconds(25));
    live.setOutage("east-1", false);
    live.setOutage("east-2", false);
    live.advance(seconds(7));
    const servedAt = (id: string) => live.metrics(1).nodes.find((n) => n.id === id)!.completedPerSecond!;
    const east = servedAt("east-1") + servedAt("east-2");
    const west = servedAt("west-1") + servedAt("west-2");
    // Only users who looked the name up between 10 s and 35 s, 25 of the 300 seconds, still hold west.
    expect(east / (east + west)).toBeCloseTo(1 - 25 / 300, 1);
  });

  it("shows in a request's trace as a moment, like a load balancer", () => {
    const live = new LiveRun(twoRegions(), { seed: 1 });
    live.setTracesPerSecond(1000);
    live.advance(seconds(1));
    const dnsSpan = live.drainTraces()[0]!.spans.find((span) => span.node === "dns")!;
    expect(dnsSpan.leftAt).toBe(dnsSpan.arrivedAt);
  });

  it("shows where it sends users now, in a live run", () => {
    const live = new LiveRun(twoRegions({ ttlSeconds: 0 }), { seed: 1 });
    live.advance(seconds(5));
    expect(live.metrics(2).nodes.find((n) => n.id === "dns")!.dnsAnswer).toBe("lb-east");
    live.setOutage("east-1", true);
    live.setOutage("east-2", true);
    live.advance(seconds(12));
    expect(live.metrics(2).nodes.find((n) => n.id === "dns")!.dnsAnswer).toBe("lb-west");
    expect(live.metrics(2).errorRate).toBe(0);
  });
});

/** The two regions with weighted routing and these DNS weights on their load balancers. */
function weighted(east: number, west: number): Design {
  const design = twoRegions({ routing: "weighted", ttlSeconds: 5 });
  return {
    ...design,
    nodes: design.nodes.map((node) =>
      node.id === "lb-east"
        ? { ...node, dnsWeight: east }
        : node.id === "lb-west"
          ? { ...node, dnsWeight: west }
          : node,
    ),
  } as Design;
}
const regionShare = (run: LiveRun, region: "east" | "west", windowSeconds = 10) => {
  const nodes = run.metrics(windowSeconds).nodes;
  const servedBy = (prefix: string) =>
    nodes.filter((n) => n.id.startsWith(prefix)).reduce((sum, n) => sum + (n.completedPerSecond ?? 0), 0);
  return servedBy(`${region}-`) / (servedBy("east-") + servedBy("west-"));
};

describe("DNS weighted routing", () => {
  it("sends each region its share of the users, by weight", () => {
    const result = runDesign(weighted(3, 1), { durationSeconds: 20, seed: 1 });
    const east = served(result, "east-1") + served(result, "east-2");
    const west = served(result, "west-1") + served(result, "west-2");
    expect(east / (east + west)).toBeCloseTo(0.75, 1);
    expect(result.errorRate).toBe(0);
  });

  it("answers with each passing region's share", () => {
    const run = new LiveRun(weighted(3, 1), { seed: 1 });
    run.advance(seconds(1));
    expect(run.metrics(1).nodes.find((n) => n.id === "dns")!.dnsAnswer).toBe("lb-east 75%, lb-west 25%");
  });

  it("shares out the users of a region that fails its checks among the others", () => {
    const run = new LiveRun(weighted(3, 1), { seed: 1 });
    run.advance(seconds(30.5));
    run.setOutage("east-1", true);
    run.setOutage("east-2", true);
    // Checks at 35 s and 40 s fail; cached answers run out within 5 s after that.
    run.advance(seconds(30));
    expect(regionShare(run, "west")).toBe(1);
    expect(run.metrics(10).errorRate).toBe(0);
  });

  it("keeps a region with weight 0 as a standby, used only when no weighted region passes", () => {
    const run = new LiveRun(weighted(1, 0), { seed: 1 });
    run.advance(seconds(30.5));
    expect(regionShare(run, "west")).toBe(0);
    run.setOutage("east-1", true);
    run.setOutage("east-2", true);
    run.advance(seconds(30));
    expect(regionShare(run, "west")).toBe(1);
  });

  it("takes new weights during a run, reaching users as their cached answers run out", () => {
    const run = new LiveRun(weighted(1, 1), { seed: 1 });
    run.advance(seconds(10));
    expect(regionShare(run, "east")).toBeCloseTo(0.5, 1);
    expect(run.retune(weighted(1, 4))).toBe(true);
    // Answers live 5 s, so in the first second after the change most users still hold the old one:
    // east's share falls from a half towards a fifth, about 0.47 on average over that second.
    run.advance(seconds(1));
    expect(regionShare(run, "east", 1)).toBeGreaterThan(0.42);
    run.advance(seconds(9));
    expect(regionShare(run, "east", 4)).toBeCloseTo(0.2, 1);
  });
});
