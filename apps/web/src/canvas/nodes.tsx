import type { LiveNodeMetrics } from "@sdi/engine";
import { Handle, type NodeProps, type NodeTypes, Position } from "@xyflow/react";
import type { ReactNode } from "react";
import { useNodeMetrics } from "./live-store";
import type { CanvasNode } from "./to-flow";

type Props = NodeProps<CanvasNode>;

/** How loaded a server, database or cache is. Shown as a border color and always also as text, never color alone. */
export function heat(utilization: number | undefined): "idle" | "ok" | "busy" | "saturated" {
  if (utilization === undefined) return "idle";
  if (utilization >= 0.9) return "saturated";
  if (utilization >= 0.7) return "busy";
  return "ok";
}

const HEAT_COLOR = { idle: "#9ca3af", ok: "#16a34a", busy: "#d97706", saturated: "#dc2626" };

const perSecond = (value: number) => `${Math.round(value).toLocaleString("en-US")}/s`;

function Box(props: {
  title: string;
  kind: string;
  border?: string;
  children?: ReactNode;
  inputs?: boolean;
  outputs?: boolean;
}) {
  return (
    <div
      style={{
        minWidth: 170,
        padding: "8px 12px",
        borderRadius: 8,
        background: "white",
        border: `2px solid ${props.border ?? HEAT_COLOR.idle}`,
        fontSize: 12,
      }}
    >
      {props.inputs && <Handle type="target" position={Position.Left} />}
      <div style={{ fontSize: 10, textTransform: "uppercase", color: "#6b7280" }}>{props.kind}</div>
      <div style={{ fontWeight: 600, fontSize: 14 }}>{props.title}</div>
      {props.children && <div style={{ marginTop: 4, color: "#374151" }}>{props.children}</div>}
      {props.outputs && <Handle type="source" position={Position.Right} />}
    </div>
  );
}

function ClientsNode({ data }: Props) {
  const metrics = useNodeMetrics(data.node.id);
  if (data.node.type !== "clients") return null;
  const rate = metrics?.requestsPerSecond ?? data.node.requestsPerSecond;
  return (
    <Box title={data.node.id} kind="Clients" outputs>
      sending {perSecond(rate)}
    </Box>
  );
}

function LoadBalancerNode({ data }: Props) {
  if (data.node.type !== "load_balancer") return null;
  return (
    <Box title={data.node.id} kind="Load balancer" inputs outputs>
      {data.node.algorithm.replace("_", " ")}
    </Box>
  );
}

/** The live numbers servers, databases and caches share, with room for more lines below. */
function Load({ metrics: m, children }: { metrics: LiveNodeMetrics | undefined; children: ReactNode }) {
  if (m?.utilization === undefined) return "not running";
  return (
    <>
      <div>
        {Math.round(m.utilization * 100)}% busy{heat(m.utilization) === "saturated" ? " (saturated)" : ""}
      </div>
      <div>
        {perSecond(m.completedPerSecond ?? 0)} served
        {(m.rejectedPerSecond ?? 0) > 0 && <> · {perSecond(m.rejectedPerSecond ?? 0)} rejected</>}
      </div>
      {children}
    </>
  );
}

/** Replication lag: below 1 ms in fractions, up to a second in milliseconds, then in seconds. */
export function lag(ms: number): string {
  if (ms < 1) return `${ms.toFixed(2)} ms`;
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

const cores = (count: number) => `${count} ${count === 1 ? "core" : "cores"}`;

function ServerNode({ data, id }: Props) {
  const m = useNodeMetrics(id);
  const { node } = data;
  if (node.type !== "server") return null;
  return (
    <Box
      title={id}
      kind={`Server · ${cores(node.cores)}`}
      border={HEAT_COLOR[heat(m?.utilization)]}
      inputs
      outputs
    >
      <Load metrics={m}>
        <div>
          queue {m?.queueLength ?? 0} / {node.queueCapacity}
        </div>
        {data.fetchesData && (
          <div>
            {m?.waitingOnCalls ?? 0} waiting for data
            {(m?.failedPerSecond ?? 0) > 0 && <> · {perSecond(m?.failedPerSecond ?? 0)} failed</>}
          </div>
        )}
      </Load>
    </Box>
  );
}

function DatabaseNode({ data, id }: Props) {
  const m = useNodeMetrics(id);
  const { node } = data;
  if (node.type !== "database") return null;
  const replicas = node.readReplicas;
  // The border shows the busiest part: the primary or the replicas.
  const busiest = Math.max(m?.utilization ?? 0, m?.replicaUtilization ?? 0);
  return (
    <Box
      title={id}
      kind={`Database · ${cores(node.cores)}${replicas > 0 ? ` · ${replicas} read replica${replicas === 1 ? "" : "s"}` : ""}`}
      border={HEAT_COLOR[heat(m?.utilization === undefined ? undefined : busiest)]}
      inputs
    >
      <Load metrics={m}>
        <div>
          connections {(m?.inService ?? 0) + (m?.queueLength ?? 0)} / {node.maxConnections}
          {replicas > 0 && " (primary)"}
        </div>
        {m?.replicaUtilization !== undefined && (
          <>
            <div>
              replicas {Math.round(m.replicaUtilization * 100)}% busy · lag {lag(m.replicationLagMs ?? 0)}
            </div>
            <div>
              stale reads {m.staleReadShare === undefined ? "-" : `${(m.staleReadShare * 100).toFixed(1)}%`}
            </div>
          </>
        )}
      </Load>
    </Box>
  );
}

function CacheNode({ data, id }: Props) {
  const m = useNodeMetrics(id);
  const { node } = data;
  if (node.type !== "cache") return null;
  const count = (items: number) => items.toLocaleString("en-US");
  return (
    <Box title={id} kind="Cache" border={HEAT_COLOR[heat(m?.utilization)]} inputs>
      <Load metrics={m}>
        <div>hit rate {m?.hitRate === undefined ? "-" : `${Math.round(m.hitRate * 100)}%`}</div>
        <div>
          items {count(m?.storedItems ?? 0)} / {count(node.capacityItems)}
        </div>
      </Load>
    </Box>
  );
}

/** One component per design node type. React Flow picks the component by the node's `type`. */
export const nodeTypes = {
  clients: ClientsNode,
  load_balancer: LoadBalancerNode,
  server: ServerNode,
  database: DatabaseNode,
  cache: CacheNode,
} satisfies NodeTypes;
