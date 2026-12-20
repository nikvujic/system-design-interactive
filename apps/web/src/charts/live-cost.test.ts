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
});
