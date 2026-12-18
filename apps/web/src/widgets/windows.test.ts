import { describe, expect, it } from "vitest";
import { CLICKS, countClicks } from "./windows";

const total = (counts: ReturnType<typeof countClicks>) =>
  counts.windows.reduce((sum, w) => sum + w.counted.length, 0);

describe("counting clicks in one-minute windows", () => {
  it("counts every click in the minute it happened when waiting long enough for the latest one", () => {
    const counts = countClicks("eventTime", 60);
    expect(counts.dropped).toEqual([]);
    expect(counts.misplaced).toEqual([]);
    expect(total(counts)).toBe(CLICKS.length);
  });

  it("drops clicks that arrive after their minute was published when it does not wait", () => {
    const counts = countClicks("eventTime", 0);
    // Click h happened at 0:50 but arrived at 1:40, after the first minute was published.
    expect(counts.dropped).toContain("h");
    expect(total(counts) + counts.dropped.length).toBe(CLICKS.length);
  });

  it("publishes later the longer it waits", () => {
    const first = (wait: number) => countClicks("eventTime", wait).windows[0]!.publishedAt!;
    expect(first(30)).toBeGreaterThan(first(0));
  });

  it("never drops a click by arrival time, but counts delayed ones in the wrong minute", () => {
    const counts = countClicks("arrivalTime", 0);
    expect(counts.dropped).toEqual([]);
    expect(counts.misplaced).toEqual(expect.arrayContaining(["d", "h"]));
  });
});
