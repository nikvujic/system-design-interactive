import type { Design, Node } from "@sdi/schema";

/** The settings of each kind of node that a running simulation can take without starting over. */
const TUNABLE: Record<Node["type"], readonly string[]> = {
  clients: [
    "requestsPerSecond",
    "writeShare",
    "searchShare",
    "retries",
    "retryDelayMs",
    "retryBackoff",
    "networkRoundTripMs",
    "timeoutMs",
    "lateShare",
    "lateBySeconds",
  ],
  load_balancer: [
    "healthCheckIntervalMs",
    "unhealthyAfter",
    "ejectAfterErrors",
    "ejectForSeconds",
    "dnsWeight",
  ],
  dns: ["healthCheckIntervalMs", "unhealthyAfter", "ttlSeconds"],
  server: ["cores", "queueCapacity", "maxInProgress", "serviceTime", "dnsWeight", "zone"],
  server_group: [
    "cores",
    "queueCapacity",
    "serviceTime",
    "minServers",
    "maxServers",
    "targetUtilization",
    "bootSeconds",
    "dnsWeight",
  ],
  function: ["serviceTime", "maxConcurrency", "coldStartMs", "keepWarmSeconds", "alwaysWarm"],
  database: ["cores", "maxConnections", "readTime", "writeTime", "searchTime"],
  search_index: ["cores", "maxConnections", "searchTime", "indexTime"],
  nosql_database: ["cores", "maxConnections", "readTime", "writeTime", "readConsistency", "writeConsistency"],
  cache: ["capacityItems", "maxConnections", "lookupTime", "ttlSeconds", "onMiss"],
  queue: ["maxDepth", "retries", "retryDelayMs"],
  stream: [],
  worker: ["cores", "serviceTime", "waitForLateSeconds"],
  cdn: ["edgeRoundTripMs", "cacheableShare", "capacityItems", "ttlSeconds"],
  object_storage: ["responseTime"],
  api_gateway: ["rateLimitPerSecond", "burst", "overheadMs", "dnsWeight"],
  external_service: [
    "responseTime",
    "rateLimitPerSecond",
    "failureShare",
    "timeoutMs",
    "onFailure",
    "breakerFailures",
    "breakerOpenMs",
  ],
};

/**
 * A key for what a running simulation cannot change: the nodes, their connections and the settings
 * that decide how the simulation is built (such as read replicas, shards or the number of data
 * items). Two designs with the same key differ only in settings `LiveRun.retune` can apply.
 */
export function structureKey(design: Design): string {
  return JSON.stringify({
    nodes: design.nodes.map((node) => {
      const kept: Record<string, unknown> = {};
      for (const [field, value] of Object.entries(node)) {
        if (field !== "position" && !TUNABLE[node.type].includes(field)) kept[field] = value;
      }
      return kept;
    }),
    edges: design.edges,
  });
}
