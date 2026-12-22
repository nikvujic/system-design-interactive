import { type Design, type Outage, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { nodeCost } from "./cost";
import { LiveRun } from "./live-run";
import { runDesign } from "./run-design";
import { seconds } from "./time";

type Consistency = "one" | "quorum" | "all";
interface Options {
  rate?: number;
  writeShare?: number;
  dataItems?: number;
  popularitySkew?: number;
  machines?: number;
  copies?: number;
  cores?: number;
  maxConnections?: number;
  read?: Consistency;
  write?: Consistency;
  readTime?: object;
  writeTime?: object;
}

/** Users -> one large, instant server -> a NoSQL database on several machines. */
function storeDesign(options: Options = {}): Design {
  const result = parseDesign({
    schemaVersion: 2,
    nodes: [
      {
        id: "users",
        type: "clients",
        requestsPerSecond: options.rate ?? 300,
        writeShare: options.writeShare ?? 0.5,
        dataItems: options.dataItems ?? 3000,
        popularitySkew: options.popularitySkew ?? 0,
      },
      {
        id: "api",
        type: "server",
        cores: 256,
        queueCapacity: 10_000,
        serviceTime: { kind: "constant", ms: 0.001 },
      },
      {
        id: "store",
        type: "nosql_database",
        machines: options.machines ?? 3,
        copies: options.copies ?? 3,
        cores: options.cores ?? 4,
        maxConnections: options.maxConnections ?? 1000,
        readConsistency: options.read ?? "quorum",
        writeConsistency: options.write ?? "quorum",
        readTime: options.readTime ?? { kind: "constant", ms: 1 },
        writeTime: options.writeTime ?? { kind: "constant", ms: 1 },
      },
    ],
    edges: [
      { from: "users", to: "api" },
      { from: "api", to: "store" },
    ],
  });
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
}

const run = (options: Options, outages: Outage[] = [], durationSeconds = 40) => {
  const result = runDesign(storeDesign(options), { durationSeconds, seed: 7, outages });
  return { ...result, store: result.nodes.find((node) => node.id === "store")! };
};
const outage: Outage[] = [{ node: "store", atSeconds: 10, durationSeconds: 20 }];

describe("a NoSQL database's answers", () => {
  // Three copies that each take an exponential time of mean 1 ms, with cores to spare: the first of three
  // is done after 1/3 ms on average, the second after 1/3 + 1/2, and the last after 1/3 + 1/2 + 1.
  it.each([
    ["one", 1 / 3],
    ["quorum", 1 / 3 + 1 / 2],
    ["all", 1 / 3 + 1 / 2 + 1],
  ] as const)("answer a write once %s of three copies has it", (write, meanMs) => {
    const result = run({
      write,
      writeShare: 1,
      cores: 64,
      writeTime: { kind: "exponential", meanMs: 1 },
    });
    expect(result.latency!.meanMs).toBeGreaterThan(meanMs * 0.95);
    expect(result.latency!.meanMs).toBeLessThan(meanMs * 1.05);
  });

  // A read asks only as many copies as it needs, so it waits for the slowest of those it asked.
  it.each([
    ["one", 1],
    ["quorum", 1 + 1 / 2],
    ["all", 1 / 3 + 1 / 2 + 1],
  ] as const)("answer a read once %s of three copies answered", (read, meanMs) => {
    const result = run({ read, writeShare: 0, cores: 64, readTime: { kind: "exponential", meanMs: 1 } });
    expect(result.latency!.meanMs).toBeGreaterThan(meanMs * 0.95);
    expect(result.latency!.meanMs).toBeLessThan(meanMs * 1.05);
  });
});

describe("a NoSQL database's machines", () => {
  it("each do a third of the writes with one copy on three machines, and all of them with three copies", () => {
    // 600 writes a second of 1 ms on one core: 20% busy when shared out, 60% when every machine has each one.
    const options = { rate: 600, writeShare: 1, cores: 1 };
    for (const [copies, busy] of [
      [1, 0.2],
      [3, 0.6],
    ] as const) {
      const { store } = run({ ...options, copies });
      expect(store.shards).toHaveLength(3);
      for (const machine of store.shards!) {
        expect(machine.utilization).toBeGreaterThan(busy - 0.03);
        expect(machine.utilization).toBeLessThan(busy + 0.03);
      }
    }
  });

  it("carry more when there are more of them", () => {
    // One copy of each item, 10 ms a write: three machines answer 300 a second at most, twelve 1,200.
    const options = { rate: 800, writeShare: 1, copies: 1, cores: 1, maxConnections: 50 };
    const slow = { kind: "constant", ms: 10 };
    expect(run({ ...options, writeTime: slow, machines: 3 }).errorRate).toBeGreaterThan(0.5);
    expect(run({ ...options, writeTime: slow, machines: 12 }).errorRate).toBeLessThan(0.01);
  });

  it("refuse what they cannot take in, and a read left with too few copies to ask fails once", () => {
    // Three machines with one core and room for two finish 1,000 a second each, so 3,000 in all; quorum
    // reads need two answers each, which leaves at most 1,500 reads a second of the 3,000 sent.
    const { errorRate, requests, store } = run({
      rate: 3000,
      writeShare: 0,
      cores: 1,
      maxConnections: 2,
    });
    expect(errorRate).toBeGreaterThan(0.5);
    expect(store.completed! + store.rejected!).toBeCloseTo(3000 * 40, -4);
    expect(requests.completed + requests.rejected).toBeCloseTo(3000 * 40, -4);
  });

  it("do not help one very popular item, which stays on its copies", () => {
    // Every request is for the same item: its three copies answer 300 reads a second however many machines.
    const hot = {
      rate: 600,
      writeShare: 0,
      dataItems: 1,
      cores: 1,
      maxConnections: 50,
      read: "one",
    } as const;
    const { throughputPerSecond } = run({ ...hot, machines: 12, readTime: { kind: "constant", ms: 10 } });
    expect(throughputPerSecond).toBeGreaterThan(285);
    expect(throughputPerSecond).toBeLessThan(310);
  });
});

describe("a NoSQL database with a machine down", () => {
  it("answers everything when more than half the copies are enough", () => {
    const { errorRate, store } = run({}, outage);
    expect(errorRate).toBeLessThan(0.0005);
    expect(store.lost).toBeLessThan(5);
  });

  it("fails every write that needs all copies, for as long as it is down", () => {
    // Half of the requests are writes, and it is down for half of the run.
    const { errorRate } = run({ write: "all", read: "one" }, outage);
    expect(errorRate).toBeGreaterThan(0.23);
    expect(errorRate).toBeLessThan(0.27);
  });

  it("fails what only that machine holds when there is one copy", () => {
    // A third of the items, for half of the run.
    const { errorRate } = run({ copies: 1 }, outage);
    expect(errorRate).toBeGreaterThan(1 / 6 - 0.03);
    expect(errorRate).toBeLessThan(1 / 6 + 0.03);
  });
});

describe("a NoSQL database's stale reads", () => {
  /** A few busy items, written as often as read, with writes that take very different times on each copy. */
  const busy = {
    rate: 1000,
    dataItems: 20,
    cores: 16,
    writeTime: { kind: "exponential", meanMs: 10 },
  };

  it("never happen when reads and writes together ask more copies than there are", () => {
    for (const [read, write] of [
      ["quorum", "quorum"],
      ["one", "all"],
      ["all", "one"],
    ] as const) {
      expect(run({ ...busy, read, write }).staleReadShare).toBe(0);
    }
    expect(run(busy, outage).staleReadShare).toBe(0);
  });

  it("happen when one copy is enough for both", () => {
    expect(run({ ...busy, read: "one", write: "one" }).staleReadShare).toBeGreaterThan(0.05);
  });

  it("happen after an outage until the machine has the writes it missed", () => {
    // Items are written about once in ten seconds, so without catching up the machine would stay out of date.
    const options = { rate: 600, read: "one", write: "one" } as const;
    const steady = run(options).staleReadShare;
    const after = run(options, [{ node: "store", atSeconds: 5, durationSeconds: 20 }], 30.5);
    const later = run(options, [{ node: "store", atSeconds: 5, durationSeconds: 20 }], 60);
    expect(steady).toBeLessThan(0.005);
    expect(after.staleReadShare).toBeGreaterThan(steady);
    // It applies up to 3,000 missed writes of 1 ms one after another, so within seconds reads are up to date again.
    expect(later.staleReadShare).toBeLessThan(0.01);
  });
});

describe("a NoSQL database, otherwise", () => {
  it("can be read through a cache, which takes a popular item's reads off it", () => {
    const design = storeDesign({ dataItems: 10, writeShare: 0 });
    const cached = parseDesign({
      ...design,
      nodes: [
        ...design.nodes,
        {
          id: "cache",
          type: "cache",
          capacityItems: 100,
          maxConnections: 1000,
          lookupTime: { kind: "constant", ms: 0.01 },
        },
      ],
      edges: [...design.edges, { from: "api", to: "cache" }],
    });
    if (!cached.ok) throw new Error(cached.errors.join("\n"));
    const result = runDesign(cached.design, { durationSeconds: 10, seed: 7 });
    expect(result.errorRate).toBe(0);
    expect(result.nodes.find((node) => node.id === "store")!.completed).toBeLessThan(30);
  });

  it("costs its machines", () => {
    const store = storeDesign({ machines: 6, cores: 2 }).nodes.find((node) => node.id === "store")!;
    expect(nodeCost(store).monthly).toBe(6 * 2 * 60);
  });

  it("shows each machine live, and one down or slowed when taken so", () => {
    const live = new LiveRun(storeDesign(), { seed: 7 });
    const store = () => live.metrics().nodes.find((node) => node.id === "store")!;
    live.advance(seconds(5));
    expect(store().shardUtilization).toHaveLength(3);
    expect(store().down).toBe(false);
    live.setOutage("store", true);
    live.advance(seconds(6));
    expect(store().down).toBe(true);
    expect(store().shardUtilization![0]).toBe(0);
    expect(live.metrics().errorRate).toBe(0);
    live.setOutage("store", false);
    live.setSlowerBy("store", 10);
    live.advance(seconds(1));
    expect(store().down).toBe(false);
    expect(store().slowerBy).toBe(10);
  });

  it("takes new consistency settings while running", () => {
    const live = new LiveRun(storeDesign({ writeShare: 1 }), { seed: 7 });
    live.setOutage("store", true);
    live.advance(seconds(6));
    expect(live.metrics().errorRate).toBe(0);
    expect(live.retune(storeDesign({ writeShare: 1, write: "all" }))).toBe(true);
    live.advance(seconds(6));
    expect(live.metrics().errorRate).toBe(1);
  });
});
