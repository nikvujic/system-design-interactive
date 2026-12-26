import type { LiveNodeMetrics } from "@sdi/engine";
import { copiesNeeded, LOCATION_LABELS } from "@sdi/schema";
import { Handle, type NodeProps, type NodeTypes, Position } from "@xyflow/react";
import type { ReactNode } from "react";
import { optionLabel } from "../design/form";
import { NODE_KIND } from "../design/node-kinds";
import { nodeLock } from "../problems/locks";
import { formatTargetValue } from "../problems/targets";
import { useOpenProblem } from "../problems/workspace-store";
import { Icon, NODE_ICON } from "../ui/Icon";
import { useNodeMetrics } from "./live-store";
import { QuickActions } from "./QuickActions";
import type { ComponentNode } from "./to-flow";
import "./canvas.css";

type Props = NodeProps<ComponentNode>;

export type Heat = "idle" | "ok" | "busy" | "saturated";

/**
 * How loaded a server, database or cache is: Busy from 70% of its cores, Saturated from 90% or when
 * its queue is full. Shown as a border color, and always also as a word and a printed percentage.
 */
export function heat(utilization: number | undefined, queueFull = false): Heat {
  if (utilization === undefined) return "idle";
  if (utilization >= 0.9 || queueFull) return "saturated";
  if (utilization >= 0.7) return "busy";
  return "ok";
}

const perSecond = (value: number | undefined) => `${Math.round(value ?? 0).toLocaleString("en-US")}/s`;

/** Replication lag: below 1 ms in fractions, up to a second in milliseconds, then in seconds. */
export function lag(ms: number): string {
  if (ms < 1) return `${ms.toFixed(2)} ms`;
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

/** A time to live in the largest whole unit: 90 s, 5 min, 1 h. */
const duration = (seconds: number) =>
  seconds % 3600 === 0 ? `${seconds / 3600} h` : seconds % 60 === 0 ? `${seconds / 60} min` : `${seconds} s`;

/** The state label of a component that is slowed now: "Slowed ×10". */
const slowed = (m: LiveNodeMetrics | undefined) => (m?.slowerBy ? `Slowed ×${m.slowerBy}` : undefined);

/** A slowed component shows its state label even when its load alone would not. */
const atLeastBusy = (load: Heat): Heat => (load === "saturated" ? "saturated" : "busy");

const cores = (count: number) => `${count} ${count === 1 ? "core" : "cores"}`;

/** The card every node is drawn as: icon, name and kind, a load state label, then its rows. */
function Card(props: {
  node: ComponentNode["data"]["node"];
  /** Where it runs, its own location or the one it gets from what sends to it. */
  place: ComponentNode["data"]["place"];
  detail: string;
  heat?: Heat;
  /** The state label in place of "Busy" or "Saturated", for trouble that is not load. */
  trouble?: string;
  inputs?: boolean;
  /** "links": the handle only draws links to planned components, since nothing sends traffic on. */
  outputs?: boolean | "links";
  children?: ReactNode;
}) {
  const { id, type } = props.node;
  const locked = nodeLock(useOpenProblem(), id) !== undefined;
  const load = props.heat === "busy" ? "Busy" : props.heat === "saturated" ? "Saturated" : undefined;
  const state = load && (props.trouble ?? load);
  const place = props.place !== "none" ? ` · in ${LOCATION_LABELS[props.place]}` : "";
  return (
    <div className={`node ${props.heat ?? ""}`} data-kind={type}>
      <QuickActions node={props.node} />
      {props.inputs && <Handle type="target" position={Position.Left} />}
      <div className="node-head">
        <Icon name={NODE_ICON[type]} />
        <div>
          <div className="node-name">{id}</div>
          <div className="node-kind">
            {NODE_KIND[type].label}
            {place} · {props.detail}
          </div>
        </div>
      </div>
      {locked && (
        <span className="node-lock" title="This problem fixes some or all of this component's settings">
          <Icon name="lock" small />
          Set by problem
        </span>
      )}
      {state && (
        <span className="node-state">
          <Icon name={props.heat === "busy" ? "warn" : "fail"} small />
          {state}
        </span>
      )}
      {props.children}
      {props.outputs === "links" ? (
        <Handle
          type="source"
          position={Position.Right}
          className="handle-links-only"
          title="Drag to a planned component to draw a link"
        />
      ) : (
        props.outputs && <Handle type="source" position={Position.Right} />
      )}
    </div>
  );
}

/** A bar with its value printed beside it, from 0 to 1. */
function Bar({ value, label, className = "" }: { value: number; label: string; className?: string }) {
  return (
    <div className="node-row">
      <span className={`node-bar ${className}`}>
        <b style={{ width: `${Math.min(100, Math.round(value * 100))}%` }} />
      </span>
      <span className="node-pct">{label}</span>
    </div>
  );
}

/** A compact count, such as 950, 1.2k or 34k. */
const compact = (count: number) =>
  count < 1000
    ? String(count)
    : count < 10_000
      ? `${(count / 1000).toFixed(1)}k`
      : `${Math.round(count / 1000)}k`;

/** The most characters that fit on a card's line of figures, both sides together. */
const FIGURES_FIT = 24;

/** Writes the thousands in a text compactly: "2,553/s served" becomes "2.6k/s served". */
const shortened = (text: string) =>
  text.replace(/\d{1,3}(,\d{3})+/g, (digits) => compact(Number(digits.replaceAll(",", ""))));

/** Two figures on one line, left and right, either of them marked as bad. */
function Figures({
  left,
  right,
  leftBad = false,
  rightBad = false,
}: {
  left: string;
  right?: string;
  leftBad?: boolean;
  rightBad?: boolean;
}) {
  const fits = left.length + (right?.length ?? 0) <= FIGURES_FIT;
  return (
    <div className="node-figures">
      <span className={leftBad ? "bad" : undefined}>{fits ? left : shortened(left)}</span>
      {right && <span className={rightBad ? "bad" : undefined}>{fits ? right : shortened(right)}</span>}
    </div>
  );
}

/** A share as a whole percentage, or a dash when there is nothing to show yet. */
const percentOrDash = (share: number | undefined) =>
  share === undefined ? "–" : `${Math.round(share * 100)}%`;

/**
 * The rows servers, databases and caches share: load, and what they serve and reject. Before a
 * run, or while the design cannot run, the same rows show dashes, so cards keep their size.
 */
function LoadRows({ metrics: m }: { metrics: LiveNodeMetrics | undefined }) {
  const rejected = m?.rejectedPerSecond ?? 0;
  return (
    <>
      <Bar value={m?.utilization ?? 0} label={percentOrDash(m?.utilization)} className="load" />
      <Figures
        left={m?.completedPerSecond === undefined ? "– served" : `${perSecond(m.completedPerSecond)} served`}
        right={rejected > 0 ? `${perSecond(rejected)} rej` : undefined}
        rightBad
      />
    </>
  );
}

function ClientsNode({ data, id }: Props) {
  const m = useNodeMetrics(id);
  const { node } = data;
  if (node.type !== "clients") return null;
  const share = (part: number) => `${Math.round(part * 100)}%`;
  // The setting is a share of the reads; the card shows it, like the writes, as a share of all requests.
  const searches = node.searchShare > 0 ? ` · ${share((1 - node.writeShare) * node.searchShare)} search` : "";
  const writes = `${node.writeShare > 0 ? `${share(node.writeShare)} writes` : "reads only"}${searches}`;
  const retries = node.retries > 0 ? ` · ${node.retries} ${node.retries === 1 ? "retry" : "retries"}` : "";
  const away = node.networkRoundTripMs > 0 ? `${node.networkRoundTripMs} ms away · ` : "";
  const timeout = node.timeoutMs > 0 ? ` · waits ${interval(node.timeoutMs)}` : "";
  return (
    <Card node={node} place={data.place} detail={`${away}${writes}${retries}${timeout}`} outputs>
      <Figures left={`${perSecond(m?.requestsPerSecond ?? node.requestsPerSecond)} sent`} />
      {/* One figure per row: with retries and timeouts the numbers are too wide to share a line. */}
      {node.retries > 0 && (
        <Figures
          left={m?.retriesPerSecond === undefined ? "– retried" : `${perSecond(m.retriesPerSecond)} retried`}
        />
      )}
      {node.timeoutMs > 0 && (
        <Figures
          left={
            m?.timedOutPerSecond === undefined ? "– timed out" : `${perSecond(m.timedOutPerSecond)} timed out`
          }
        />
      )}
    </Card>
  );
}

function LoadBalancerNode({ data, id }: Props) {
  const m = useNodeMetrics(id);
  const { node } = data;
  if (node.type !== "load_balancer") return null;
  const out = m?.outOfRotation ?? [];
  const refused = m?.rejectedPerSecond ?? 0;
  const checks = node.healthCheckIntervalMs;
  return (
    <Card
      node={node}
      place={data.place}
      detail={`${optionLabel(node.algorithm).toLowerCase()}${checks > 0 ? ` · checks ${interval(checks)}` : ""}`}
      heat={refused > 0 ? "saturated" : out.length > 0 ? "busy" : undefined}
      trouble={refused > 0 ? "None in rotation" : `${out.length} out`}
      inputs
      outputs
    >
      {out.length > 0 && (
        <Figures
          left={`out: ${out.join(", ")}`}
          right={refused > 0 ? `${perSecond(refused)} rej` : undefined}
          rightBad
        />
      )}
    </Card>
  );
}

/** A short time for a card: "1 s", "500 ms". */
function interval(ms: number): string {
  return ms >= 1000 && ms % 100 === 0 ? `${ms / 1000} s` : `${ms} ms`;
}

function ServerNode({ data, id }: Props) {
  const m = useNodeMetrics(id);
  const { node } = data;
  if (node.type !== "server") return null;
  const queue = m?.queueLength ?? 0;
  const limit = node.maxInProgress;
  const open = (m?.inService ?? 0) + (m?.waitingOnCalls ?? 0);
  const full = (limit > 0 && open >= limit) || (node.queueCapacity > 0 && queue >= node.queueCapacity);
  const down = m?.down === true;
  const zone = node.zone !== "none" ? ` · zone ${node.zone}` : "";
  if (down) {
    return (
      <Card
        node={node}
        place={data.place}
        detail={`${cores(node.cores)}${zone}`}
        heat="saturated"
        trouble="Crashed"
        inputs
        outputs
      >
        <Figures left="0 served" right={`${perSecond(m?.lostPerSecond)} lost`} rightBad />
      </Card>
    );
  }
  return (
    <Card
      node={node}
      place={data.place}
      detail={`${cores(node.cores)}${zone}`}
      heat={m?.slowerBy ? atLeastBusy(heat(m.utilization, full)) : heat(m?.utilization, full)}
      trouble={slowed(m)}
      inputs
      outputs
    >
      <LoadRows metrics={m} />
      {node.queueCapacity > 0 && (
        <Bar
          value={queue / node.queueCapacity}
          label={`queue ${queue}/${node.queueCapacity}`}
          className="queue"
        />
      )}
      {limit > 0 && <Bar value={open / limit} label={`open ${open}/${limit}`} className="queue" />}
      {data.fetchesData && (
        <Figures
          left={m?.waitingOnCalls === undefined ? "– waiting" : `${m.waitingOnCalls} waiting`}
          right={(m?.failedPerSecond ?? 0) > 0 ? `${perSecond(m?.failedPerSecond)} failed` : undefined}
          rightBad
        />
      )}
    </Card>
  );
}

function DnsNode({ data, id }: Props) {
  const m = useNodeMetrics(id);
  const { node } = data;
  if (node.type !== "dns") return null;
  return (
    <Card
      node={node}
      place={data.place}
      detail={`${node.routing === "failover" ? "" : `${node.routing} · `}TTL ${node.ttlSeconds} s · checks ${interval(node.healthCheckIntervalMs)}`}
      inputs
      outputs
    >
      <Figures left={m?.dnsAnswer ? `→ ${m.dnsAnswer}` : "–"} />
    </Card>
  );
}

/**
 * A serverless function: requests served and refused by its concurrency limit, and its instances, busy
 * and idle but warm, with the requests that had to start a new one.
 */
function FunctionNode({ data, id }: Props) {
  const m = useNodeMetrics(id);
  const { node } = data;
  if (node.type !== "function") return null;
  const throttled = (m?.rejectedPerSecond ?? 0) > 0;
  const busy = m?.instancesBusy ?? 0;
  return (
    <Card
      node={node}
      place={data.place}
      detail={`${node.coldStartMs} ms cold start`}
      heat={throttled ? "saturated" : heat(busy / node.maxConcurrency)}
      trouble={throttled ? "Throttled" : undefined}
      inputs
      outputs
    >
      <Figures
        left={`${perSecond(m?.completedPerSecond)} served`}
        right={throttled ? `${perSecond(m?.rejectedPerSecond)} throttled` : undefined}
        rightBad
      />
      <Figures
        left={`${busy} busy · ${m?.instancesWarm ?? 0} warm`}
        right={`${perSecond(m?.coldStartsPerSecond)} cold`}
        rightBad={(m?.coldStartsPerSecond ?? 0) > 0}
      />
    </Card>
  );
}

function ServerGroupNode({ data, id }: Props) {
  const m = useNodeMetrics(id);
  const { node } = data;
  if (node.type !== "server_group") return null;
  const running = m?.serversRunning ?? node.minServers;
  const starting = m?.serversStarting ?? 0;
  return (
    <Card
      node={node}
      place={data.place}
      detail={`${node.minServers}–${node.maxServers} × ${cores(node.cores)}`}
      heat={heat(m?.utilization)}
      inputs
      outputs
    >
      <LoadRows metrics={m} />
      <Bar
        value={running / node.maxServers}
        label={`${running} of ${node.maxServers}${starting > 0 ? ` · +${starting} starting` : ""}`}
        className="queue"
      />
    </Card>
  );
}

/**
 * One small column per shard, filled to its share of busy cores and colored by its own load, so a
 * hot shard stands out next to idle ones. Drawn before a run too, empty, to show the data is split.
 */
function ShardStrip({
  shards,
  utilization,
  part = "Shard",
  down,
}: {
  shards: number;
  utilization: number[] | undefined;
  /** What each column is. */
  part?: "Shard" | "Machine";
  /** The column of a part that is down, from 0. */
  down?: number;
}) {
  return (
    <ol className="node-shards" aria-label={`${part}s`}>
      {Array.from({ length: shards }, (_, i) => {
        const value = utilization?.[i];
        const percent = value === undefined ? undefined : Math.round(value * 100);
        const name = `${part} ${i + 1}`;
        return (
          <li
            // Shards are numbered and never reordered, so the number is a stable key.
            key={name}
            className={`node-shard ${i === down ? "saturated" : heat(value)}`}
            title={i === down ? `${name}: down` : percent === undefined ? name : `${name}: ${percent}% busy`}
          >
            <span className="node-shard-bar">
              <span className="node-shard-fill" style={{ height: `${Math.min(100, percent ?? 0)}%` }} />
            </span>
            <span className="node-shard-label">
              {i === down ? "down" : percent === undefined ? `${part[0]}${i + 1}` : `${percent}%`}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function DatabaseNode({ data, id }: Props) {
  const m = useNodeMetrics(id);
  const { node } = data;
  if (node.type !== "database") return null;
  const replicas = node.readReplicas;
  const sharded = node.shards > 1;
  // Connections are counted per shard. One can be full while hardly busy, when its writes wait for a locked row.
  const connections = sharded
    ? (m?.fullestShardConnections ?? 0)
    : (m?.inService ?? 0) + (m?.queueLength ?? 0);
  // The state shows the busiest part: the primary or the replicas.
  const busiest =
    m?.utilization === undefined ? undefined : Math.max(m.utilization, m.replicaUtilization ?? 0);
  const down = m?.down === true;
  return (
    <Card
      node={node}
      place={data.place}
      detail={`${data.copyOf ? `copy of ${data.copyOf}${node.replication === "synchronous" ? ", synchronous" : ""} · ` : ""}${cores(node.cores)}${sharded ? ` × ${node.shards} shards` : ""}${replicas > 0 ? ` · ${replicas} replica${replicas === 1 ? "" : "s"}` : ""}`}
      heat={
        down
          ? "saturated"
          : m?.slowerBy
            ? atLeastBusy(heat(busiest, connections >= node.maxConnections))
            : heat(busiest, connections >= node.maxConnections)
      }
      trouble={down ? "Down" : slowed(m)}
      inputs
      outputs
    >
      {down ? (
        <Figures left="0 served" right={`${perSecond(m?.lostPerSecond)} lost`} rightBad />
      ) : (
        <LoadRows metrics={m} />
      )}
      {node.rowLockMs > 0 && !down && (
        <Figures
          left={`${m?.waitingForRow ?? "–"} waiting for a row`}
          right={node.rowsPerItem > 1 ? `${node.rowsPerItem} rows` : undefined}
        />
      )}
      {data.copyOf && m?.tookOver && (
        <Figures
          left="the database now"
          right={`${m.lostWrites ?? 0} write${m.lostWrites === 1 ? "" : "s"} lost`}
          rightBad={(m.lostWrites ?? 0) > 0}
        />
      )}
      {data.copyOf && !m?.tookOver && (
        <Figures
          left={
            m?.replicationLagMs === undefined ? "– behind" : `${Math.round(m.replicationLagMs)} ms behind`
          }
          right={
            m?.staleReadShare === undefined ? undefined : `${(m.staleReadShare * 100).toFixed(1)}% stale`
          }
        />
      )}
      {sharded && <ShardStrip shards={node.shards} utilization={m?.shardUtilization} />}
      {replicas > 0 && (
        <Figures
          left={`replicas ${percentOrDash(m?.replicaUtilization)}`}
          right={
            m?.staleReadShare === undefined ? undefined : `${(m.staleReadShare * 100).toFixed(1)}% stale`
          }
        />
      )}
    </Card>
  );
}

/** A NoSQL database: its machines side by side, and what its choice of copies gives and costs. */
function NosqlDatabaseNode({ data, id }: Props) {
  const m = useNodeMetrics(id);
  const { node } = data;
  if (node.type !== "nosql_database") return null;
  const load = heat(m?.utilization);
  const failing = m?.lostPerSecond ?? 0;
  const trouble = m?.down ? "Machine down" : m?.slowerBy ? "Machine slowed" : undefined;
  return (
    <Card
      node={node}
      place={data.place}
      detail={`${node.machines} × ${cores(node.cores)}`}
      heat={trouble ? atLeastBusy(failing > 0 ? "saturated" : load) : load}
      trouble={trouble}
      inputs
      outputs
    >
      <ShardStrip
        part="Machine"
        shards={node.machines}
        utilization={m?.shardUtilization}
        down={m?.down ? 0 : undefined}
      />
      <Figures
        left={m?.completedPerSecond === undefined ? "– served" : `${perSecond(m.completedPerSecond)} served`}
        right={
          failing > 0
            ? `${perSecond(failing)} failed`
            : (m?.rejectedPerSecond ?? 0) > 0
              ? `${perSecond(m?.rejectedPerSecond)} rej`
              : undefined
        }
        rightBad
      />
      <Figures
        // How many of an item's copies a read asks and a write waits for: "R 2 · W 2 of 3".
        left={`R ${copiesNeeded(node.readConsistency, node.copies)} · W ${copiesNeeded(node.writeConsistency, node.copies)} of ${node.copies}`}
        right={m?.staleReadShare === undefined ? undefined : `${(m.staleReadShare * 100).toFixed(1)}% stale`}
      />
    </Card>
  );
}

/** A search index: its shards side by side, and how far its results are behind the database. */
function SearchIndexNode({ data, id }: Props) {
  const m = useNodeMetrics(id);
  const { node } = data;
  if (node.type !== "search_index") return null;
  const lag = m?.searchLagMs;
  // Up to a second behind is normal for an index; more means changes arrive faster than it works them in.
  const behind = lag !== undefined && lag >= 1000;
  return (
    <Card
      node={node}
      place={data.place}
      detail={`${node.shards * node.copies} × ${cores(node.cores)}`}
      heat={behind ? atLeastBusy(heat(m?.utilization)) : heat(m?.utilization)}
      inputs
      outputs="links"
    >
      <ShardStrip shards={node.shards} utilization={m?.shardUtilization} />
      <Figures
        left={
          m?.completedPerSecond === undefined ? "– searches" : `${perSecond(m.completedPerSecond)} searches`
        }
        right={(m?.rejectedPerSecond ?? 0) > 0 ? `${perSecond(m?.rejectedPerSecond)} rej` : undefined}
        rightBad
      />
      <Figures
        left={lag === undefined ? "– behind" : `${formatTargetValue("searchLagMs", lag)} behind`}
        right={behind ? `${compact(m?.changesBehind ?? 0)} waiting` : undefined}
        rightBad
      />
    </Card>
  );
}

function CacheNode({ data, id }: Props) {
  const m = useNodeMetrics(id);
  const { node } = data;
  if (node.type !== "cache") return null;
  return (
    <Card
      node={node}
      place={data.place}
      detail={`${node.capacityItems.toLocaleString("en-US")} items${node.ttlSeconds > 0 ? ` · TTL ${node.ttlSeconds} s` : ""}${node.onMiss === "first_request_fetches" ? " · coalesced" : ""}`}
      heat={heat(m?.utilization)}
      inputs
      outputs="links"
    >
      <LoadRows metrics={m} />
      <Figures
        left={`hit rate ${percentOrDash(m?.hitRate)}`}
        right={`${(m?.storedItems ?? 0).toLocaleString("en-US")} stored`}
      />
    </Card>
  );
}

/**
 * How a queue is doing: full is saturated, and a job that has waited over a second means the
 * workers are falling behind, unless their schedule plans for the wait. Users do not wait for queued jobs, so this is where trouble shows first.
 */
function queueHeat(m: LiveNodeMetrics | undefined, maxDepth: number): Heat {
  if (m?.queueLength === undefined) return "idle";
  if (m.queueLength >= maxDepth) return "saturated";
  return Math.min(m.backlogAgeMs ?? 0, m.overdueMs ?? Number.POSITIVE_INFINITY) > 1000 ? "busy" : "ok";
}

/**
 * One small column per partition, filled to its unread events against the most behind, and colored from
 * 500 unread up, so a partition that falls behind stands out. Drawn before a run too, empty.
 */
function PartitionStrip({
  partitions,
  lags,
  planned = false,
}: {
  partitions: number;
  lags: number[] | undefined;
  /** Whether the events wait for the next run of readers on a schedule, which is no sign of trouble. */
  planned?: boolean;
}) {
  const most = Math.max(1, ...(lags ?? []));
  return (
    <ol className="node-shards" aria-label="Partitions">
      {Array.from({ length: partitions }, (_, i) => {
        const lag = lags?.[i];
        const name = `Partition ${i + 1}`;
        return (
          <li
            key={name}
            className={`node-shard ${lag === undefined ? "" : planned ? "ok" : heat(Math.min(1, lag / 500))}`}
            title={lag === undefined ? name : `${name}: ${lag.toLocaleString("en-US")} unread`}
          >
            <span className="node-shard-bar">
              <span
                className="node-shard-fill"
                style={{ height: `${lag === undefined ? 0 : (lag / most) * 100}%` }}
              />
            </span>
            <span className="node-shard-label">{lag === undefined ? `P${i + 1}` : compact(lag)}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** An event stream: its partitions with their unread events, and how far its readers are behind. */
function StreamNode({ data, id }: Props) {
  const m = useNodeMetrics(id);
  const { node } = data;
  if (node.type !== "stream") return null;
  const unread = m?.queueLength ?? 0;
  // The wait for the next run of readers on a schedule is planned, so only more than that is falling behind.
  const behindMs = m?.overdueMs ?? m?.oldestJobAgeMs ?? 0;
  const fallingBehind = unread > 0 && behindMs > 1000;
  return (
    <Card
      node={node}
      place={data.place}
      detail={`${node.partitions} partitions`}
      heat={m ? heat(Math.min(1, behindMs / 5000)) : undefined}
      inputs
      outputs
    >
      <PartitionStrip
        partitions={node.partitions}
        lags={m?.partitionLag}
        planned={(m?.oldestJobAgeMs ?? 0) > 1000 && behindMs === 0}
      />
      <Figures
        left={`${perSecond(m?.completedPerSecond)} in`}
        right={`${compact(unread)} unread`}
        rightBad={fallingBehind}
      />
      <Figures
        left={unread === 0 ? "caught up" : `${lag(m?.oldestJobAgeMs ?? 0)} behind`}
        leftBad={fallingBehind}
      />
    </Card>
  );
}

function QueueNode({ data, id }: Props) {
  const m = useNodeMetrics(id);
  const { node } = data;
  if (node.type !== "queue") return null;
  const waiting = m?.queueLength ?? 0;
  const refused = m?.rejectedPerSecond ?? 0;
  return (
    <Card
      node={node}
      place={data.place}
      detail={`up to ${node.maxDepth.toLocaleString("en-US")} jobs`}
      heat={queueHeat(m, node.maxDepth)}
      inputs
      outputs
    >
      <Bar
        value={waiting / node.maxDepth}
        label={`${waiting.toLocaleString("en-US")} waiting`}
        className="queue"
      />
      <Figures
        left={
          m?.queueLength === undefined
            ? "– backlog"
            : waiting === 0
              ? "no backlog"
              : `oldest waited ${lag(m.backlogAgeMs ?? 0)}`
        }
        right={refused > 0 ? `${perSecond(refused)} refused` : undefined}
        rightBad
      />
      {node.retries > 0 && (
        <Figures
          left={m?.retriesPerSecond === undefined ? "– retried" : `${perSecond(m.retriesPerSecond)} retried`}
          right={m?.jobsToRetry ? `${m.jobsToRetry.toLocaleString("en-US")} due` : undefined}
        />
      )}
    </Card>
  );
}

/** What a worker on a schedule is doing now, such as "next in 12 s". */
export function runLabel(m: LiveNodeMetrics | undefined): string {
  if (m?.running === undefined) return "not started";
  if (m.running === "off") return `next in ${Math.ceil((m.nextStartMs ?? 0) / 1000)} s`;
  return m.running === "starting" ? "starting up" : "running";
}

function WorkerNode({ data, id }: Props) {
  const m = useNodeMetrics(id);
  const { node } = data;
  if (node.type !== "worker") return null;
  return (
    <Card
      node={node}
      place={data.place}
      detail={[cores(node.cores), node.windowSeconds > 0 && `per ${duration(node.windowSeconds)}`]
        .filter(Boolean)
        .join(" · ")}
      // A run is meant to use all the cores it pays for, so a busy one is no sign of trouble.
      heat={node.runEverySeconds > 0 ? m && (m.running === "on" ? "ok" : "idle") : heat(m?.utilization)}
      inputs
      outputs
    >
      <Bar value={m?.utilization ?? 0} label={percentOrDash(m?.utilization)} className="load" />
      <Figures
        left={m?.completedPerSecond === undefined ? "– done" : `${perSecond(m.completedPerSecond)} done`}
        right={(m?.failedPerSecond ?? 0) > 0 ? `${perSecond(m?.failedPerSecond)} failed` : undefined}
        rightBad
      />
      {node.runEverySeconds > 0 && (
        <Figures left={runLabel(m)} right={`every ${duration(node.runEverySeconds)}`} />
      )}
      {node.windowSeconds > 0 && (
        <Figures
          left={m?.resultDelayMs === undefined ? "no count yet" : `out after ${lag(m.resultDelayMs)}`}
          right={
            m?.lateDroppedShare
              ? `${formatTargetValue("lateDroppedShare", m.lateDroppedShare)} late`
              : undefined
          }
          rightBad
        />
      )}
    </Card>
  );
}

function CdnNode({ data, id }: Props) {
  const m = useNodeMetrics(id);
  const { node } = data;
  if (node.type !== "cdn") return null;
  const detail = [
    node.cacheableShare < 1 && `${Math.round(node.cacheableShare * 100)}% cacheable`,
    node.ttlSeconds > 0 && `TTL ${duration(node.ttlSeconds)}`,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Card node={node} place={data.place} detail={detail || "keeps files until full"} inputs outputs>
      <Bar value={m?.hitRate ?? 0} label={`hit ${percentOrDash(m?.hitRate)}`} className="load" />
      <Figures
        left={
          m?.completedPerSecond === undefined ? "– at edge" : `${perSecond(m.completedPerSecond)} at edge`
        }
        right={`${(m?.storedItems ?? 0).toLocaleString("en-US")} kept`}
      />
    </Card>
  );
}

function ApiGatewayNode({ data, id }: Props) {
  const m = useNodeMetrics(id);
  const { node } = data;
  if (node.type !== "api_gateway") return null;
  const limit = node.rateLimitPerSecond;
  const refused = m?.rejectedPerSecond ?? 0;
  // How close the traffic it passes is to the limit; refusing means it is at the limit.
  const used = limit > 0 && m?.completedPerSecond !== undefined ? m.completedPerSecond / limit : undefined;
  return (
    <Card
      node={node}
      place={data.place}
      detail={limit > 0 ? `limit ${limit.toLocaleString("en-US")}/s` : "no rate limit"}
      heat={refused > 0 ? "saturated" : heat(used)}
      inputs
      outputs
    >
      <Bar value={used ?? 0} label={limit > 0 ? percentOrDash(used) : "–"} className="load" />
      <Figures
        left={m?.completedPerSecond === undefined ? "– passed" : `${perSecond(m.completedPerSecond)} passed`}
        right={refused > 0 ? `${perSecond(refused)} rej` : undefined}
        rightBad
      />
    </Card>
  );
}

function ExternalServiceNode({ data, id }: Props) {
  const m = useNodeMetrics(id);
  const { node } = data;
  if (node.type !== "external_service") return null;
  const limit = node.rateLimitPerSecond;
  const bad = (m?.failedPerSecond ?? 0) + (m?.rejectedPerSecond ?? 0);
  const answered = m?.completedPerSecond ?? 0;
  const open = m?.breakerOpen === true;
  const down = m?.down === true;
  return (
    <Card
      node={node}
      place={data.place}
      detail={`${down ? "down" : "not yours"}${limit > 0 ? ` · limit ${limit.toLocaleString("en-US")}/s` : ""}`}
      // A few failing calls are normal for a service over the internet; from a tenth on it is in trouble.
      heat={
        !m
          ? "idle"
          : open || down || bad > answered
            ? "saturated"
            : bad * 9 > answered || m.slowerBy
              ? "busy"
              : "ok"
      }
      trouble={open ? "Breaker open" : down ? "Down" : (slowed(m) ?? "Failing")}
      inputs
      outputs="links"
    >
      <Figures
        left={m?.completedPerSecond === undefined ? "– answered" : `${perSecond(answered)} answered`}
        right={bad > 0 ? `${perSecond(bad)} failed` : undefined}
        rightBad
      />
      {node.breakerFailures > 0 && (
        <Figures
          left={
            m?.skippedPerSecond === undefined ? "– not called" : `${perSecond(m.skippedPerSecond)} not called`
          }
        />
      )}
    </Card>
  );
}

function ObjectStorageNode({ data, id }: Props) {
  const m = useNodeMetrics(id);
  const { node } = data;
  if (node.type !== "object_storage") return null;
  return (
    <Card node={node} place={data.place} detail="unlimited" inputs outputs="links">
      <Figures
        left={m?.completedPerSecond === undefined ? "– served" : `${perSecond(m.completedPerSecond)} served`}
      />
    </Card>
  );
}

/** One component per design node type. React Flow picks the component by the node's `type`. */
export const nodeTypes = {
  clients: ClientsNode,
  load_balancer: LoadBalancerNode,
  server: ServerNode,
  database: DatabaseNode,
  nosql_database: NosqlDatabaseNode,
  search_index: SearchIndexNode,
  cache: CacheNode,
  queue: QueueNode,
  worker: WorkerNode,
  server_group: ServerGroupNode,
  function: FunctionNode,
  stream: StreamNode,
  dns: DnsNode,
  cdn: CdnNode,
  object_storage: ObjectStorageNode,
  api_gateway: ApiGatewayNode,
  external_service: ExternalServiceNode,
} satisfies NodeTypes;
