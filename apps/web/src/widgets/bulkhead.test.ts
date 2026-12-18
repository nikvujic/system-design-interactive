import { describe, expect, it } from "vitest";
import { HANG, PER_SECOND, runShop } from "./bulkhead";

const none = { bulkhead: false, timeout: false, fallback: false };
const hangSeconds = (HANG.toMs - HANG.fromMs) / 1000;

describe("runShop", () => {
  it("serves everything when nothing hangs outside the hang", () => {
    const run = runShop(none);
    // Before the hang, all checkouts in the first two seconds succeed.
    expect(run.checkoutsPerSecond.slice(0, 2)).toEqual([PER_SECOND, PER_SECOND]);
  });

  it("lets a hanging dependency take every thread, so checkouts fail too, without protection", () => {
    // Product pages arrive 20 a second and each holds its thread until the hang ends, so the ten
    // threads are gone half a second into the hang.
    const run = runShop(none);
    expect(run.checkoutsPerSecond[4]).toBe(0);
    expect(run.checkout.failed).toBeGreaterThan(PER_SECOND * (hangSeconds - 1));
  });

  it("keeps checkouts working with a bulkhead, which caps the threads stuck on recommendations", () => {
    const run = runShop({ ...none, bulkhead: true });
    expect(run.checkout.failed).toBe(0);
    // Product pages beyond the three slots fail while it hangs.
    expect(run.product.failed).toBeGreaterThan(0);
  });

  it("keeps checkouts working with a timeout, which frees each thread after a short wait", () => {
    // 20 pages a second each holding a thread 200 ms: about 4 threads busy, leaving room.
    const run = runShop({ ...none, timeout: true });
    expect(run.checkout.failed).toBe(0);
  });

  it("shows product pages without recommendations instead of failing them, with a fallback", () => {
    const run = runShop({ bulkhead: true, timeout: true, fallback: true });
    expect(run.product.failed).toBe(0);
    expect(run.product.degraded).toBeGreaterThan(PER_SECOND * (hangSeconds - 1));
    expect(run.checkout.failed).toBe(0);
  });
});
