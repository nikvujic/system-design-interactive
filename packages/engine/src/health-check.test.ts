import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { LiveRun } from "./live-run";
import { runDesign, runScenario } from "./run-design";
import { seconds } from "./time";

/** 1,000 requests a second through a load balancer to two roomy servers with a fixed 2 ms service time. */
function twoServers(balancer: Record<string, unknown> = {}): Design {
  const server = (id: string) => ({
    id,
    type: "server",
    cores: 16,
    queueCapacity: 100,
    serviceTime: { kind: "constant", ms: 2 },
  });
  const result = parseDesign({
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: 1000, writeShare: 0 },
      { id: "lb", type: "load_balancer", ...balancer },
      server("api-1"),
      server("api-2"),
    ],
    edges: [
      { from: "users", to: "lb" },
      { from: "lb", to: "api-1" },
      { from: "lb", to: "api-2" },
    ],
  });
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
}

const crash = { node: "api-1", atSeconds: 20, durationSeconds: 20 };
const run = (design: Design, outages = [crash]) =>
  runDesign(design, { durationSeconds: 60, seed: 3, outages });
const node = (design: Design, id: string, outages = [crash]) =>
  run(design, outages).nodes.find((n) => n.id === id)!;

describe("A crashed server behind a load balancer", () => {
  it("without health checks, keeps getting its turn, and those requests fail", () => {
    // Half the traffic for a third of the minute.
    expect(run(twoServers()).errorRate * 6).toBeCloseTo(1, 1);
    expect(node(twoServers(), "api-1").lost! / 10_000).toBeCloseTo(1, 1);
  });

  it("without health checks, takes more than its share from least connections, since it never has any open", () => {
    // Round robin fails a sixth; here the crashed server wins every comparison and every tie it is in.
    expect(run(twoServers({ algorithm: "least_connections" })).errorRate * 6).toBeGreaterThan(1.3);
  });

  it("is taken out of rotation after the set number of failed checks in a row", () => {
    // Checks at 20 s and 21 s fail; from 21 s on, only api-2 gets requests: one second of half the traffic.
    const checked = twoServers({ healthCheckIntervalMs: 1000, unhealthyAfter: 2 });
    expect(run(checked).errorRate * 120).toBeCloseTo(1, 1);
    // Three failed checks take two seconds.
    const patient = twoServers({ healthCheckIntervalMs: 1000, unhealthyAfter: 3 });
    expect(run(patient).errorRate * 60).toBeCloseTo(1, 1);
    // Checks every 250 ms, one failure: out at once, since the first check falls at the moment of the crash.
    const quick = twoServers({ healthCheckIntervalMs: 250, unhealthyAfter: 1 });
    expect(run(quick).errorRate).toBeLessThan(0.0005);
  });

  it("gets requests again once it passes a check after coming back", () => {
    const checked = twoServers({ healthCheckIntervalMs: 1000, unhealthyAfter: 2 });
    // 40 s of serving its half, less the 1 s it was still sent requests while down.
    const served = node(checked, "api-1").completed!;
    expect(served / 19_500).toBeCloseTo(1, 1);
    expect(node(checked, "api-2").completed! / 40_500).toBeCloseTo(1, 1);
  });

  it("with every server out of rotation, the load balancer refuses requests itself", () => {
    const checked = twoServers({ healthCheckIntervalMs: 1000, unhealthyAfter: 1 });
    const both = [crash, { ...crash, node: "api-2" }];
    const result = run(checked, both);
    expect(result.errorRate * 3).toBeCloseTo(1, 1);
    // Out from the check at 20 s, back from the one at 40 s.
    expect(node(checked, "lb", both).rejected! / 20_000).toBeCloseTo(1, 1);
  });

  it("stays out of rotation when the interval of the checks changes while it is down", () => {
    const live = new LiveRun(twoServers({ healthCheckIntervalMs: 500 }), { seed: 1 });
    live.setOutage("api-1", true);
    live.advance(seconds(3));
    live.retune(twoServers({ healthCheckIntervalMs: 250 }));
    live.advance(seconds(2));
    expect(live.metrics(2).errorRate).toBe(0);
    // Turned off, the checks no longer keep anything out.
    live.retune(twoServers({ healthCheckIntervalMs: 0 }));
    live.advance(seconds(2));
    expect(live.metrics(2).errorRate).toBeCloseTo(0.5, 1);
  });

  it("can be crashed by hand in a live run, with checks turned on while it runs", () => {
    const live = new LiveRun(twoServers(), { seed: 1 });
    const api1 = () => live.metrics(2).nodes.find((n) => n.id === "api-1")!;
    live.advance(seconds(3));
    expect(api1().down).toBe(false);
    live.setOutage("api-1", true);
    live.advance(seconds(3));
    expect(api1().down).toBe(true);
    expect(live.metrics(2).errorRate).toBeCloseTo(0.5, 1);
    live.retune(twoServers({ healthCheckIntervalMs: 500, unhealthyAfter: 2 }));
    live.advance(seconds(3));
    expect(live.metrics(2).errorRate).toBe(0);
    const lb = live.metrics(2).nodes.find((n) => n.id === "lb")!;
    expect(lb.outOfRotation).toEqual(["api-1"]);
    live.setOutage("api-1", false);
    live.advance(seconds(3));
    expect(live.metrics(2).nodes.find((n) => n.id === "lb")!.outOfRotation).toEqual([]);
    expect(api1().utilization).toBeGreaterThan(0);
  });
});

describe("A zone outage in a scenario", () => {
  const zoned = (zone2: "a" | "b") =>
    parseDesign({
      ...twoServers({ healthCheckIntervalMs: 1000, unhealthyAfter: 2 }),
      nodes: twoServers({ healthCheckIntervalMs: 1000, unhealthyAfter: 2 }).nodes.map((n) =>
        n.id === "api-1" ? { ...n, zone: "a" } : n.id === "api-2" ? { ...n, zone: zone2 } : n,
      ),
    });
  const scenario = {
    name: "zone a fails",
    durationSeconds: 60,
    warmupSeconds: 0,
    events: [],
    outages: [],
    zoneOutages: [{ zone: "a" as const, location: "none" as const, atSeconds: 20, durationSeconds: 20 }],
  };

  it("keeps a server down until every outage covering it has ended", () => {
    const both = zoned("a");
    if (!both.ok) throw new Error("invalid design");
    // api-1 alone from 10 s to 30 s, then zone a from 20 s to 50 s: api-1 stays down from 10 s to 50 s.
    const overlapping = {
      ...scenario,
      outages: [{ node: "api-1", atSeconds: 10, durationSeconds: 20 }],
      zoneOutages: [{ zone: "a" as const, location: "none" as const, atSeconds: 20, durationSeconds: 30 }],
    };
    const result = runScenario(both.design, overlapping, 3);
    // api-1 serves its half for the 20 s outside 10-50 s, less the seconds its checks take to notice.
    const served = result.nodes.find((n) => n.id === "api-1")!.completed!;
    expect(served / 10_000).toBeCloseTo(1, 0);
  });

  it("crashes every server in the zone at the time, so spreading servers over zones survives it", () => {
    const both = zoned("a");
    const spread = zoned("b");
    if (!both.ok || !spread.ok) throw new Error("invalid design");
    // Both in zone a: everything fails for 20 s of 60, a third, less the second before checks notice.
    expect(runScenario(both.design, scenario, 3).errorRate * 3).toBeCloseTo(1, 1);
    // api-2 in zone b carries everything once the checks take api-1 out.
    expect(runScenario(spread.design, scenario, 3).errorRate).toBeLessThan(0.01);
  });
});
