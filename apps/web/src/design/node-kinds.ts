import type { Node } from "@sdi/schema";

/** How each kind of component is named and described across the interface. */
export const NODE_KIND: Record<Node["type"], { label: string; description: string }> = {
  clients: { label: "Clients", description: "Sends requests" },
  load_balancer: { label: "Load balancer", description: "Splits traffic" },
  server: { label: "Server", description: "Runs request handlers" },
  server_group: { label: "Server group", description: "Adds servers when busy" },
  function: { label: "Function", description: "Serverless, starts cold" },
  dns: { label: "DNS", description: "Sends users to a healthy region" },
  cache: { label: "Cache", description: "Fast memory for hot data" },
  database: { label: "Database", description: "Stores the data" },
  nosql_database: { label: "NoSQL database", description: "Copies on many machines" },
  search_index: { label: "Search index", description: "Finds items by their words" },
  queue: { label: "Queue", description: "Holds jobs for later" },
  stream: { label: "Stream", description: "An ordered log of events, in partitions" },
  worker: { label: "Worker", description: "Does queued jobs or reads a stream" },
  cdn: { label: "CDN", description: "Serves files near the users" },
  object_storage: { label: "Object storage", description: "Holds files and images" },
  external_service: { label: "External service", description: "Run by others, such as payments" },
  api_gateway: { label: "API gateway", description: "One entry point, with a rate limit" },
};
