import { type Design, parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { LiveRun } from "./live-run";
import { ms, seconds } from "./time";

function parse(nodes: object[], edges: [string, string][]): Design {
  const result = parseDesign({ schemaVersion: 2, nodes, edges: edges.map(([from, to]) => ({ from, to })) });
  if (!result.ok) throw new Error(result.errors.join("\n"));
  return result.design;
}

/** Ten requests a second, 40 ms away, through a load balancer to a server (2 ms) that reads from a database (1 ms). */
const shop = (clients: object = {}, api: object = {}) =>
  parse(
    [
      {
        id: "users",
        type: "clients",
        requestsPerSecond: 10,
        writeShare: 0,
        networkRoundTripMs: 40,
        ...clients,
      },
      { id: "lb", type: "load_balancer" },
      {
        id: "api",
        type: "server",
        cores: 1,
        queueCapacity: 10,
        serviceTime: { kind: "constant", ms: 2 },
        ...api,
      },
      {
        id: "db",
        type: "database",
        cores: 1,
        maxConnections: 10,
        readTime: { kind: "constant", ms: 1 },
        writeTime: { kind: "constant", ms: 1 },
      },
    ],
    [
      ["users", "lb"],
      ["lb", "api"],
      ["api", "db"],
    ],
  );

const traced = (design: Design, setup?: (live: LiveRun) => void) => {
  const live = new LiveRun(design, { seed: 1 });
  live.setTracesPerSecond(1000);
  setup?.(live);
  live.advance(seconds(5));
  return live.drainTraces();
};

describe("Traces", () => {
  it("record where a request spent its time, node by node", () => {
    const traces = traced(shop());
    expect(traces.length).toBeGreaterThan(30);
    const trace = traces[0]!;
    const at = (micros: number) => trace.sentAt + micros;
    expect(trace).toMatchObject({
      clients: "users",
      outcome: "ok",
      tries: 1,
      travel: ms(40),
      endedAt: at(ms(3)),
    });
    expect(trace.spans).toEqual([
      { node: "lb", depth: 0, arrivedAt: at(0), leftAt: at(0) },
      {
        node: "api",
        depth: 0,
        arrivedAt: at(0),
        startedAt: at(0),
        processedAt: at(ms(2)),
        leftAt: at(ms(3)),
      },
      {
        node: "db",
        depth: 1,
        arrivedAt: at(ms(2)),
        startedAt: at(ms(2)),
        processedAt: at(ms(3)),
        leftAt: at(ms(3)),
      },
    ]);
  });

  it("show the wait for a busy core", () => {
    // 400 requests a second on one core that needs 2 ms each: requests queue for it.
    const traces = traced(shop({ requestsPerSecond: 400 }));
    const waits = traces.map((trace) => {
      const api = trace.spans.find((span) => span.node === "api")!;
      return api.startedAt === undefined ? 0 : api.startedAt - api.arrivedAt;
    });
    expect(Math.max(...waits)).toBeGreaterThan(ms(2));
  });

  it("mark the node that refused a request, and a crash", () => {
    const traces = traced(shop(), (live) => live.setOutage("api", true));
    expect(traces.length).toBeGreaterThan(30);
    expect(traces.every((trace) => trace.outcome === "failed")).toBe(true);
    expect(traces[0]!.spans.at(-1)).toMatchObject({ node: "api", refused: true });
  });

  it("follow a request through its retries", () => {
    const live = new LiveRun(shop({ retries: 2, retryDelayMs: 100 }), { seed: 1 });
    live.setTracesPerSecond(1000);
    live.setOutage("api", true);
    live.advance(seconds(2));
    const trace = live.drainTraces()[0]!;
    expect(trace).toMatchObject({ outcome: "failed", tries: 3 });
    expect(trace.spans.filter((span) => span.node === "api")).toHaveLength(3);
    // Two waits of 100 ms between the tries.
    expect(trace.endedAt - trace.sentAt).toBe(ms(200));
  });

  it("end when the client gives up, and ignore what happens after", () => {
    const slow = { serviceTime: { kind: "constant", ms: 500 } };
    const live = new LiveRun(shop({ timeoutMs: 100, requestsPerSecond: 1 }, slow), { seed: 1 });
    live.setTracesPerSecond(1000);
    live.advance(seconds(5));
    const trace = live.drainTraces()[0]!;
    expect(trace.outcome).toBe("timedOut");
    // 100 ms of waiting, less the 40 ms round trip that also counts against the timeout.
    expect(trace.endedAt - trace.sentAt).toBe(ms(60));
    expect(trace.spans.find((span) => span.node === "api")!.processedAt).toBeUndefined();
  });

  it("show nothing of a try the client gave up on, though a NoSQL database is still working on it", () => {
    const design = parse(
      [
        {
          id: "users",
          type: "clients",
          requestsPerSecond: 1,
          writeShare: 0,
          timeoutMs: 100,
          retries: 1,
          retryDelayMs: 20,
        },
        {
          id: "api",
          type: "server",
          cores: 4,
          queueCapacity: 10,
          serviceTime: { kind: "constant", ms: 2 },
        },
        {
          id: "store",
          type: "nosql_database",
          machines: 1,
          copies: 1,
          cores: 4,
          maxConnections: 10,
          readTime: { kind: "constant", ms: 150 },
          writeTime: { kind: "constant", ms: 150 },
        },
      ],
      [
        ["users", "api"],
        ["api", "store"],
      ],
    );
    const trace = traced(design)[0]!;
    expect(trace).toMatchObject({ outcome: "timedOut", tries: 2 });
    // The first try's read ends 152 ms in, during the second try's, which itself never ends in time.
    const reads = trace.spans.filter((span) => span.node === "store");
    expect(reads).toHaveLength(2);
    expect(reads[1]!.processedAt).toBeUndefined();
  });

  it("change nothing about the results", () => {
    const plain = new LiveRun(shop(), { seed: 1 });
    const withTraces = new LiveRun(shop(), { seed: 1 });
    withTraces.setTracesPerSecond(5);
    plain.advance(seconds(10));
    withTraces.advance(seconds(10));
    expect(withTraces.metrics(5)).toEqual(plain.metrics(5));
  });
});
