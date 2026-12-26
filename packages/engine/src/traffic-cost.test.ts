import type { Design } from "@sdi/schema";
import { describe, expect, it } from "vitest";
import { trafficCharges } from "./traffic-cost";

type Kind = Design["nodes"][number]["type"];

/** Connections between nodes named after their kind, each carrying this many requests a second. */
function traffic(...edges: [from: Kind, to: Kind, perSecond: number, rejected?: number][]) {
  const kinds = [...new Set(edges.flatMap((edge) => edge.slice(0, 2) as [Kind, Kind]))];
  return {
    design: { nodes: kinds.map((type) => ({ id: type, type })) },
    edges: edges.map(([from, to, requestsPerSecond, rejectedPerSecond = 0]) => ({
      from,
      to,
      requestsPerSecond,
      rejectedPerSecond,
    })),
  };
}

const charges = (kb: number, ...edges: Parameters<typeof traffic>) => {
  const { design, edges: loads } = traffic(...edges);
  return Object.fromEntries(trafficCharges(design, loads, kb).map((c) => [c.kind, c.monthly]));
};

describe("trafficCharges", () => {
  it("prices data sent to users in steps that get cheaper", () => {
    // A month has 2,628,000 seconds, so 1,000 a second × 20 KB is 52,560 GB:
    // 10,000 × $0.09 + 40,000 × $0.085 + 2,560 × $0.07 = $4,479.20.
    expect(charges(20, ["clients", "server", 1000]).dataOut).toBeCloseTo(4479.2, 2);
  });

  it("does not charge for the data of refused requests", () => {
    // 100 a second × 20 KB is 5,256 GB a month, at $0.09.
    expect(charges(20, ["clients", "server", 150, 50]).dataOut).toBeCloseTo(473.04, 2);
  });

  it("charges what a CDN sends at the CDN's price, with a fee per request", () => {
    // 5,256 GB × $0.085, and 262.8 million requests × $1.
    const result = charges(20, ["clients", "cdn", 100], ["cdn", "server", 10]);
    expect(result.cdn).toBeCloseTo(446.76 + 262.8, 2);
    expect(result.dataOut).toBeUndefined();
  });

  it("follows users through DNS to what answers them", () => {
    const result = charges(20, ["clients", "dns", 100], ["dns", "server", 100]);
    expect(result.dataOut).toBeCloseTo(473.04, 2);
  });

  it("charges load balancers by data, and gateways, queues and object storage by requests", () => {
    // 262.8 million requests a month.
    const result = charges(
      20,
      ["clients", "api_gateway", 100],
      ["api_gateway", "load_balancer", 100],
      ["load_balancer", "server", 100],
      ["server", "queue", 100],
      ["server", "object_storage", 100],
    );
    expect(result.apiGateway).toBeCloseTo(262.8, 2);
    expect(result.loadBalancer).toBeCloseTo(5256 * 0.008, 2);
    // A job is put in, taken out and removed.
    expect(result.queue).toBeCloseTo(262.8 * 3 * 0.4, 2);
    expect(result.objectStorage).toBeCloseTo(262.8 * 0.4, 2);
  });

  it("charges nothing without traffic", () => {
    expect(charges(20, ["clients", "server", 0])).toEqual({});
  });
});
