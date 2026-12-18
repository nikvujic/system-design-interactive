import { describe, expect, it } from "vitest";
import { assign, MESSAGES_PER_SECOND, summarize } from "./consumer-groups";

describe("consumer groups", () => {
  it("gives every partition to exactly one consumer", () => {
    const owned = assign(6, 4).flatMap((c) => c.partitions);
    expect(owned.sort()).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("leaves consumers beyond the partition count with nothing to read", () => {
    const summary = summarize(assign(3, 6));
    expect(summary.idle).toBe(3);
    // Three busy consumers, each with 2,000 a second against 1,500: the group falls behind.
    expect(summary.behind).toBe(3);
  });

  it("keeps up once enough consumers share enough partitions", () => {
    const summary = summarize(assign(6, 6));
    expect(summary.behind).toBe(0);
    expect(summary.processed).toBe(MESSAGES_PER_SECOND);
  });

  it("falls behind with too few consumers, however many partitions", () => {
    expect(summarize(assign(12, 2)).behind).toBe(2);
  });
});
