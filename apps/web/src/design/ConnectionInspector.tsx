import type { Design, Edge } from "@sdi/schema";
import { useEdgeMetrics } from "../canvas/live-store";
import { failingShare } from "../canvas/TrafficEdge";
import { Icon } from "../ui/Icon";
import { NODE_KIND } from "./node-kinds";

/** What travels along a connection, by the kind of node it leads to. */
export function connectionCarries(design: Design, edge: Edge): string {
  const to = design.nodes.find((node) => node.id === edge.to)?.type;
  if (to === "database") return "Queries: the server asks the database for data, or sends it a change.";
  if (to === "nosql_database")
    return "Reads and writes of one item each, sent to the machines that hold its copies.";
  if (to === "search_index") {
    const from = design.nodes.find((node) => node.id === edge.from)?.type;
    return from === "database" || from === "nosql_database"
      ? "Changes: each write the database has saved, passed on for the index to work in."
      : "Searches by words, which the index answers from every one of its shards.";
  }
  if (to === "cache") return "Lookups: the server checks the cache before asking the database.";
  if (to === "external_service")
    return "Calls to a service run by someone else, whose answer the caller waits for.";
  if (to === "queue") return "Jobs: work handed over to be done later.";
  if (to === "stream") return "Events: published to the partition their key picks, and kept in order there.";
  if (to === "worker") {
    const from = design.nodes.find((node) => node.id === edge.from)?.type;
    return from === "stream"
      ? "Events read from the worker's partitions, one at a time from each, up to one per core."
      : "Jobs taken from the queue, one per free core.";
  }
  if (to === "function") return "Requests, each run on an instance of its own.";
  return "Requests from users, on their way to be processed.";
}

const perSecond = (value: number) => `${Math.round(value).toLocaleString("en-US")}/s`;

/**
 * The side panel's view of a selected connection: which nodes it joins, what travels along it, and
 * how much traffic it carries right now, including the share turned away here or further along.
 */
export function ConnectionInspector({
  design,
  edge,
  index,
  onDelete,
}: {
  design: Design;
  edge: Edge;
  /** The connection's position in `design.edges`, which its live traffic is listed by. */
  index: number;
  onDelete: () => void;
}) {
  const traffic = useEdgeMetrics(index);
  const kind = (id: string) => {
    const type = design.nodes.find((node) => node.id === id)?.type;
    return type ? NODE_KIND[type].label.toLowerCase() : "";
  };
  const rate = traffic?.requestsPerSecond ?? 0;
  const rejected = traffic?.rejectedPerSecond ?? 0;
  return (
    <section aria-label="Connection">
      <div className="insp-head">
        <span className="insp-icon">
          <Icon name="fit" />
        </span>
        <h2 className="heading">
          {edge.from} → {edge.to}
        </h2>
        <button
          type="button"
          className="icon-btn danger"
          onClick={onDelete}
          aria-label={`Delete the connection from ${edge.from} to ${edge.to}`}
          title="Remove this connection (Delete)"
        >
          <Icon name="trash" />
        </button>
        <span className="caption" style={{ gridColumn: "2 / -1" }}>
          Connection · from the {kind(edge.from)} to the {kind(edge.to)}
        </span>
      </div>
      <div className="section">
        <span className="caption">What travels here</span>
        <p className="hint">{connectionCarries(design, edge)}</p>
      </div>
      <div className="section" style={{ borderBottom: 0 }}>
        <span className="caption">Live · last few seconds of simulated time</span>
        {traffic ? (
          <div className="live-grid">
            <div>
              <div className="live-key">Traffic</div>
              <div className="live-value">{perSecond(rate)}</div>
            </div>
            <div>
              <div className="live-key">Turned away</div>
              <div className="live-value">
                {perSecond(rejected)}
                {rate > 0 && rejected > 0 && ` · ${Math.round(failingShare(traffic) * 100)}%`}
              </div>
            </div>
          </div>
        ) : (
          <p className="hint">Press play to see the traffic on this connection.</p>
        )}
        <p className="hint" style={{ marginTop: 8 }}>
          Turned away counts requests that travelled this connection and were rejected here or by a component
          further along.
        </p>
      </div>
    </section>
  );
}
