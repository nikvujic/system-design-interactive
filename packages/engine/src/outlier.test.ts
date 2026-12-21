import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { LiveRun } from "./live-run";
import { runDesign } from "./run-design";
import { seconds } from "./time";

type Outage = NonNullable<Parameters<typeof runDesign>[1]["outages"]>[number];

/**
 * 1,000 requests a second through a load balancer to roomy servers with a fixed 2 ms service time: 16
 * cores and room for 100 waiting, so each takes 8,000 a second.
 */
function balanced(balancer: Record<string, unknown> = {}, serverIds = ["api-1", "api-2"]): Design {
  const result = parseDesign({
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: 1000, writeShare: 0 },
      { id: "lb", type: "load_balancer", ...balancer },
      ...serverIds.map((id) => ({
        id,
        type: "server",
        cores: 16,
        queueCapacity: 100,
        serviceTime: { kind: "constant", ms: 2 },
      })),
    ],
    edges: [{ from: "users", to: "lb" }, ...serverIds.map((id) => ({ from: "lb", to: id }))],
  });
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
}

const crash: Outage = { node: "api-1", atSeconds: 20, durationSeconds: 20 };
/** Requests that ended in an error over the run. */
function failed(result: ReturnType<typeof runDesign>): number {
  return result.nodes.reduce((sum, node) => sum + (node.lost ?? 0) + (node.rejected ?? 0), 0);
}
const errorCount = (design: Design, outages: Outage[] = [crash]) =>
  failed(runDesign(design, { durationSeconds: 60, seed: 3, outages }));

describe("Outlier detection on a load balancer", () => {
  it("takes a crashed server out after the set number of errors in a row, with no health checks", () => {
    // Without it, the crashed server fails its half of 20 s of traffic.
    expect(errorCount(balanced()) / 10_000).toBeCloseTo(1, 1);
    // With it: 5 errors at the crash, out for 10 s, back at 30 s and 5 more errors, out until it is
    // up again. A request or two inside the server when it crashes is lost too.
    const watched = errorCount(balanced({ ejectAfterErrors: 5, ejectForSeconds: 10 }));
    expect(watched).toBeGreaterThanOrEqual(10);
    expect(watched).toBeLessThanOrEqual(13);
  });

  it("puts a server back after the time it stays out, so a longer time means fewer retakes", () => {
    // Out for 30 s covers the whole crash: only the first 5 errors.
    const long = errorCount(balanced({ ejectAfterErrors: 5, ejectForSeconds: 30 }));
    expect(long).toBeGreaterThanOrEqual(5);
    expect(long).toBeLessThanOrEqual(8);
    // Out for 2 s: back about ten times while down, 5 errors each.
    const short = errorCount(balanced({ ejectAfterErrors: 5, ejectForSeconds: 2 }));
    expect(short).toBeGreaterThanOrEqual(50);
    expect(short).toBeLessThanOrEqual(58);
  });

  it("catches a server that is up but too slow to keep up, which a health check passes", () => {
    // Fifty times as slow: 100 ms a request on 16 cores is 160 a second against its 500.
    const slow: Outage[] = [{ node: "api-1", atSeconds: 10, durationSeconds: 20, slowerBy: 50 }];
    const checked = balanced({ healthCheckIntervalMs: 1000, unhealthyAfter: 2 });
    // The rest, 340 a second for 20 s, is refused by its full queue.
    expect(errorCount(checked, slow) / 6_800).toBeCloseTo(1, 1);
    const watched = balanced({ ejectAfterErrors: 5, ejectForSeconds: 10 });
    expect(errorCount(watched, slow)).toBeLessThan(30);
  });

  it("never takes out more than half of the targets", () => {
    const both: Outage[] = [crash, { ...crash, node: "api-2" }];
    // One of the two goes out; the other keeps its turn and fails, so the load balancer passes
    // everything to it rather than refusing requests itself.
    const watched = runDesign(balanced({ ejectAfterErrors: 5, ejectForSeconds: 60 }), {
      durationSeconds: 60,
      seed: 3,
      outages: both,
    });
    const lb = watched.nodes.find((node) => node.id === "lb")!;
    expect(lb.rejected ?? 0).toBe(0);
    expect(failed(watched) / 20_000).toBeCloseTo(1, 1);
    // Of four, two can be out.
    const four = balanced({ ejectAfterErrors: 5, ejectForSeconds: 60 }, ["a", "b", "c", "d"]);
    const three: Outage[] = ["a", "b", "c"].map((node) => ({ ...crash, node }));
    // The third crashed server stays in rotation beside "d" and fails half of 20 s of traffic.
    expect(errorCount(four, three) / 10_000).toBeCloseTo(1, 1);
  });

  it("counts targets out for failed health checks towards the half it may take out", () => {
    // api-1 crashes and fails its checks; api-2 is so slow it fails too, but it is the last one in rotation.
    const outages: Outage[] = [crash, { node: "api-2", atSeconds: 20, durationSeconds: 20, slowerBy: 50 }];
    const watched = balanced({ ejectAfterErrors: 5, ejectForSeconds: 10, healthCheckIntervalMs: 1000 });
    const result = runDesign(watched, { durationSeconds: 60, seed: 3, outages });
    expect(result.nodes.find((node) => node.id === "lb")!.rejected ?? 0).toBe(0);
  });

  it("never takes out a load balancer's only target", () => {
    const lone = balanced({ ejectAfterErrors: 1 }, ["api-1"]);
    expect(errorCount(lone) / 20_000).toBeCloseTo(1, 1);
  });

  it("can be turned on during a run, and turning it off puts every target back", () => {
    const design = balanced();
    const live = new LiveRun(design, { seed: 3 });
    live.setOutage("api-1", true);
    live.retune(balanced({ ejectAfterErrors: 5, ejectForSeconds: 300 }));
    live.advance(seconds(2));
    const out = live.metrics(2).nodes.find((node) => node.id === "lb")!;
    expect(out.outOfRotation).toEqual(["api-1"]);
    live.retune(design);
    live.advance(seconds(1));
    const back = live.metrics(1).nodes.find((node) => node.id === "lb")!;
    expect(back.outOfRotation).toEqual([]);
  });
});
