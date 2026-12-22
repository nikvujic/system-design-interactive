import type { Design, Node } from "@sdi/schema";

/**
 * Representative monthly prices, in US dollars. These are initial estimates in the range of public
 * cloud on-demand prices, not any provider's price list; they are meant to make trade-offs visible
 * (more servers versus bigger ones, a cache versus replicas), not to predict a bill. They live in one
 * place, with a version, so they can be revised and results can say which prices they used.
 */
export const PRICES = {
  version: "2026-12-initial-estimates",
  /** A general-purpose virtual machine: roughly $0.04 per core-hour. */
  serverPerCore: 30,
  /** A hosted DNS zone with a few health checks. */
  dns: 5,
  /** A managed database costs about twice a plain machine of the same size; replicas, shards and the machines of a NoSQL database or search index each cost the same as one database. */
  databasePerCore: 60,
  /** A managed cache: a small fixed price per node plus its memory. */
  cacheBase: 25,
  cachePerGb: 15,
  /** Items have no size yet, so a cache's memory is estimated at this size per item. */
  cacheItemKb: 10,
  /** A managed load balancer, at a flat price. */
  loadBalancer: 20,
  /** A managed message queue, at a flat price; real ones also charge per message, which is not modeled. */
  queue: 10,
  /** A CDN at a flat price; real ones charge mostly for data delivered, which is not modeled. */
  cdn: 20,
  /** A managed API gateway at a flat price; real ones charge per million requests, which is not modeled. */
  apiGateway: 25,
  /** Object storage at a flat price, about a terabyte stored; requests and data sent out are not modeled. */
  objectStorage: 25,
  /** A managed event stream, priced per partition; real ones also charge for data stored and sent. */
  streamPerPartition: 15,
  /** A serverless function: per million requests run, and per second an instance (about 1 GB) runs. */
  functionPerMillionRequests: 0.2,
  functionPerInstanceSecond: 0.0000166667,
  /** An instance of a function kept always warm, per month, whether it runs requests or not. */
  functionAlwaysWarm: 11,
} as const;

/** Seconds in an average month (365 days / 12), to turn a rate per second into a monthly bill. */
const SECONDS_PER_MONTH = 2_628_000;

export interface NodeCost {
  id: string;
  /** US dollars per month. */
  monthly: number;
  /** How the price is made up, in words, e.g. "4 cores × $30". */
  explanation: string;
}

export interface DesignCost {
  /** US dollars per month for the whole design. */
  monthly: number;
  nodes: NodeCost[];
  pricesVersion: string;
}

const dollars = (value: number) => `$${Number.isInteger(value) ? value : value.toFixed(2)}`;

/** What one component costs per month. Clients are the users, so they cost nothing. */
export function nodeCost(node: Node): NodeCost {
  const { id } = node;
  switch (node.type) {
    case "clients":
      return { id, monthly: 0, explanation: "the users; not part of the bill" };
    case "load_balancer":
      return { id, monthly: PRICES.loadBalancer, explanation: `flat ${dollars(PRICES.loadBalancer)}` };
    case "dns":
      return { id, monthly: PRICES.dns, explanation: `flat ${dollars(PRICES.dns)}, with health checks` };
    case "stream":
      return {
        id,
        monthly: node.partitions * PRICES.streamPerPartition,
        explanation: `${node.partitions} partitions × ${dollars(PRICES.streamPerPartition)}`,
      };
    case "queue":
      return { id, monthly: PRICES.queue, explanation: `flat ${dollars(PRICES.queue)}` };
    case "api_gateway":
      return { id, monthly: PRICES.apiGateway, explanation: `flat ${dollars(PRICES.apiGateway)}` };
    case "cdn":
      return {
        id,
        monthly: PRICES.cdn,
        explanation: `flat ${dollars(PRICES.cdn)}`,
      };
    case "object_storage":
      return {
        id,
        monthly: PRICES.objectStorage,
        explanation: `flat ${dollars(PRICES.objectStorage)}, 1 TB`,
      };
    case "external_service":
      return { id, monthly: 0, explanation: "billed per call by its provider; not modeled" };
    case "function":
      return {
        id,
        monthly: node.alwaysWarm * PRICES.functionAlwaysWarm,
        explanation:
          node.alwaysWarm > 0
            ? `${node.alwaysWarm} always warm × ${dollars(PRICES.functionAlwaysWarm)}, plus each request and second of run time`
            : "billed per request and per second of run time",
      };
    case "server_group":
      return {
        id,
        monthly: node.minServers * node.cores * PRICES.serverPerCore,
        explanation: `at least ${node.minServers} × ${node.cores} cores × ${dollars(PRICES.serverPerCore)}`,
      };
    case "worker":
      if (node.runEverySeconds > 0) {
        return {
          id,
          monthly: 0,
          explanation: `${node.cores} cores × ${dollars(PRICES.serverPerCore)}, only for the time it runs`,
        };
      }
      return {
        id,
        monthly: node.cores * PRICES.serverPerCore,
        explanation: `${node.cores} cores × ${dollars(PRICES.serverPerCore)}`,
      };
    case "server":
      return {
        id,
        monthly: node.cores * PRICES.serverPerCore,
        explanation: `${node.cores} cores × ${dollars(PRICES.serverPerCore)}`,
      };
    case "database": {
      const perCopy = `${node.cores} cores × ${dollars(PRICES.databasePerCore)}`;
      if (node.shards > 1) {
        return {
          id,
          monthly: node.shards * node.cores * PRICES.databasePerCore,
          explanation: `${node.shards} shards × ${perCopy}`,
        };
      }
      const copies = 1 + node.readReplicas;
      const replicas = `${node.readReplicas} replica${node.readReplicas === 1 ? "" : "s"}`;
      return {
        id,
        monthly: copies * node.cores * PRICES.databasePerCore,
        explanation: node.readReplicas > 0 ? `(primary + ${replicas}) × ${perCopy}` : perCopy,
      };
    }
    case "nosql_database":
      return {
        id,
        monthly: node.machines * node.cores * PRICES.databasePerCore,
        explanation: `${node.machines} machines × ${node.cores} cores × ${dollars(PRICES.databasePerCore)}`,
      };
    case "search_index":
      return {
        id,
        monthly: node.shards * node.copies * node.cores * PRICES.databasePerCore,
        explanation: `${node.shards} shards × ${node.copies} ${node.copies === 1 ? "copy" : "copies"} × ${node.cores} cores × ${dollars(PRICES.databasePerCore)}`,
      };
    case "cache": {
      const gb = (node.capacityItems * PRICES.cacheItemKb) / 1_000_000;
      const size = gb.toLocaleString("en-US", { maximumFractionDigits: 2 });
      return {
        id,
        monthly: PRICES.cacheBase + gb * PRICES.cachePerGb,
        explanation: `${dollars(PRICES.cacheBase)} + ${size} GB × ${dollars(PRICES.cachePerGb)} (about ${PRICES.cacheItemKb} KB per item)`,
      };
    }
  }
}

/** What a design costs per month, in total and per component. */
export function designCost(design: Pick<Design, "nodes">): DesignCost {
  const nodes = design.nodes.map(nodeCost);
  return {
    monthly: nodes.reduce((sum, node) => sum + node.monthly, 0),
    nodes,
    pricesVersion: PRICES.version,
  };
}

/** A monthly price for display, such as "$1,250/month" or "$27.50/month". */
export function formatMonthly(monthly: number): string {
  const digits = Number.isInteger(monthly) || monthly >= 100 ? 0 : 2;
  const amount = monthly.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `$${amount}/month`;
}

/**
 * What a design costs per month at what one run used: like `designCost`, except that a server group is
 * priced at the servers it paid for on average during the run rather than at its fewest, a serverless
 * function at the requests it ran and the instances busy on average, and a worker on a schedule at the cores
 * it paid for on average, all kept up for a month.
 */
export function runCost(
  design: Design,
  run: {
    nodes: readonly {
      id: string;
      servers?: { average: number };
      invocationsPerSecond?: number;
      busyInstances?: number;
      paidCores?: number;
    }[];
  },
): number {
  let monthly = designCost(design).monthly;
  for (const node of design.nodes) {
    const result = run.nodes.find((r) => r.id === node.id);
    if (node.type === "server_group") {
      const average = result?.servers?.average ?? node.minServers;
      monthly += (average - node.minServers) * node.cores * PRICES.serverPerCore;
    } else if (node.type === "worker") {
      if (node.runEverySeconds > 0) monthly += (result?.paidCores ?? 0) * PRICES.serverPerCore;
    } else if (node.type === "function") {
      const requests = (result?.invocationsPerSecond ?? 0) * SECONDS_PER_MONTH;
      const busy = result?.busyInstances ?? 0;
      monthly +=
        (requests / 1_000_000) * PRICES.functionPerMillionRequests +
        busy * SECONDS_PER_MONTH * PRICES.functionPerInstanceSecond;
    }
  }
  return monthly;
}
