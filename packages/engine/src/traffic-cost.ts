import type { Design, Node } from "@sdi/schema";
import { SECONDS_PER_MONTH } from "./cost";
import type { LiveEdgeMetrics } from "./live-run";

/** A price per GB that falls with the amount: each step covers this many GB at this price. */
type Steps = readonly { gb: number; perGb: number }[];

/**
 * What traffic costs on top of the machines, in US dollars. Like `PRICES`, these are initial estimates
 * in the range of public cloud prices, not any provider's price list.
 */
export const TRAFFIC_PRICES = {
  /** Data sent from the cloud to the internet. Data coming in is usually free. */
  dataOut: [
    { gb: 10_000, perGb: 0.09 },
    { gb: 40_000, perGb: 0.085 },
    { gb: 100_000, perGb: 0.07 },
    { gb: Number.POSITIVE_INFINITY, perGb: 0.05 },
  ] satisfies Steps,
  /** Data sent to users by a CDN; what the CDN fetches from the same cloud is usually free. */
  cdnDataOut: [
    { gb: 10_000, perGb: 0.085 },
    { gb: 40_000, perGb: 0.08 },
    { gb: 100_000, perGb: 0.06 },
    { gb: Number.POSITIVE_INFINITY, perGb: 0.04 },
  ] satisfies Steps,
  cdnPerMillionRequests: 1,
  loadBalancerPerGb: 0.008,
  apiGatewayPerMillionRequests: 1,
  /** A job takes three requests: one to put it in, one to take it out and one to remove it. */
  queuePerMillionRequests: 0.4,
  queueRequestsPerJob: 3,
  objectStoragePerMillionReads: 0.4,
} as const;

export interface TrafficCharge {
  kind: "dataOut" | "cdn" | "loadBalancer" | "apiGateway" | "queue" | "objectStorage";
  /** US dollars per month. */
  monthly: number;
  /** How the charge is made up, in words, e.g. "5,256 GB sent to users". */
  explanation: string;
}

function steppedPrice(gb: number, steps: Steps): number {
  let left = gb;
  let total = 0;
  for (const step of steps) {
    const amount = Math.min(left, step.gb);
    total += amount * step.perGb;
    left -= amount;
  }
  return total;
}

const rounded = (value: number) =>
  value.toLocaleString("en-US", { maximumFractionDigits: value < 10 ? 1 : 0 });

/**
 * What a month of the given traffic would add to the price of the machines: data sent to users and fees per
 * request or per GB, largest first. `edges` is the traffic measured on each connection, taken to go on day
 * and night, and `answerKb` the average size of an answer. It is an estimate beside `designCost`, never
 * part of it, so a design's price for a target does not depend on an assumed size.
 */
export function trafficCharges(
  design: { nodes: readonly Pick<Node, "id" | "type">[] },
  edges: readonly LiveEdgeMetrics[],
  answerKb: number,
): TrafficCharge[] {
  const typeOf = new Map<string, Design["nodes"][number]["type"]>(design.nodes.map((n) => [n.id, n.type]));
  /** Millions of requests a month over the connections that match, without refused ones if `answered`. */
  const millions = (matches: (from: Node["type"], to: Node["type"]) => boolean, answered: boolean) => {
    let perSecond = 0;
    for (const edge of edges) {
      const from = typeOf.get(edge.from);
      const to = typeOf.get(edge.to);
      if (!from || !to || !matches(from, to)) continue;
      perSecond += edge.requestsPerSecond - (answered ? edge.rejectedPerSecond : 0);
    }
    return (Math.max(perSecond, 0) * SECONDS_PER_MONTH) / 1_000_000;
  };
  // A million answers of 1 KB are 1 GB.
  const gigabytes = (answers: number) => answers * answerKb;
  const fromUsers = (from: Node["type"], to: Node["type"]) =>
    (from === "clients" || from === "dns") && to !== "dns";

  const direct = gigabytes(millions((from, to) => fromUsers(from, to) && to !== "cdn", true));
  const cdnGb = gigabytes(millions((_, to) => to === "cdn", true));
  const cdnRequests = millions((_, to) => to === "cdn", false);
  const balanced = gigabytes(millions((_, to) => to === "load_balancer", true));
  const gateway = millions((_, to) => to === "api_gateway", false);
  const jobs = millions((_, to) => to === "queue", false);
  const reads = millions((_, to) => to === "object_storage", false);

  const charges: TrafficCharge[] = [
    {
      kind: "dataOut",
      monthly: steppedPrice(direct, TRAFFIC_PRICES.dataOut),
      explanation: `${rounded(direct)} GB sent to users`,
    },
    {
      kind: "cdn",
      monthly:
        steppedPrice(cdnGb, TRAFFIC_PRICES.cdnDataOut) + cdnRequests * TRAFFIC_PRICES.cdnPerMillionRequests,
      explanation: `${rounded(cdnGb)} GB and ${rounded(cdnRequests)} million requests through the CDN`,
    },
    {
      kind: "loadBalancer",
      monthly: balanced * TRAFFIC_PRICES.loadBalancerPerGb,
      explanation: `${rounded(balanced)} GB through load balancers`,
    },
    {
      kind: "apiGateway",
      monthly: gateway * TRAFFIC_PRICES.apiGatewayPerMillionRequests,
      explanation: `${rounded(gateway)} million requests through the gateway`,
    },
    {
      kind: "queue",
      monthly: jobs * TRAFFIC_PRICES.queueRequestsPerJob * TRAFFIC_PRICES.queuePerMillionRequests,
      explanation: `${rounded(jobs)} million jobs, ${TRAFFIC_PRICES.queueRequestsPerJob} requests each`,
    },
    {
      kind: "objectStorage",
      monthly: reads * TRAFFIC_PRICES.objectStoragePerMillionReads,
      explanation: `${rounded(reads)} million reads from object storage`,
    },
  ];
  return charges.filter((charge) => charge.monthly > 0).sort((a, b) => b.monthly - a.monthly);
}
