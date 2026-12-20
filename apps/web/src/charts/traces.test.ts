import type { Trace } from "@sdi/engine";
import { describe, expect, it } from "vitest";
import { pickTraces, RecentTraces, waterfall } from "./traces";

/** A request sent at 1 s, 40 ms away: 3 ms queued at api, 2 ms of work, then a 1 ms database read. */
const trace = (overrides: Partial<Trace> = {}): Trace => ({
  id: 1,
  clients: "users",
  sentAt: 1_000_000,
  endedAt: 1_006_000,
  travel: 40_000,
  outcome: "ok",
  tries: 1,
  spans: [
    { node: "lb", depth: 0, arrivedAt: 1_000_000, leftAt: 1_000_000 },
    {
      node: "api",
      depth: 0,
      arrivedAt: 1_000_000,
      startedAt: 1_003_000,
      processedAt: 1_005_000,
      leftAt: 1_006_000,
    },
    {
      node: "db",
      depth: 1,
      arrivedAt: 1_005_000,
      startedAt: 1_005_000,
      processedAt: 1_006_000,
      leftAt: 1_006_000,
    },
  ],
  ...overrides,
});

describe("waterfall", () => {
  it("draws each component's waiting, working and calls, with half the network time at each end", () => {
    const { rows, spent } = waterfall(trace());
    expect(rows.map((row) => [row.label, row.segments.map((s) => [s.kind, s.from, s.to])])).toEqual([
      ["network", [["network", 0, 20_000]]],
      ["lb", []],
      [
        "api",
        [
          ["wait", 20_000, 23_000],
          ["work", 23_000, 25_000],
          ["calls", 25_000, 26_000],
        ],
      ],
      ["db", [["work", 25_000, 26_000]]],
      ["network", [["network", 26_000, 46_000]]],
    ]);
    expect(spent).toEqual({ total: 46_000, network: 40_000, wait: 3_000, work: 3_000, other: 0 });
  });

  it("counts the time between tries as neither waiting nor working", () => {
    const retried = trace({
      endedAt: 1_106_000,
      tries: 2,
      spans: [
        { node: "api", depth: 0, arrivedAt: 1_000_000, leftAt: 1_000_000, refused: true },
        {
          node: "api",
          depth: 0,
          arrivedAt: 1_100_000,
          startedAt: 1_100_000,
          processedAt: 1_106_000,
          leftAt: 1_106_000,
        },
      ],
    });
    const { rows, spent } = waterfall(retried);
    expect(rows[1]).toMatchObject({ label: "api", refused: true, segments: [] });
    expect(spent).toMatchObject({ total: 146_000, work: 6_000, other: 100_000 });
  });
});

describe("pickTraces", () => {
  it("picks the slowest and the median answered request, and the latest failure", () => {
    const fast = trace({ id: 1, endedAt: 1_001_000 });
    const middle = trace({ id: 2, endedAt: 1_005_000 });
    const slow = trace({ id: 3, endedAt: 1_090_000 });
    const failedEarly = trace({ id: 4, outcome: "failed" });
    const failedLate = trace({ id: 5, outcome: "timedOut" });
    const picked = pickTraces([slow, failedEarly, fast, middle, failedLate]);
    expect(picked.slowest?.id).toBe(3);
    expect(picked.typical?.id).toBe(2);
    expect(picked.failed?.id).toBe(5);
    expect(pickTraces([])).toEqual({ slowest: undefined, failed: undefined, typical: undefined });
  });
});

describe("RecentTraces", () => {
  it("keeps the last ten seconds of a run, and starts over with a new run", () => {
    const recent = new RecentTraces();
    recent.add([trace({ id: 1, endedAt: 1_000_000 })], 1_000_000);
    recent.add([trace({ id: 2, endedAt: 12_000_000 })], 12_000_000);
    expect(recent.current.map((t) => t.id)).toEqual([2]);
    // Time went back: a new run, so the old traces do not belong to it.
    recent.add([trace({ id: 3, endedAt: 500_000 })], 500_000);
    expect(recent.current.map((t) => t.id)).toEqual([3]);
  });
});
