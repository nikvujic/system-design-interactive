import { clients, edge, loadBalancer, server } from "./parts";

export const design = (nodes: object[], edges: object[]) => ({ schemaVersion: 2, nodes, edges });

/** Behind a load balancer: clients -> lb -> each server. */
export const balanced = (rate: number, servers: object[], algorithm?: "round_robin" | "least_connections") =>
  design(
    [clients(rate), loadBalancer(algorithm), ...servers],
    [edge("users", "lb"), ...servers.map((s) => edge("lb", (s as { id: string }).id))],
  );

export const single = (rate: number, cores: number) =>
  design([clients(rate), server("api", cores)], [edge("users", "api")]);

/** A cache with room for this many items. */
export const cache = (capacityItems: number) => ({
  id: "cache",
  type: "cache" as const,
  capacityItems,
  maxConnections: 10_000,
  lookupTime: { kind: "constant" as const, ms: 0.01 },
});

/** Users -> one server -> a NoSQL database, with these settings, and optionally a cache in front of it. */
export const keyValueShop = (users: object, store: object, cacheItems?: number) =>
  design(
    [
      { ...clients(2000), dataItems: 10_000, ...users },
      { ...server("api", 8), queueCapacity: 500, serviceTime: { kind: "constant" as const, ms: 0.5 } },
      {
        id: "store",
        type: "nosql_database" as const,
        machines: 4,
        copies: 1,
        cores: 2,
        maxConnections: 200,
        readConsistency: "quorum" as const,
        writeConsistency: "quorum" as const,
        readTime: { kind: "lognormal" as const, medianMs: 1, p99Ms: 5 },
        writeTime: { kind: "lognormal" as const, medianMs: 1, p99Ms: 5 },
        ...store,
      },
      ...(cacheItems === undefined ? [] : [cache(cacheItems)]),
    ],
    [edge("users", "api"), edge("api", "store"), ...(cacheItems === undefined ? [] : [edge("api", "cache")])],
  );
