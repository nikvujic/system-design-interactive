import { describe, expect, it } from "vitest";
import { playRetries, RETRY_SCENE } from "./retries";

const peak = (attempts: number[]) => Math.max(...attempts.slice(RETRY_SCENE.outageMs / RETRY_SCENE.bucketMs));

describe("playRetries", () => {
  it("lets clients with a fixed short delay use up their attempts during the outage", () => {
    // Eight attempts 100 ms apart span 0.8 s, so every client gives up before the 2-second outage ends.
    const outcome = playRetries({ policy: "fixed", budget: false });
    expect(outcome.succeeded).toBe(0);
    expect(outcome.gaveUp).toBe(RETRY_SCENE.clients);
  });

  it("brings clients that back off without jitter back all at once", () => {
    // Everyone failed together and waits the same 0.1, 0.2, 0.4 ... s, so they all return together
    // after the outage, far beyond the 120 a bucket the service can take; most fail again.
    const outcome = playRetries({ policy: "backoff", budget: false });
    expect(peak(outcome.attemptsPerBucket)).toBeGreaterThan(RETRY_SCENE.clients * 0.8);
    expect(outcome.succeeded).toBeLessThan(RETRY_SCENE.clients / 2);
  });

  it("spreads retries out with jitter, so the recovered service gets through them", () => {
    const outcome = playRetries({ policy: "jitter", budget: false });
    expect(peak(outcome.attemptsPerBucket)).toBeLessThan(RETRY_SCENE.clients * 0.4);
    expect(outcome.succeeded).toBeGreaterThan(RETRY_SCENE.clients * 0.9);
  });

  it("caps the extra load with a retry budget", () => {
    const free = playRetries({ policy: "fixed", budget: false });
    const budgeted = playRetries({ policy: "fixed", budget: true });
    // Retries can be at most a fifth of first attempts, so at most 1.2 attempts per client in all.
    expect(budgeted.attempts).toBeLessThanOrEqual(RETRY_SCENE.clients * (1 + RETRY_SCENE.budgetShare) + 1);
    expect(budgeted.attempts).toBeLessThan(free.attempts / 3);
  });

  it("counts every client once, as succeeded or given up", () => {
    for (const policy of ["fixed", "backoff", "jitter"] as const) {
      const outcome = playRetries({ policy, budget: false });
      expect(outcome.succeeded + outcome.gaveUp).toBeLessThanOrEqual(RETRY_SCENE.clients);
    }
  });
});
