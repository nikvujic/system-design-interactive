import type { Node } from "@sdi/schema";

/**
 * The load of one node, as both finished runs (`NodeResult`) and live metrics describe it: how busy
 * its cores were and how many requests it turned away (a count or a rate; only the ranking matters).
 */
export interface NodeLoad {
  id: string;
  type?: Node["type"];
  utilization?: number;
  rejected?: number;
  /** An external service's calls that failed or took longer than their callers wait. */
  failed?: number;
  /** A server's requests lost to a crash. */
  lost?: number;
  /** Set when requests carry on without this node's answer, so it cannot hold the design back. */
  optional?: boolean;
  /** A database's read replicas, which count as part of the database. */
  replicas?: { rejected: number; utilization: number };
  /**
   * A queue's or stream's oldest job or event not yet taken, in milliseconds, at the end (or now); and,
   * for a finished run, the longest any waited during it.
   */
  oldestJobAgeMs?: number;
  longestJobWaitMs?: number;
  /** How much of that wait is more than its workers' schedules plan for: only this is being behind. */
  overdueMs?: number;
  /** For a database whose writes lock rows: how many waited on average for the row that the most waited for. */
  longestRowLine?: number;
  /** Set for a worker that runs on a schedule. It is meant to be fully busy while it runs. */
  scheduled?: true;
  /**
   * How far a search index is behind the database that feeds it, in milliseconds: now, or for a finished run
   * the longest it was.
   */
  searchLagMs?: number;
}

export interface Bottleneck {
  nodeId: string;
  /**
   * `rejecting`: it turns requests away, so they fail. `crashed`: it crashed, and the requests inside it
   * and sent to it while down failed. `saturated`: 90% busy or more, so requests queue and latency
   * climbs. `locked`: a database with room to spare whose writes wait for each other because they change the
   * same row, using up its connections. `failing`: calls to it fail or time out, without it being full. `behind`: a queue or stream where
   * a job or event waited five seconds or more, or one second with nothing busy, or a search index a second
   * or more behind, so work piled up there.
   * `busy`: 70% busy or more, the first place latency rises.
   *
   * Only for a check, which knows the targets: `closes_early` and `closes_late` name a worker whose wait for
   * late events is too short or too long, and `starts_rarely` one whose schedule leaves work waiting longer
   * than allowed. No load explains these.
   */
  kind:
    | "rejecting"
    | "crashed"
    | "saturated"
    | "locked"
    | "failing"
    | "behind"
    | "busy"
    | "closes_early"
    | "closes_late"
    | "starts_rarely";
  /** The busiest part's share of busy cores, from 0 to 1. */
  utilization: number;
  rejected: number;
}

/** Load from which a component counts as saturated, and as busy (see the canvas's node states). */
const SATURATED = 0.9;
const BUSY = 0.7;
/** How many writes wait for one locked row, on average, for it to count: a row that is busy 73% of the time has one. */
const LOCKED = 1;
/**
 * How long a job must have waited for its queue or stream to count as behind: from a second when nothing is
 * busy, and from five seconds even when something is.
 */
const BEHIND_MS = 1000;
const LONG_BEHIND_MS = 5000;

/**
 * Finds the component holding the design back. The one where the most requests failed comes first,
 * turned away or lost to a crash, for its locked rows if they took its connections. Without such failures it is
 * the busiest component at 90% or more, then a database whose writes wait for the same row (before a worker they
 * keep waiting), then an external service whose calls fail, then a queue or stream where a job waited five
 * seconds or more or a search index a second behind, then the busiest at 70% or more, and then a queue or stream
 * where a job waited a second or more. A design with room everywhere has no bottleneck.
 *
 * This looks at totals for the whole run or window. It does not yet say when a component saturated,
 * or follow a slow database back to the servers waiting on it.
 *
 * `edges` are the design's connections. Only they tell whether a full worker or function was waiting for a
 * locked row; without them it counts as full by itself.
 */
export function findBottleneck(
  run: { nodes: readonly NodeLoad[] },
  edges: readonly { from: string; to: string }[] = [],
): Bottleneck | undefined {
  const needed = run.nodes.filter((node) => !node.optional);
  const loads = needed
    // A node with no cores to be busy, such as an API gateway, still counts when it refuses requests.
    .filter((node) => (node.utilization !== undefined && !node.scheduled) || (node.rejected ?? 0) > 0)
    .map((node) => ({
      nodeId: node.id,
      type: node.type,
      utilization: Math.max(node.utilization ?? 0, node.replicas?.utilization ?? 0),
      rejected: (node.rejected ?? 0) + (node.replicas?.rejected ?? 0),
      lost: node.lost ?? 0,
    }));
  // With busy cores too, a row is held longer because its write waits for one, so the cores come first.
  const locked = needed
    .filter((node) => (node.longestRowLine ?? 0) >= LOCKED && (node.utilization ?? 0) < SATURATED)
    .sort((a, b) => b.longestRowLine! - a.longestRowLine!);

  const worst = loads.reduce<(typeof loads)[number] | undefined>(
    (best, load) => (!best || load.rejected + load.lost > best.rejected + best.lost ? load : best),
    undefined,
  );
  const databases = new Set(run.nodes.filter((node) => node.type === "database").map((node) => node.id));
  const calls = (from: string, to: string) => edges.some((edge) => edge.from === from && edge.to === to);
  // A copy of a database, which its primary connects to, passes the writes it gets on to the primary.
  const writesTo = (from: string, database: string) =>
    calls(from, database) ||
    edges.some((edge) => edge.from === from && databases.has(edge.to) && calls(database, edge.to));
  // Workers and functions keep a core or an instance while their write waits, so locked rows fill them up.
  const filledBy = (load: (typeof loads)[number]) =>
    load.type === "worker" || load.type === "function"
      ? locked.find((database) => writesTo(load.nodeId, database.id))
      : undefined;
  const byRows = (database: NodeLoad, rejected: number): Bottleneck => ({
    nodeId: database.id,
    kind: "locked",
    utilization: database.utilization ?? 0,
    rejected,
  });
  if (worst && worst.rejected + worst.lost > 0) {
    const { nodeId, utilization, rejected, lost } = worst;
    const filling = filledBy(worst);
    if (rejected >= lost && filling) return byRows(filling, filling.rejected ?? 0);
    const isLocked = locked.some((database) => database.id === nodeId);
    const kind = lost > rejected ? "crashed" : isLocked ? "locked" : "rejecting";
    return { nodeId, utilization, rejected, kind };
  }
  const busiest = loads.reduce<(typeof loads)[number] | undefined>(
    (best, load) => (!best || load.utilization > best.utilization ? load : best),
    undefined,
  );
  if (busiest && busiest.utilization >= SATURATED) {
    const filling = filledBy(busiest);
    if (filling) return byRows(filling, 0);
    const { nodeId, utilization, rejected } = busiest;
    return { nodeId, utilization, rejected, kind: "saturated" };
  }
  if (locked[0]) return byRows(locked[0], 0);
  const failing = needed.reduce<NodeLoad | undefined>(
    (worst, node) => ((node.failed ?? 0) > (worst?.failed ?? 0) ? node : worst),
    undefined,
  );
  if (failing) return { nodeId: failing.id, kind: "failing", utilization: 0, rejected: 0 };
  // A long wait is a backlog that only grows, ahead of a component that is merely busy; a short one may be
  // a queue doing its job, holding work while busy consumers catch up, so it comes after them.
  const waited = (node: NodeLoad) =>
    Math.max(
      node.overdueMs ?? Math.max(node.oldestJobAgeMs ?? 0, node.longestJobWaitMs ?? 0),
      node.searchLagMs ?? 0,
    );
  const behind = needed.reduce<NodeLoad | undefined>(
    (worst, node) => (waited(node) > (worst ? waited(worst) : 0) ? node : worst),
    undefined,
  );
  const behindBy = behind ? waited(behind) : 0;
  const fellBehind = (nodeId: string) => ({ nodeId, kind: "behind" as const, utilization: 0, rejected: 0 });
  if (behind && behindBy >= LONG_BEHIND_MS) return fellBehind(behind.id);
  // An index holds nothing back on purpose, as a queue does: with room it is only milliseconds behind.
  const index = needed
    .filter((node) => (node.searchLagMs ?? 0) >= BEHIND_MS)
    .reduce<NodeLoad | undefined>(
      (worst, node) => (worst && waited(worst) >= waited(node) ? worst : node),
      undefined,
    );
  if (index) return fellBehind(index.id);
  if (busiest && busiest.utilization >= BUSY) {
    const { nodeId, utilization, rejected } = busiest;
    return { nodeId, utilization, rejected, kind: "busy" };
  }
  if (behind && behindBy >= BEHIND_MS) return fellBehind(behind.id);
  return undefined;
}
