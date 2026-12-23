/** How a word of a concept's name is written where it is not simply lowercase. */
const SPELLINGS: Record<string, string> = {
  api: "API",
  b: "B",
  bloom: "Bloom",
  cap: "CAP",
  cdn: "CDN",
  cqrs: "CQRS",
  crdt: "CRDT",
  dns: "DNS",
  etl: "ETL",
  grpc: "gRPC",
  http: "HTTP",
  hyperloglog: "HyperLogLog",
  ids: "IDs",
  k: "K",
  littles: "Little's",
  llm: "LLM",
  lsm: "LSM",
  nosql: "NoSQL",
  oauth: "OAuth",
  olap: "OLAP",
  oltp: "OLTP",
  rpo: "RPO",
  rto: "RTO",
  slo: "SLO",
  ttl: "TTL",
  websockets: "WebSockets",
};

/** A concept's id, such as `cdn` or `lsm-trees`, as people write it. */
export const conceptName = (id: string) =>
  id
    .split("-")
    .map((word) => SPELLINGS[word] ?? word)
    .join(" ");

/** Several concepts in one line; a line never starts with the dot between them. */
export const conceptList = (ids: readonly string[]) => ids.map(conceptName).join("\u00a0· ");
