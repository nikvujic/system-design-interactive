import type { LiveMetrics } from "@sdi/engine";
import { parseDesign } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { liveCost } from "./MetricTiles";

const parsed = parseDesign({
  schemaVersion: 2,
  nodes: [
    { id: "users", type: "clients", requestsPerSecond: 100, writeShare: 0 },
    {
      id: "web",
      type: "server_group",
      cores: 4,
      queueCapacity: 100,
      serviceTime: { kind: "constant", ms: 10 },
      minServers: 2,
      maxServers: 10,
    },
  ],
  edges: [{ from: "users", to: "web" }],
});
if (!parsed.ok) throw new Error(parsed.errors.join("\n"));
const design = parsed.design;

describe("liveCost", () => {
  it("counts a server group's fewest servers before a run, and the ones it pays for during one", () => {
    // Each server: 4 cores at $30.
    expect(liveCost(design, undefined)).toBe(240);
    const metrics = {
      nodes: [{ id: "web", type: "server_group", serversRunning: 3, serversStarting: 2 }],
    } as unknown as LiveMetrics;
    expect(liveCost(design, metrics)).toBe(600);
  });

  it("prices a worker on a schedule at the cores it paid for, and one that is always on at all of them", () => {
    const withWorker = (runEverySeconds: number) => {
      const result = parseDesign({
        schemaVersion: 2,
        nodes: [
          { id: "users", type: "clients", requestsPerSecond: 10, writeShare: 0 },
          {
            id: "api",
            type: "server",
            cores: 1,
            queueCapacity: 10,
            serviceTime: { kind: "constant", ms: 1 },
          },
          { id: "jobs", type: "queue", maxDepth: 1000 },
          { id: "w", type: "worker", cores: 4, serviceTime: { kind: "constant", ms: 10 }, runEverySeconds },
        ],
        edges: [
          { from: "users", to: "api" },
          { from: "api", to: "jobs" },
          { from: "jobs", to: "w" },
        ],
      });
      if (!result.ok) throw new Error(result.errors.join("\n"));
      return result.design;
    };
    const metrics = { nodes: [{ id: "w", type: "worker", paidCores: 0.5 }] } as unknown as LiveMetrics;
    // $30 for the server and $10 for the queue, and $30 per core of the worker.
    expect(liveCost(withWorker(60), metrics)).toBe(55);
    expect(liveCost(withWorker(0), undefined)).toBe(160);
  });

  it("prices a function at the requests and busy instances of the moment", () => {
    const withFunction = parseDesign({
      schemaVersion: 2,
      nodes: [
        { id: "users", type: "clients", requestsPerSecond: 100, writeShare: 0 },
        { id: "fn", type: "function", serviceTime: { kind: "constant", ms: 10 }, maxConcurrency: 100 },
      ],
      edges: [{ from: "users", to: "fn" }],
    });
    if (!withFunction.ok) throw new Error(withFunction.errors.join("\n"));
    expect(liveCost(withFunction.design, undefined)).toBe(0);
    // 100 requests a second and one instance busy on average (1% of 100): about $52.56 and $43.80 a month.
    const metrics = {
      nodes: [{ id: "fn", type: "function", completedPerSecond: 100, utilization: 0.01, instancesBusy: 1 }],
    } as unknown as LiveMetrics;
    expect(liveCost(withFunction.design, metrics)).toBeCloseTo(96.36, 0);
  });
});
