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
