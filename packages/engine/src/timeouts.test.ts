import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { LiveRun } from "./live-run";
import { type RunResult, runDesign } from "./run-design";
import { seconds } from "./time";

/** Users -> one server; `serviceTime` and the clients' timeout and retries vary. */
const design = (
  rate: number,
  cores: number,
  serviceTime: object,
  clients: { timeoutMs?: number; retries?: number; retryDelayMs?: number; networkRoundTripMs?: number } = {},
): Design => {
  const result = parseDesign({
    schemaVersion: 2,
    nodes: [
      { id: "users", type: "clients", requestsPerSecond: rate, writeShare: 0, ...clients },
      { id: "api", type: "server", cores, queueCapacity: 1000, serviceTime },
    ],
    edges: [{ from: "users", to: "api" }],
  });
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
};
const run = (d: Design): RunResult => runDesign(d, { durationSeconds: 30, warmupSeconds: 5, seed: 2 });
const api = (result: RunResult) => result.nodes.find((n) => n.id === "api")!;

describe("client timeouts", () => {
  it("change nothing when every request finishes well within them", () => {
    const fast = { kind: "constant", ms: 2 };
    // Only the simulation's own work differs: each request schedules a timeout that never fires.
    const { eventsProcessed: _with, ...withTimeout } = run(design(500, 4, fast, { timeoutMs: 1000 }));
    const { eventsProcessed: _without, ...without } = run(design(500, 4, fast));
    expect(withTimeout).toEqual(without);
  });

  it("fail requests that take longer, though the server still does their work", () => {
    // Each request takes 50 ms on one core, at 5 a second: almost none wait, all exceed 20 ms.
    const result = run(design(5, 1, { kind: "constant", ms: 50 }, { timeoutMs: 20 }));
    expect(result.errorRate).toBe(1);
    expect(result.latency).toBeUndefined();
    // About 5 a second for 30 seconds, every one processed in full.
    expect(api(result).completed).toBeGreaterThan(120);
  });

  it("keep every successful request within the timeout", () => {
    const result = run(design(1000, 4, { kind: "lognormal", medianMs: 2, p99Ms: 30 }, { timeoutMs: 10 }));
    expect(result.errorRate).toBeGreaterThan(0);
    expect(result.latency!.maxMs).toBeLessThanOrEqual(10.5);
  });

  it("count the users' network round trip as part of the wait", () => {
    const thirty = { kind: "constant", ms: 30 };
    // 100 ms of travel and 30 ms of work, with cores to spare so nothing waits: 130 ms in all.
    expect(run(design(5, 64, thirty, { timeoutMs: 120, networkRoundTripMs: 100 })).errorRate).toBe(1);
    expect(run(design(5, 64, thirty, { timeoutMs: 140, networkRoundTripMs: 100 })).errorRate).toBe(0);
  });

  it("send more work to the server when timed-out requests are retried", () => {
    const slow = { kind: "constant", ms: 50 };
    const once = run(design(5, 1, slow, { timeoutMs: 20 }));
    const retried = run(design(5, 1, slow, { timeoutMs: 20, retries: 2, retryDelayMs: 10 }));
    // Each request now reaches the server three times, and still fails.
    expect(api(retried).completed! / api(once).completed!).toBeGreaterThan(2.5);
    expect(retried.errorRate).toBe(1);
  });
});

describe("timeouts in a live run", () => {
  it("are counted per second on the clients node", () => {
    // Every request takes 50 ms against a 20 ms timeout, at 5 a second.
    const live = new LiveRun(design(5, 64, { kind: "constant", ms: 50 }, { timeoutMs: 20 }), { seed: 2 });
    live.advance(seconds(20));
    const users = live.metrics(10).nodes.find((n) => n.id === "users")!;
    expect(users.timedOutPerSecond).toBeGreaterThan(4);
    expect(users.timedOutPerSecond).toBeLessThan(6);
  });

  it("are not reported for clients without a timeout", () => {
    const live = new LiveRun(design(5, 64, { kind: "constant", ms: 50 }), { seed: 2 });
    live.advance(seconds(5));
    expect(live.metrics().nodes.find((n) => n.id === "users")!.timedOutPerSecond).toBeUndefined();
  });
});
