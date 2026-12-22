import { type Design, type Node, parseSharedRun } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { twoServers } from "../examples";
import { MAX_TICK_GAP_MS, SimController } from "./controller";
import type { FromWorker } from "./protocol";

/** A controller driven by a fake clock, recording everything it posts. */
function setup() {
  let clock = 0;
  const posted: FromWorker[] = [];
  const controller = new SimController(
    () => clock,
    (message) => posted.push(message),
  );
  const wait = (wallMs: number, tickEveryMs = 16) => {
    for (let elapsed = 0; elapsed < wallMs; elapsed += tickEveryMs) {
      clock += tickEveryMs;
      controller.tick();
    }
  };
  const last = () => {
    const message = posted[posted.length - 1];
    if (message?.type !== "metrics") throw new Error(`Expected metrics, got ${JSON.stringify(message)}`);
    return message;
  };
  return { controller, posted, wait, last };
}

describe("recording a run", () => {
  /** The controller's recording so far. */
  const recordingOf = ({ controller, posted }: ReturnType<typeof setup>) => {
    controller.handle({ type: "getRecording" });
    const message = posted.at(-1);
    if (message?.type !== "recording") throw new Error("Expected a recording");
    return message.run;
  };
  const withCores = (cores: number): Design => ({
    ...twoServers,
    nodes: twoServers.nodes.map((node) => (node.id === "api-1" ? ({ ...node, cores } as Node) : node)),
  });

  it("plays again exactly, whatever the ticks, with changes made before and during the run", () => {
    const first = setup();
    const { controller, wait, last } = first;
    controller.handle({ type: "load", design: twoServers, seed: 7 });
    controller.handle({ type: "setRequestsPerSecond", nodeId: "users", requestsPerSecond: 2500 });
    controller.handle({ type: "play" });
    wait(1_000, 20);
    controller.handle({ type: "setOutage", nodeId: "api-2", down: true });
    wait(1_000, 20);
    controller.handle({ type: "setOutage", nodeId: "api-2", down: false });
    controller.handle({ type: "setRequestsPerSecond", nodeId: "users", requestsPerSecond: 4000 });
    wait(1_000, 20);
    // The page sends the whole design, with the users' rate in it as it is now.
    const bigger = withCores(8);
    controller.handle({
      type: "retune",
      design: {
        ...bigger,
        nodes: bigger.nodes.map((n) => (n.type === "clients" ? { ...n, requestsPerSecond: 4000 } : n)),
      },
    });
    controller.handle({ type: "setSlowerBy", nodeId: "api-2", factor: 3 });
    wait(2_000, 20);
    controller.handle({ type: "pause" });
    const watched = last().metrics;
    expect(watched.timeSeconds).toBe(5);

    // Through JSON, as a link carries it.
    const run = parseSharedRun(JSON.parse(JSON.stringify(recordingOf(first))));
    if (!run.ok) throw new Error(run.errors.join("\n"));
    expect(run.run.changes.map(({ type, at }) => [type, at])).toEqual([
      ["outage", 1_000_000],
      ["outage", 2_000_000],
      ["traffic", 2_000_000],
      ["settings", 3_000_000],
      ["slowdown", 3_000_000],
    ]);
    const again = setup();
    again.controller.handle({ type: "load", ...run.run });
    again.controller.handle({ type: "play" });
    again.wait(5_000, 50);
    again.controller.handle({ type: "pause" });
    expect(again.last().metrics).toEqual(watched);
  });

  it("does not go back to the start when a run changed just after play is paused and played", () => {
    const { controller, wait, last } = setup();
    controller.handle({ type: "load", design: twoServers, seed: 1 });
    controller.handle({ type: "play" });
    // Before the first tick, as when the worker was still loading.
    controller.handle({ type: "setRequestsPerSecond", nodeId: "users", requestsPerSecond: 3000 });
    wait(2_000, 20);
    controller.handle({ type: "pause" });
    controller.handle({ type: "play" });
    expect(last().metrics.timeSeconds).toBe(2);
  });

  it("starts a recorded run from the changes it has at time 0, and keeps its time", () => {
    const { controller, wait, last } = setup();
    controller.handle({
      type: "load",
      design: twoServers,
      seed: 1,
      changes: [{ type: "traffic", at: 0, node: "users", requestsPerSecond: 3000 }],
    });
    controller.handle({ type: "play" });
    wait(1_000, 20);
    controller.handle({ type: "pause" });
    expect(last().metrics.timeSeconds).toBe(1);
    expect(last().metrics.nodes.find(({ id }) => id === "users")?.requestsPerSecond).toBe(3000);
  });

  it("leaves out changes that change nothing", () => {
    const run = setup();
    run.controller.handle({ type: "load", design: twoServers, seed: 1 });
    run.controller.handle({ type: "play" });
    run.wait(100);
    run.controller.handle({ type: "setRequestsPerSecond", nodeId: "users", requestsPerSecond: 2000 });
    run.controller.handle({ type: "setOutage", nodeId: "api-1", down: false });
    run.controller.handle({ type: "setSlowerBy", nodeId: "api-1", factor: 1 });
    run.controller.handle({ type: "retune", design: withCores(4) });
    expect(recordingOf(run).changes).toEqual([]);
  });

  it("starts over with a new run", () => {
    const run = setup();
    run.controller.handle({ type: "load", design: twoServers, seed: 1 });
    run.controller.handle({ type: "setOutage", nodeId: "api-1", down: true });
    expect(recordingOf(run).changes).toHaveLength(1);
    run.controller.handle({ type: "load", design: twoServers, seed: 1 });
    expect(recordingOf(run).changes).toEqual([]);
  });
});

describe("SimController", () => {
  it("runs simulated time in step with the wall clock while playing", () => {
    const { controller, wait, last } = setup();
    controller.handle({ type: "load", design: twoServers, seed: 1 });
    expect(last().playing).toBe(false);

    controller.handle({ type: "play" });
    wait(2_000);
    expect(last().playing).toBe(true);
    // Metrics are posted once a second; pausing posts the current numbers.
    controller.handle({ type: "pause" });
    expect(last().metrics.timeSeconds).toBeCloseTo(2, 1);
    expect(last().metrics.throughputPerSecond).toBeGreaterThan(1_500);
  });

  it("posts metrics once a second, not on every tick", () => {
    const { controller, posted, wait } = setup();
    controller.handle({ type: "load", design: twoServers, seed: 1 });
    controller.handle({ type: "play" });
    const before = posted.length;
    wait(5_000);
    expect(posted.length - before).toBeGreaterThanOrEqual(4);
    expect(posted.length - before).toBeLessThanOrEqual(6);
  });

  it("stops advancing while paused", () => {
    const { controller, wait, last } = setup();
    controller.handle({ type: "load", design: twoServers, seed: 1 });
    controller.handle({ type: "play" });
    wait(1_000);
    controller.handle({ type: "pause" });
    const pausedAt = last().metrics.timeSeconds;
    wait(1_000);
    controller.handle({ type: "play" });
    expect(last().metrics.timeSeconds).toBe(pausedAt);
  });

  it("scales simulated time by the speed", () => {
    const { controller, wait, last } = setup();
    controller.handle({ type: "load", design: twoServers, seed: 1 });
    controller.handle({ type: "setSpeed", speed: 10 });
    controller.handle({ type: "play" });
    wait(1_000);
    controller.handle({ type: "pause" });
    expect(last().metrics.timeSeconds).toBeCloseTo(10, 0);
  });

  it("catches up on at most a short gap after the timer was delayed", () => {
    const { controller, wait, last } = setup();
    controller.handle({ type: "load", design: twoServers, seed: 1 });
    controller.handle({ type: "play" });
    wait(5_000, 5_000); // one tick after five seconds, as in a background tab
    expect(last().metrics.timeSeconds).toBe(MAX_TICK_GAP_MS / 1000);
  });

  it("applies traffic changes during the run", () => {
    const { controller, wait, last } = setup();
    controller.handle({ type: "load", design: twoServers, seed: 1 });
    controller.handle({ type: "play" });
    controller.handle({ type: "setRequestsPerSecond", nodeId: "users", requestsPerSecond: 6000 });
    wait(6_000);
    expect(last().metrics.errorRate).toBeGreaterThan(0.3);
  });

  it("reports problems as error messages instead of throwing", () => {
    const { controller, posted } = setup();
    controller.handle({ type: "play" });
    expect(posted.pop()).toEqual({ type: "error", message: "No design is loaded" });

    controller.handle({ type: "load", design: twoServers, seed: 1 });
    controller.handle({ type: "setRequestsPerSecond", nodeId: "api-1", requestsPerSecond: 10 });
    expect(posted.pop()).toMatchObject({
      type: "error",
      message: expect.stringMatching(/not a clients node/),
    });
    controller.handle({ type: "setSpeed", speed: 0 });
    expect(posted.pop()).toMatchObject({ type: "error" });
  });

  it("sends a quick update after play and after changes, then returns to once a second", () => {
    const { controller, posted, wait, last } = setup();
    controller.handle({ type: "load", design: twoServers, seed: 1 });
    controller.handle({ type: "play" });
    const metricsPosts = () => posted.filter((m) => m.type === "metrics").length;

    const afterPlay = metricsPosts();
    wait(300);
    expect(metricsPosts()).toBe(afterPlay + 1);
    expect(last().metrics.throughputPerSecond).toBeGreaterThan(1_000);

    wait(800);
    expect(metricsPosts()).toBe(afterPlay + 1);

    controller.handle({ type: "setRequestsPerSecond", nodeId: "users", requestsPerSecond: 3000 });
    // No update on the change itself, one soon after.
    expect(metricsPosts()).toBe(afterPlay + 1);
    wait(300);
    expect(metricsPosts()).toBe(afterPlay + 2);
  });

  it("does not post on every slider movement while playing", () => {
    const { controller, posted, wait } = setup();
    controller.handle({ type: "load", design: twoServers, seed: 1 });
    controller.handle({ type: "play" });
    wait(1_500);
    const before = posted.length;
    for (let rate = 2000; rate < 2500; rate += 10) {
      controller.handle({ type: "setRequestsPerSecond", nodeId: "users", requestsPerSecond: rate });
    }
    expect(posted.length).toBe(before);
  });
});
