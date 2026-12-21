import { describe, expect, it } from "vitest";
import { twoServers } from "../examples";
import { quickSetting } from "./QuickActions";

describe("quickSetting", () => {
  it("steps a server's cores one at a time", () => {
    const server = twoServers.nodes.find((node) => node.type === "server")!;
    expect(quickSetting(server)).toMatchObject({
      field: "cores",
      value: 4,
      label: "4 cores",
      down: 3,
      up: 5,
    });
  });

  it("halves and doubles a cache's capacity", () => {
    const cache = {
      id: "cache",
      type: "cache",
      capacityItems: 10_000,
      maxConnections: 10_000,
      lookupTime: { kind: "constant", ms: 0.01 },
      ttlSeconds: 0,
      onMiss: "every_request_fetches",
      location: "none",
    } as const;
    expect(quickSetting(cache)).toMatchObject({ label: "10,000 items", down: 5_000, up: 20_000 });
  });

  it("never steps a cache below one item", () => {
    const cache = {
      id: "cache",
      type: "cache",
      capacityItems: 1,
      maxConnections: 10,
      lookupTime: { kind: "constant", ms: 0.01 },
      ttlSeconds: 0,
      onMiss: "every_request_fetches",
      location: "none",
    } as const;
    expect(quickSetting(cache)).toMatchObject({ value: 1, down: 1, up: 2 });
  });

  it("offers no step for load balancers", () => {
    expect(
      quickSetting({
        id: "lb",
        type: "load_balancer",
        algorithm: "round_robin",
        healthCheckIntervalMs: 0,
        unhealthyAfter: 2,
        ejectAfterErrors: 0,
        ejectForSeconds: 10,
        location: "none",
        dnsWeight: 1,
      }),
    ).toBeUndefined();
  });
});
