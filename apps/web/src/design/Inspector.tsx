import { type MetricId, PRODUCTS, PROVIDERS } from "@sdi/content";
import { formatMonthly, type LiveNodeMetrics, nodeCost } from "@sdi/engine";
import { canGoDown, canSlowDown, type JsonSchema, type Node, nodeJsonSchema } from "@sdi/schema";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useAllDown, useNodeMetrics } from "../canvas/live-store";
import { lag, runLabel } from "../canvas/nodes";
import { isSettingLocked, nodeLock } from "../problems/locks";
import { formatTargetValue } from "../problems/targets";
import { useOpenProblem } from "../problems/workspace-store";
import { Explain } from "../ui/Explain";
import { Icon, NODE_ICON } from "../ui/Icon";
import { editableFields, editNode, optionLabel, variantOf } from "./form";
import { NODE_KIND } from "./node-kinds";

const perSecond = (value: number | undefined) => `${Math.round(value ?? 0).toLocaleString("en-US")}/s`;
const percent = (value: number | undefined) => (value === undefined ? "–" : `${Math.round(value * 100)}%`);

/** The live numbers worth watching for one node, as label and value pairs. */
export function liveFigures(node: Node, m: LiveNodeMetrics, fetchesData: boolean): [string, string][] {
  switch (node.type) {
    case "clients": {
      const figures: [string, string][] = [["Sending", perSecond(m.requestsPerSecond)]];
      if (m.retriesPerSecond !== undefined) figures.push(["Retried", perSecond(m.retriesPerSecond)]);
      if (m.timedOutPerSecond !== undefined) figures.push(["Timed out", perSecond(m.timedOutPerSecond)]);
      return figures;
    }
    case "load_balancer":
      if (node.healthCheckIntervalMs === 0) return [];
      return [
        ["Out of rotation", m.outOfRotation?.length ? m.outOfRotation.join(", ") : "none"],
        ["Refused, none in rotation", perSecond(m.rejectedPerSecond)],
      ];
    case "server": {
      const figures: [string, string][] = [
        ["Busy", percent(m.utilization)],
        ["Served", perSecond(m.completedPerSecond)],
        ["Queue", `${m.queueLength ?? 0} / ${node.queueCapacity}`],
        ["Rejected", perSecond(m.rejectedPerSecond)],
      ];
      if (m.down || (m.lostPerSecond ?? 0) > 0) figures.push(["Lost to a crash", perSecond(m.lostPerSecond)]);
      if (fetchesData)
        figures.push(
          ["Waiting for calls", String(m.waitingOnCalls ?? 0)],
          ["Failed calls", perSecond(m.failedPerSecond)],
        );
      if (node.maxInProgress > 0)
        figures.push([
          "In progress",
          `${(m.inService ?? 0) + (m.waitingOnCalls ?? 0)} / ${node.maxInProgress}`,
        ]);
      return figures;
    }
    case "dns":
      return [
        [
          node.routing === "nearest"
            ? "Users go to the nearest of"
            : node.routing === "weighted"
              ? "Users shared out"
              : "Sending users to",
          m.dnsAnswer ?? "–",
        ],
      ];
    case "function":
      return [
        ["Instances", `${m.instancesBusy ?? 0} busy · ${m.instancesWarm ?? 0} warm`],
        ["Served", perSecond(m.completedPerSecond)],
        ["Cold starts", perSecond(m.coldStartsPerSecond)],
        ["Throttled", perSecond(m.rejectedPerSecond)],
        ...(fetchesData ? ([["Failed calls", perSecond(m.failedPerSecond)]] as [string, string][]) : []),
      ];
    case "server_group":
      return [
        ["Busy", percent(m.utilization)],
        ["Served", perSecond(m.completedPerSecond)],
        [
          "Servers",
          `${m.serversRunning ?? 0} running${m.serversStarting ? ` · ${m.serversStarting} starting` : ""}`,
        ],
        ["Rejected", perSecond(m.rejectedPerSecond)],
      ];
    case "database": {
      const shards = m.shardUtilization;
      const figures: [string, string][] = [
        [shards ? "Busiest shard" : "Busy", percent(m.utilization)],
        ["Served", perSecond(m.completedPerSecond)],
        [
          "Connections",
          // Every shard has its own limit, so the total is shown against all of them together.
          `${(m.inService ?? 0) + (m.queueLength ?? 0)} / ${node.maxConnections * (shards?.length ?? 1)}`,
        ],
        ["Rejected", perSecond(m.rejectedPerSecond)],
      ];
      if (m.waitingForRow !== undefined)
        figures.push(["Waiting for a row", m.waitingForRow.toLocaleString("en-US")]);
      if (shards)
        figures.push(...shards.map((value, i): [string, string] => [`Shard ${i + 1}`, percent(value)]));
      if (m.replicaUtilization !== undefined)
        figures.push(
          ["Replicas busy", percent(m.replicaUtilization)],
          ["Replication lag", lag(m.replicationLagMs ?? 0)],
          ["Stale reads", m.staleReadShare === undefined ? "–" : `${(m.staleReadShare * 100).toFixed(1)}%`],
        );
      else if (m.tookOver) figures.push(["Took over", "yes"], ["Writes lost", String(m.lostWrites ?? 0)]);
      else if (m.replicationLagMs !== undefined)
        // A copy of another database: how far behind it is, and what that does to its reads.
        figures.push(
          ["Behind by", lag(m.replicationLagMs)],
          ["Stale reads", m.staleReadShare === undefined ? "–" : `${(m.staleReadShare * 100).toFixed(1)}%`],
        );
      return figures;
    }
    case "nosql_database":
      return [
        ["Busiest machine", percent(m.utilization)],
        ["Served", perSecond(m.completedPerSecond)],
        ["Rejected", perSecond(m.rejectedPerSecond)],
        ["Failed, copies down", perSecond(m.lostPerSecond)],
        ["Stale reads", m.staleReadShare === undefined ? "–" : `${(m.staleReadShare * 100).toFixed(1)}%`],
        ...(m.shardUtilization ?? []).map((value, i): [string, string] => [
          `Machine ${i + 1}`,
          i === 0 && m.down ? "down" : percent(value),
        ]),
      ];
    case "search_index":
      return [
        [(m.shardUtilization?.length ?? 1) > 1 ? "Busiest shard" : "Busy", percent(m.utilization)],
        ["Searches", perSecond(m.completedPerSecond)],
        ["Rejected", perSecond(m.rejectedPerSecond)],
        ["Changes indexed", perSecond(m.changesPerSecond)],
        ["Changes waiting", (m.changesBehind ?? 0).toLocaleString("en-US")],
        ["Behind by", formatTargetValue("searchLagMs", m.searchLagMs ?? 0)],
        ...((m.shardUtilization?.length ?? 1) > 1 ? m.shardUtilization! : []).map(
          (value, i): [string, string] => [`Shard ${i + 1}`, percent(value)],
        ),
      ];
    case "stream":
      return [
        ["Published", perSecond(m.completedPerSecond)],
        ["Unread", (m.queueLength ?? 0).toLocaleString("en-US")],
        ["Oldest unread", (m.oldestJobAgeMs ?? 0) === 0 ? "none" : lag(m.oldestJobAgeMs ?? 0)],
        ...(m.partitionLag ?? []).map((value, i): [string, string] => [
          `Partition ${i + 1}`,
          `${value.toLocaleString("en-US")} unread`,
        ]),
      ];
    case "queue": {
      const figures: [string, string][] = [
        [
          "Waiting",
          `${(m.queueLength ?? 0).toLocaleString("en-US")} / ${node.maxDepth.toLocaleString("en-US")}`,
        ],
        ["Oldest job", (m.oldestJobAgeMs ?? 0) === 0 ? "none waiting" : lag(m.oldestJobAgeMs ?? 0)],
        ["Taken in", perSecond(m.completedPerSecond)],
        ["Refused", perSecond(m.rejectedPerSecond)],
      ];
      if (node.retries > 0)
        figures.push(
          ["Tried again", perSecond(m.retriesPerSecond)],
          ["Waiting to retry", (m.jobsToRetry ?? 0).toLocaleString("en-US")],
        );
      return figures;
    }
    case "worker": {
      const figures: [string, string][] = [
        ["Busy", percent(m.utilization)],
        ["Jobs done", perSecond(m.completedPerSecond)],
      ];
      if (fetchesData) figures.push(["Failed calls", perSecond(m.failedPerSecond)]);
      if (node.runEverySeconds > 0)
        figures.push(["Run", runLabel(m)], ["Cores paid for", (m.paidCores ?? 0).toFixed(1)]);
      if (node.windowSeconds > 0)
        figures.push(
          ["Result delay", m.resultDelayMs === undefined ? "–" : lag(m.resultDelayMs)],
          [
            "Late dropped",
            m.lateDroppedShare === undefined
              ? "–"
              : formatTargetValue("lateDroppedShare", m.lateDroppedShare),
          ],
        );
      return figures;
    }
    case "cdn":
      return [
        ["Hit rate", percent(m.hitRate)],
        ["Answered at the edge", perSecond(m.completedPerSecond)],
        [
          "Files kept",
          `${(m.storedItems ?? 0).toLocaleString("en-US")} / ${node.capacityItems.toLocaleString("en-US")}`,
        ],
      ];
    case "api_gateway":
      return [
        ["Passed on", perSecond(m.completedPerSecond)],
        ["Refused by the limit", perSecond(m.rejectedPerSecond)],
      ];
    case "external_service": {
      const figures: [string, string][] = [
        ["Answered", perSecond(m.completedPerSecond)],
        ["Failed or too slow", perSecond(m.failedPerSecond)],
        ["Refused by its limit", perSecond(m.rejectedPerSecond)],
      ];
      if (node.breakerFailures > 0) figures.push(["Not called (breaker)", perSecond(m.skippedPerSecond)]);
      return figures;
    }
    case "object_storage":
      return [["Served", perSecond(m.completedPerSecond)]];
    case "cache":
      return [
        ["Hit rate", percent(m.hitRate)],
        ["Busy", percent(m.utilization)],
        [
          "Items stored",
          `${(m.storedItems ?? 0).toLocaleString("en-US")} / ${node.capacityItems.toLocaleString("en-US")}`,
        ],
        ["Rejected", perSecond(m.rejectedPerSecond)],
      ];
  }
}

/** Live figures that have an explanation, by their label. */
const EXPLAINED: Partial<Record<string, MetricId>> = {
  Busy: "utilization",
  "Replicas busy": "utilization",
  Queue: "queue",
  Waiting: "queue",
  "Oldest job": "jobAge",
  "Hit rate": "hitRate",
  "Replication lag": "replicationLag",
  "Stale reads": "staleReads",
  "Result delay": "resultDelay",
  "Late dropped": "lateDropped",
};

function LiveFigures({ node, fetchesData }: { node: Node; fetchesData: boolean }) {
  const metrics = useNodeMetrics(node.id);
  if (node.type === "load_balancer") return null;
  return (
    <div className="section">
      <span className="caption">Live · last few seconds of simulated time</span>
      {metrics ? (
        <div className="live-grid">
          {liveFigures(node, metrics, fetchesData).map(([label, value], index) => (
            <div key={label}>
              <div className="live-key">
                {label}
                {EXPLAINED[label] && (
                  // The right-hand column opens its explanation leftward, so it stays inside the panel.
                  <Explain
                    metric={EXPLAINED[label]}
                    placement="below"
                    align={index % 2 === 0 ? "start" : "end"}
                  />
                )}
              </div>
              <div className="live-value">{value}</div>
            </div>
          ))}
        </div>
      ) : (
        <p className="hint">Press play to see this component's live numbers.</p>
      )}
    </div>
  );
}

/**
 * Shows and edits the selected node: its live numbers, its settings and its cost. The settings form is
 * generated from the node type's schema (labels, help text, units and limits come from the schema's
 * field descriptions), so new node types need no changes here. A typed value is applied shortly after
 * typing stops, or at once when the input loses focus or Enter is pressed, and only if the node schema
 * accepts it; otherwise the reason is shown under the field once the input loses focus. Everything
 * applied during one visit to a field is one undo step.
 */
export function Inspector({
  node,
  fetchesData,
  onChange,
  onDelete,
  onRename,
  onOutage,
  zoneServers = [],
  onZoneOutage,
  onSlow,
}: {
  node: Node;
  /** Servers only: whether it calls a cache or database. */
  fetchesData: boolean;
  /** `group` is the same for every value applied during one visit to a field, so undo takes them back together. */
  onChange: (node: Node, group?: string) => void;
  onDelete: () => void;
  /**
   * Gives the node a new name, returning why it cannot be used if it cannot. Left out when the name
   * is kept, as for components that come with a lesson or problem.
   */
  onRename?: (name: string) => string | undefined;
  /** External services only: takes the service down in the running simulation, or brings it back. */
  onOutage?: (down: boolean) => void;
  /** Servers in a zone only: the servers in its zone of its region, itself included. */
  zoneServers?: readonly string[];
  /** Servers in a zone only: crashes every server in its zone, or brings them all back. */
  onZoneOutage?: (down: boolean) => void;
  onSlow?: (factor: number) => void;
}) {
  const schema = useMemo(() => nodeJsonSchema(node.type), [node.type]);
  const cost = nodeCost(node);
  const kind = NODE_KIND[node.type];
  // Errors belong to the node version they were found on; once the node changes (an accepted
  // edit, or undo) they no longer apply.
  const [rejected, setRejected] = useState<{ node: Node; errors: Map<string, string> }>();
  const errors = rejected?.node === node ? rejected.errors : new Map<string, string>();
  const problem = useOpenProblem();
  /** Whether the open problem fixes the top-level setting a field belongs to. */
  const isLocked = (path: string[]) => isSettingLocked(problem, node, path[0]!);

  /** Applies a field's value; with `quiet`, an invalid one is skipped without showing an error. */
  const commit = (path: string[], value: unknown, quiet = false, group?: string) => {
    const result = editNode(node, path, value);
    if (result.ok) {
      setRejected(undefined);
      onChange(result.node, group);
    } else if (!quiet) {
      setRejected({ node, errors: result.errors });
    }
  };

  const renderField = (path: string[], field: JsonSchema, value: unknown): ReactNode => {
    const key = path.join(".");
    const locked = isLocked(path);
    if (field.oneOf) {
      const variant = variantOf(field, value);
      return (
        <div key={key} className="field-group">
          <label className="field">
            <Label field={field} name={key} locked={locked} />
            <select
              className="select"
              disabled={locked}
              value={String(variant?.properties?.kind?.const ?? "")}
              onChange={(event) => {
                const next = field.oneOf?.find((v) => v.properties?.kind?.const === event.target.value);
                if (next) commit(path, { kind: event.target.value, ...next.initial });
              }}
            >
              {field.oneOf.map((option) => {
                const optionKind = String(option.properties?.kind?.const);
                return (
                  <option key={optionKind} value={optionKind}>
                    {option.title ?? optionKind}
                  </option>
                );
              })}
            </select>
            <Help text={variant?.description ?? field.description} />
          </label>
          {variant &&
            editableFields(variant)
              .filter(([name]) => name !== "kind")
              .map(([name, sub]) =>
                renderField([...path, name], sub, (value as Record<string, unknown>)[name]),
              )}
        </div>
      );
    }
    if (field.enum) {
      return (
        <label key={key} className="field">
          <Label field={field} name={key} locked={locked} />
          <select
            className="select"
            disabled={locked}
            value={String(value ?? field.default)}
            onChange={(event) => commit(path, event.target.value)}
          >
            {field.enum.map((option) => (
              <option key={option} value={option}>
                {field.choices?.[option] ?? optionLabel(option)}
              </option>
            ))}
          </select>
          <Help text={field.description} />
        </label>
      );
    }
    if (field.type === "number" || field.type === "integer") {
      return (
        <NumberField
          key={key}
          name={key}
          field={field}
          value={Number(value)}
          error={errors.get(key)}
          locked={locked}
          onCommit={(next, quiet, group) => commit(path, next, quiet, group)}
        />
      );
    }
    return null;
  };

  return (
    <section aria-label="Inspector">
      <div className="insp-head">
        <span className="insp-icon">
          <Icon name={NODE_ICON[node.type]} />
        </span>
        {onRename ? (
          <NameField key={node.id} name={node.id} onRename={onRename} />
        ) : (
          <h2
            className="heading"
            title="This component comes with the lesson or problem, whose steps refer to it by name"
          >
            {node.id}
          </h2>
        )}
        {nodeLock(problem, node.id) === "node" ? (
          <span
            className="locked-tag"
            title="This problem fixes this component; it cannot be removed or changed"
          >
            <Icon name="lock" small /> Set by problem
          </span>
        ) : (
          <button
            type="button"
            className="icon-btn danger"
            onClick={onDelete}
            aria-label={`Delete ${node.id}`}
            title="Remove this component and its connections (Delete)"
          >
            <Icon name="trash" />
          </button>
        )}
        <span className="caption" style={{ gridColumn: "2 / -1" }}>
          {kind.label} · {kind.description.toLowerCase()}
        </span>
      </div>
      <LiveFigures node={node} fetchesData={fetchesData} />
      {canGoDown(node) && onOutage && <OutageControl node={node} onOutage={onOutage} />}
      {node.type === "server" && node.zone !== "none" && onZoneOutage && (
        <ZoneOutageControl servers={zoneServers} zone={node.zone} onZoneOutage={onZoneOutage} />
      )}
      {canSlowDown(node) && onSlow && (
        <SlowControl
          nodeId={node.id}
          part={node.type === "nosql_database" ? "Machine 1" : undefined}
          onSlow={onSlow}
        />
      )}
      <div className="section">
        <span className="caption">Settings</span>
        {editableFields(schema)
          // Only a server that waits for calls can fill its limit on requests in progress.
          .filter(([name]) => name !== "maxInProgress" || fetchesData || limitsProgress(node))
          .map(([name, field]) => renderField([name], field, (node as Record<string, unknown>)[name]))}
        {errors.get("") && <p className="field-error">{errors.get("")}</p>}
      </div>
      <div className="section">
        <span className="caption">Cost</span>
        <div className="cost-row" title="Representative prices (initial estimates); machines only">
          <span>{cost.explanation}</span>
          <b>{formatMonthly(cost.monthly)}</b>
        </div>
      </div>
      {node.type !== "clients" && <InPractice type={node.type} />}
    </section>
  );
}

/** Where such a component runs in practice, and what it is called at a few providers. */
function InPractice({ type }: { type: Exclude<Node["type"], "clients"> }) {
  const products = PRODUCTS[type];
  return (
    <div className="section" style={{ borderBottom: 0 }}>
      <span className="caption">In practice</span>
      <p className="hint">{products.inPractice}</p>
      <dl className="products">
        {PROVIDERS.map(({ key, label }) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd>{products[key]}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

const OUTAGE_TEXT = {
  external_service: {
    caption: "Outage",
    up: "Services run by others go down sometimes. Take this one down to see how the design copes.",
    down: "The service is down: it answers no calls until you bring it back.",
    action: "Take it down",
  },
  server: {
    caption: "Crash",
    up: "Servers crash: a bad release, a full disk, a failed machine. Crash this one to see how the design copes.",
    down: "The server is down: the requests inside it were lost, and requests sent to it fail until you bring it back.",
    action: "Crash it",
  },
  nosql_database: {
    caption: "Machine failure",
    up: "With many machines, one failing is ordinary. Take machine 1 down to see whether the remaining copies are enough.",
    down: "Machine 1 is down. Reads and writes that can do without it carry on; the writes it misses are kept for it, and it applies them once it is back.",
    action: "Take machine 1 down",
  },
  database: {
    caption: "Outage",
    up: "Databases go down too: a failed disk, a lost machine, a whole region gone. Take this one down to see how the design copes.",
    down: "The database is down, with its read replicas: queries inside it were lost, and queries sent to it fail until you bring it back. Changes it has not copied to another place yet wait for it, and if it is a synchronous copy, so do the writes of the database it copies.",
    action: "Take it down",
  },
};

/**
 * Takes an external service or a database down, or crashes a server, while the simulation runs, to see how
 * the design copes, and brings it back.
 */
function OutageControl({ node, onOutage }: { node: Node; onOutage: (down: boolean) => void }) {
  const metrics = useNodeMetrics(node.id);
  const down = metrics?.down === true;
  const text =
    OUTAGE_TEXT[
      node.type === "server" || node.type === "database" || node.type === "nosql_database"
        ? node.type
        : "external_service"
    ];
  return (
    <div className="section">
      <span className="caption">{text.caption}</span>
      <p className="hint">{down ? text.down : text.up}</p>
      <button
        type="button"
        className="btn"
        style={{ marginTop: 8 }}
        disabled={!metrics}
        onClick={() => onOutage(!down)}
      >
        {down ? "Bring it back" : text.action}
      </button>
    </div>
  );
}

/**
 * Crashes every server in a zone at once, as a power or network failure in one data center does, and
 * brings back every server then in it. The zone counts as down when all its servers are.
 */
function ZoneOutageControl({
  servers,
  zone,
  onZoneOutage,
}: {
  servers: readonly string[];
  zone: string;
  onZoneOutage: (down: boolean) => void;
}) {
  const allDown = useAllDown(servers);
  const down = allDown === true;
  return (
    <div className="section">
      <span className="caption">Zone outage</span>
      <p className="hint">
        {down
          ? `Every server in zone ${zone} is down. Bringing the zone back brings them all back.`
          : `A whole zone can fail at once: power, cooling or the network of one data center. Take zone ${zone} down to crash every server in it.`}
      </p>
      <button
        type="button"
        className="btn"
        style={{ marginTop: 8 }}
        disabled={allDown === undefined}
        onClick={() => onZoneOutage(!down)}
      >
        {down ? `Bring zone ${zone} back` : `Take zone ${zone} down`}
      </button>
    </div>
  );
}

/** How many times as long a slowed component takes. */
const SLOWER_BY = 10;

/**
 * Slows a component while the simulation runs, as a slow disk or a busy neighbor does: it keeps
 * answering, ten times more slowly, so health checks still pass.
 */
function SlowControl({
  nodeId,
  part,
  onSlow,
}: {
  nodeId: string;
  /** The part that is slowed, when it is not the whole component. */
  part: string | undefined;
  onSlow: (factor: number) => void;
}) {
  const metrics = useNodeMetrics(nodeId);
  const slowed = (metrics?.slowerBy ?? 1) > 1;
  return (
    <div className="section">
      <span className="caption">Slow-down</span>
      <p className="hint">
        {slowed
          ? `${part ? `Everything on ${part.toLowerCase()}` : "Everything here"} takes ${SLOWER_BY} times as long until you set it back. It still answers, so health checks pass.`
          : `Components also fail by getting slow rather than stopping. Slow ${part ? part.toLowerCase() : "this one"} down to see what notices.`}
      </p>
      <button
        type="button"
        className="btn"
        style={{ marginTop: 8 }}
        disabled={!metrics}
        onClick={() => onSlow(slowed ? 1 : SLOWER_BY)}
      >
        {slowed ? "Back to normal speed" : `Slow ${part ? part.toLowerCase() : "it"} down (×${SLOWER_BY})`}
      </button>
    </div>
  );
}

const limitsProgress = (node: Node) => node.type === "server" && node.maxInProgress > 0;

/** The node's name as a heading that can be edited: applied on Enter or leaving it, put back on Escape. */
function NameField({ name, onRename }: { name: string; onRename: (name: string) => string | undefined }) {
  const [text, setText] = useState(name);
  const [error, setError] = useState<string>();
  const apply = () => {
    const problem = onRename(text.trim());
    setError(problem);
  };
  return (
    <div className="name-field">
      <input
        className="heading name-input"
        aria-label="Name"
        title="Rename this component"
        value={text}
        spellCheck={false}
        onChange={(event) => setText(event.target.value)}
        onBlur={apply}
        onKeyDown={(event) => {
          if (event.key === "Enter") apply();
          if (event.key === "Escape") {
            setText(name);
            setError(undefined);
          }
        }}
        aria-invalid={error !== undefined}
      />
      {error && <span className="field-error">{error}</span>}
    </div>
  );
}

function Label({ field, name, locked }: { field: JsonSchema; name: string; locked: boolean }) {
  return (
    <span className="field-label">
      {field.title ?? name}
      {field.unit && <small> ({field.unit})</small>}
      {locked && (
        <span className="locked-tag" title="This problem fixes this setting">
          {" "}
          <Icon name="lock" small /> Set by problem
        </span>
      )}
    </span>
  );
}

function Help({ text }: { text: string | undefined }) {
  if (!text) return null;
  return <p className="hint">{text}</p>;
}

/** How long after the last keystroke a typed number is applied. */
const COMMIT_DELAY_MS = 400;

/** Counts visits to number fields, to name each visit's edit group. */
let fieldVisits = 0;

function NumberField(props: {
  name: string;
  field: JsonSchema;
  value: number;
  error: string | undefined;
  locked: boolean;
  /**
   * `quiet` while typing: a value that is not valid yet is skipped rather than reported. `group` names
   * the current visit to the field, so the values applied while typing are one undo step.
   */
  onCommit: (value: number, quiet: boolean, group: string) => void;
}) {
  const { field } = props;
  const [text, setText] = useState(String(props.value));
  const editing = useRef(false);
  const group = useRef(`field-visit-${fieldVisits}`);
  const commit = (quiet = false) => {
    const value = Number(text);
    if (text.trim() !== "" && Number.isFinite(value) && value !== props.value) {
      props.onCommit(value, quiet, group.current);
    }
  };
  // The field can disappear while it still has focus, such as when a click on the canvas closes the
  // inspector, and then it never loses focus. Applying the typed value on the way out keeps it.
  const latest = useRef(commit);
  latest.current = commit;
  // A typed value applies shortly after typing stops, so the run reacts without leaving the field.
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      latest.current();
    },
    [],
  );
  // A change from outside, such as undo, shows unless the field is being edited.
  useEffect(() => {
    if (!editing.current) setText(String(props.value));
  }, [props.value]);
  return (
    <label className="field">
      <Label field={field} name={props.name} locked={props.locked} />
      <input
        className="input"
        type="number"
        disabled={props.locked}
        value={text}
        min={field.minimum ?? field.exclusiveMinimum}
        max={field.maximum}
        step={field.type === "integer" ? 1 : "any"}
        onChange={(event) => {
          setText(event.target.value);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => latest.current(true), COMMIT_DELAY_MS);
        }}
        onFocus={() => {
          editing.current = true;
          fieldVisits += 1;
          group.current = `field-visit-${fieldVisits}`;
        }}
        onBlur={() => {
          editing.current = false;
          commit();
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
        }}
        aria-invalid={props.error !== undefined}
      />
      {props.error ? <span className="field-error">{props.error}</span> : <Help text={field.description} />}
    </label>
  );
}
