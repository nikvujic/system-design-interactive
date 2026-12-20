/**
 * Building blocks the problem files share, so each problem reads as its story and its numbers. The
 * settings are initial estimates for a small web service, the same as new nodes in the editor.
 */

export const clients = (requestsPerSecond: number) => ({
  id: "users",
  type: "clients" as const,
  requestsPerSecond,
  dataItems: 100_000,
  popularitySkew: 1,
  writeShare: 0.1,
});

export const server = (id: string, cores: number) => ({
  id,
  type: "server" as const,
  cores,
  queueCapacity: 100,
  serviceTime: { kind: "lognormal" as const, medianMs: 2, p99Ms: 8 },
});

export const loadBalancer = (algorithm: "round_robin" | "least_connections" = "round_robin") => ({
  id: "lb",
  type: "load_balancer" as const,
  algorithm,
  healthCheckIntervalMs: 0,
  unhealthyAfter: 2,
});

export const database = (cores: number, readReplicas = 0) => ({
  id: "db",
  type: "database" as const,
  cores,
  maxConnections: 100,
  readReplicas,
  readTime: { kind: "lognormal" as const, medianMs: 0.5, p99Ms: 2.5 },
  writeTime: { kind: "lognormal" as const, medianMs: 2, p99Ms: 6 },
});

export const edge = (from: string, to: string) => ({ from, to });

/** A steady run of a minute, with the first 10 seconds left out while the system fills up. */
export const steady = (name: string, requestsPerSecond?: number) => ({
  name,
  durationSeconds: 60,
  warmupSeconds: 10,
  events: requestsPerSecond === undefined ? [] : [{ atSeconds: 0, requestsPerSecond }],
});

/**
 * Steady traffic with one peak: `base` requests per second, then `peakRate` for `peakSeconds` starting
 * half a minute in, then `base` again. A minute in all, unless a queue needs longer to drain: jobs
 * still waiting at the end have not shown their longest wait yet.
 */
export const peak = (
  name: string,
  peakRate: number,
  peakSeconds: number,
  base = 1200,
  durationSeconds = 60,
) => ({
  name,
  durationSeconds,
  warmupSeconds: 10,
  events: [
    { atSeconds: 0, requestsPerSecond: base },
    { atSeconds: 30, requestsPerSecond: peakRate },
    { atSeconds: 30 + peakSeconds, requestsPerSecond: base },
  ],
});

/** A design with one more node that nothing is connected to yet, as right after adding it. */
export const withUnconnected = <D extends { nodes: object[] }>(design: D, node: object): D => ({
  ...design,
  nodes: [...design.nodes, node],
});
