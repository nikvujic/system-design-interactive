/**
 * The load of one node, as both finished runs (`NodeResult`) and live metrics describe it: how busy
 * its cores were and how many requests it turned away (a count or a rate; only the ranking matters).
 */
export interface NodeLoad {
  id: string;
  utilization?: number;
  rejected?: number;
  /** An external service's calls that failed or took longer than their callers wait. */
  failed?: number;
  /** Set when requests carry on without this node's answer, so it cannot hold the design back. */
  optional?: boolean;
  /** A database's read replicas, which count as part of the database. */
  replicas?: { rejected: number; utilization: number };
}

export interface Bottleneck {
  nodeId: string;
  /**
   * `rejecting`: it turns requests away, so they fail. `saturated`: 90% busy or more, so requests
   * queue and latency climbs. `failing`: calls to it fail or time out, without it being full. `busy`:
   * 70% busy or more, the first place latency rises.
   */
  kind: "rejecting" | "saturated" | "failing" | "busy";
  /** The busiest part's share of busy cores, from 0 to 1. */
  utilization: number;
  rejected: number;
}

/** Load from which a component counts as saturated, and as busy (see the canvas's node states). */
const SATURATED = 0.9;
const BUSY = 0.7;

/**
 * Finds the component holding the design back. The one that turns the most requests away comes
 * first, since those requests fail; without rejections, the busiest component at 90% or more, then an
 * external service whose calls fail, and then the busiest at 70% or more. A design with room everywhere has no bottleneck.
 *
 * This looks at totals for the whole run or window. It does not yet say when a component saturated,
 * or follow a slow database back to the servers waiting on it.
 */
export function findBottleneck(run: { nodes: readonly NodeLoad[] }): Bottleneck | undefined {
  const needed = run.nodes.filter((node) => !node.optional);
  const loads = needed
    // A node with no cores to be busy, such as an API gateway, still counts when it refuses requests.
    .filter((node) => node.utilization !== undefined || (node.rejected ?? 0) > 0)
    .map((node) => ({
      nodeId: node.id,
      utilization: Math.max(node.utilization ?? 0, node.replicas?.utilization ?? 0),
      rejected: (node.rejected ?? 0) + (node.replicas?.rejected ?? 0),
    }));
  const most = (key: "rejected" | "utilization") =>
    loads.reduce<(typeof loads)[number] | undefined>(
      (best, load) => (!best || load[key] > best[key] ? load : best),
      undefined,
    );

  const rejecting = most("rejected");
  if (rejecting && rejecting.rejected > 0) return { ...rejecting, kind: "rejecting" };
  const busiest = most("utilization");
  if (busiest && busiest.utilization >= SATURATED) return { ...busiest, kind: "saturated" };
  const failing = needed.reduce<NodeLoad | undefined>(
    (worst, node) => ((node.failed ?? 0) > (worst?.failed ?? 0) ? node : worst),
    undefined,
  );
  if (failing) return { nodeId: failing.id, kind: "failing", utilization: 0, rejected: 0 };
  if (busiest && busiest.utilization >= BUSY) return { ...busiest, kind: "busy" };
  return undefined;
}
