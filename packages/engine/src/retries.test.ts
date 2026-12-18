import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { LiveRun } from "./live-run";
import { type RunResult, runDesign } from "./run-design";
import { seconds } from "./time";

type Backoff = "fixed" | "exponential" | "exponential_with_jitter";

/**
 * Users -> one server with 4 cores and a 2 ms fixed service time: room for 2,000 requests a second.
 * `traffic` events change the users' rate during the run.
 */
const design = (
  rate: number,
  retries: number,
  retryBackoff: Backoff = "fixed",
  retryDelayMs = 100,
): Design => {
  const result = parseDesign({
    schemaVersion: 2,
    nodes: [
      {
        id: "users",
        type: "clients",
        requestsPerSecond: rate,
        writeShare: 0,
        retries,
        retryDelayMs,
        retryBackoff,
      },
      { id: "api", type: "server", cores: 4, queueCapacity: 20, serviceTime: { kind: "constant", ms: 2 } },
    ],
    edges: [{ from: "users", to: "api" }],
  });
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
};

const api = (run: RunResult) => run.nodes.find((n) => n.id === "api")!;
const attempts = (run: RunResult) => api(run).completed! + api(run).rejected!;

describe("clients that retry failed requests", () => {
  it("change nothing while no request fails", () => {
    const options = { durationSeconds: 20, warmupSeconds: 2, seed: 3 };
    expect(runDesign(design(1000, 3), options)).toEqual(runDesign(design(1000, 0), options));
  });

  it("cannot add capacity: at twice the capacity about half the requests still fail", () => {
    // The server finishes at most 2,000 a second whatever is sent, so of 4,000 new requests a
    // second at most about half can succeed, however often each one is tried.
    const options = { durationSeconds: 20, warmupSeconds: 5, seed: 1 };
    const once = runDesign(design(4000, 0), options);
    const retried = runDesign(design(4000, 3), options);
    expect(once.errorRate).toBeCloseTo(0.5, 1);
    expect(retried.errorRate).toBeGreaterThan(0.45);
    // Each failed request is tried up to 4 times, so the server gets far more attempts.
    expect(attempts(retried)).toBeGreaterThan(2 * attempts(once));
  });

  it("count a request still waiting to retry when the run ends as failed", () => {
    // Ten-second waits: most failed requests are still waiting for their retry when the 20 s run
    // ends. They have failed every try so far, so they must not drop out of the error rate.
    const options = { durationSeconds: 20, warmupSeconds: 5, seed: 1 };
    const retried = runDesign(design(4000, 3, "exponential", 10_000), options);
    expect(retried.errorRate).toBeGreaterThan(0.45);
  });

  it("measure latency from the first attempt, so a retried request is at least one delay slower", () => {
    const run = runDesign(design(4000, 1, "fixed", 100), { durationSeconds: 10, warmupSeconds: 2, seed: 1 });
    expect(run.latency!.maxMs).toBeGreaterThan(100);
  });

  /** Half a second at three times the capacity in the middle of a quiet 12-second run. */
  const afterBurst = (retries: number, retryBackoff: Backoff) =>
    runDesign(design(1000, retries, retryBackoff, 1000), {
      durationSeconds: 12,
      warmupSeconds: 1,
      seed: 1,
      traffic: [
        { atSeconds: 5, requestsPerSecond: 6000, rampSeconds: 0 },
        { atSeconds: 5.5, requestsPerSecond: 1000, rampSeconds: 0 },
      ],
    });

  it("recover nearly every request refused in a short burst, when the retries are spread out", () => {
    // About 2,000 requests are refused in the burst. With jitter their retries arrive scattered
    // over the next seconds, while the server has room.
    const once = afterBurst(0, "fixed");
    const retried = afterBurst(3, "exponential_with_jitter");
    expect(once.errorRate).toBeGreaterThan(0.1);
    expect(retried.errorRate).toBeLessThan(once.errorRate / 50);
  });

  it("recover fewer when every refused request is retried after the same wait, as a new burst", () => {
    // The refused requests come back together a second later, faster than the server can take them.
    const fixed = afterBurst(3, "fixed");
    const jittered = afterBurst(3, "exponential_with_jitter");
    expect(fixed.errorRate).toBeGreaterThan(5 * jittered.errorRate);
  });

  it("are counted per second on the clients in a live run", () => {
    const run = new LiveRun(design(4000, 3), { seed: 1 });
    run.advance(seconds(10));
    const users = run.metrics().nodes.find((n) => n.id === "users")!;
    expect(users.retriesPerSecond).toBeGreaterThan(1000);
  });
});
