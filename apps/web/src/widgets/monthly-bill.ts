import { PRICES, trafficCharges } from "@sdi/engine";

/** What a request takes in this shop, and how busy its machines may be. Initial estimates. */
export const REQUEST_MS = 2.4;
export const SERVER_CORES = 4;
export const CDN_HIT_RATE = 0.9;
const QUERY_MS = 2;
/** The share of requests that a cache cannot answer and that reach the database. */
const QUERY_SHARE = 0.1;
const BUSY_LIMIT = 0.6;
const SECONDS_PER_MONTH = 2_628_000;

export interface BillLine {
  label: string;
  monthly: number;
}

export interface Bill {
  lines: BillLine[];
  total: number;
  perMillionRequests: number;
}

/** What a shop pays a month for traffic that goes on day and night, with machines to match. */
export function monthlyBill(requestsPerSecond: number, answerKb: number, cdn: boolean): Bill {
  const atOrigin = cdn ? requestsPerSecond * (1 - CDN_HIT_RATE) : requestsPerSecond;
  const coresFor = (perSecond: number, ms: number) => (perSecond * ms) / 1000 / BUSY_LIMIT;
  const servers = Math.max(2, Math.ceil(coresFor(atOrigin, REQUEST_MS) / SERVER_CORES));
  const databaseCores = Math.max(2, Math.ceil(coresFor(atOrigin * QUERY_SHARE, QUERY_MS)));

  const passed = (from: string, to: string, perSecond: number) => ({
    from,
    to,
    requestsPerSecond: perSecond,
    rejectedPerSecond: 0,
  });
  const charges = trafficCharges(
    {
      nodes: [
        { id: "users", type: "clients" },
        { id: "cdn", type: "cdn" },
        { id: "lb", type: "load_balancer" },
      ],
    },
    cdn
      ? [passed("users", "cdn", requestsPerSecond), passed("cdn", "lb", atOrigin)]
      : [passed("users", "lb", requestsPerSecond)],
    answerKb,
  );
  const charge = (kind: string) => charges.find((c) => c.kind === kind)?.monthly ?? 0;

  const lines = [
    {
      label: `Servers (${servers.toLocaleString("en-US")})`,
      monthly: servers * SERVER_CORES * PRICES.serverPerCore,
    },
    { label: "Database and replica", monthly: 2 * databaseCores * PRICES.databasePerCore },
    { label: "Load balancer", monthly: PRICES.loadBalancer + charge("loadBalancer") },
    cdn
      ? { label: "CDN, with data to users", monthly: PRICES.cdn + charge("cdn") }
      : { label: "Data to users", monthly: charge("dataOut") },
  ];
  const total = lines.reduce((sum, line) => sum + line.monthly, 0);
  return {
    lines,
    total,
    perMillionRequests: total / ((requestsPerSecond * SECONDS_PER_MONTH) / 1_000_000),
  };
}
