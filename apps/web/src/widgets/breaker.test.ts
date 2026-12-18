import { describe, expect, it } from "vitest";
import { callThroughOutage } from "./breaker";

// 10 calls a second for 20 s; the dependency hangs from 2 s to 12 s; calls give up after 1 s.
const SETUP = { callsPerSecond: 10, seconds: 20, outage: { fromMs: 2000, toMs: 12000 }, timeoutMs: 1000 };

describe("callThroughOutage", () => {
  it("without a breaker, makes every call during the outage wait out the timeout", () => {
    const run = callThroughOutage({ ...SETUP, breaker: undefined });
    const during = run.calls.filter((c) => c.atMs >= 2000 && c.atMs < 12000);
    expect(during).toHaveLength(100);
    expect(during.every((c) => c.outcome === "timedOut")).toBe(true);
    expect(run.sentDuringOutage).toBe(100);
    expect(run.waitedSeconds).toBe(100);
  });

  it("with a breaker, fails most calls fast and sends only a few to the hanging dependency", () => {
    const run = callThroughOutage({ ...SETUP, breaker: { failuresToOpen: 5, openMs: 3000 } });
    // The 5th timeout ends 1.4 s into the outage; until then 15 calls were sent. Each 3 s pause then
    // ends with one trial call, which times out until the dependency is back.
    expect(run.sentDuringOutage).toBeLessThan(25);
    expect(run.calls.filter((c) => c.outcome === "failedFast").length).toBeGreaterThan(60);
    expect(run.waitedSeconds).toBeLessThan(25);
  });

  it("closes again once a trial call succeeds after the outage", () => {
    const run = callThroughOutage({ ...SETUP, breaker: { failuresToOpen: 5, openMs: 3000 } });
    const after = run.calls.filter((c) => c.atMs >= 16000);
    expect(after.every((c) => c.outcome === "ok")).toBe(true);
    expect(run.calls.some((c) => c.outcome === "trialOk")).toBe(true);
  });

  it("answers every call when nothing fails", () => {
    const run = callThroughOutage({
      ...SETUP,
      outage: { fromMs: 0, toMs: 0 },
      breaker: { failuresToOpen: 5, openMs: 3000 },
    });
    expect(run.calls.every((c) => c.outcome === "ok")).toBe(true);
  });
});
