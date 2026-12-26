import { METRICS, type MetricId } from "@sdi/content";
import { type LiveMetrics, runCost } from "@sdi/engine";
import type { Design, Target, TargetMetric } from "@sdi/schema";
import { formatLimit, formatTargetValue } from "../problems/targets";
import { Explain } from "../ui/Explain";
import { Icon } from "../ui/Icon";
import type { Column, MetricsHistory } from "./metrics-history";

/** Samples a sparkline shows: the last half minute or so of real time. */
const SPARK_SAMPLES = 30;

/**
 * What the design costs per month right now: server groups count the servers they pay for at this
 * moment, starting ones included, and before a run their fewest; workers on a schedule count the cores they
 * paid for over their latest whole period. Check solution counts them on average.
 */
export function liveCost(design: Design, metrics: LiveMetrics | undefined): number {
  const nodes = (metrics?.nodes ?? []).map((node) => ({
    id: node.id,
    ...(node.serversRunning !== undefined && {
      servers: { average: node.serversRunning + (node.serversStarting ?? 0) },
    }),
    ...(node.paidCores !== undefined && { paidCores: node.paidCores }),
    // A serverless function is billed for what it ran over the window.
    ...(node.instancesBusy !== undefined && {
      invocationsPerSecond: (node.completedPerSecond ?? 0) + (node.failedPerSecond ?? 0),
      busyInstances: (node.utilization ?? 0) * maxConcurrencyOf(design, node.id),
    }),
  }));
  return runCost(design, { nodes });
}

/** A function's limit on instances, by which its share of busy instances is multiplied. */
function maxConcurrencyOf(design: Design, id: string): number {
  const node = design.nodes.find((n) => n.id === id);
  return node?.type === "function" ? node.maxConcurrency : 0;
}

/**
 * The SVG path of a small line chart for the latest values of a column, scaled to fit a 72 × 22 box
 * with 0 at the bottom. Gaps (no value) break the line. Returns an empty string with fewer than two values.
 */
export function sparkPath(column: Column): string {
  const values = column.slice(-SPARK_SAMPLES);
  if (values.filter((v) => v !== null).length < 2) return "";
  const max = Math.max(...values.map((v) => v ?? 0)) || 1;
  const step = 72 / Math.max(values.length - 1, 1);
  let path = "";
  let drawing = false;
  values.forEach((value, i) => {
    if (value === null) {
      drawing = false;
      return;
    }
    const x = (i * step).toFixed(1);
    const y = (21 - (value / max) * 20).toFixed(1);
    path += `${drawing ? "L" : "M"}${x} ${y} `;
    drawing = true;
  });
  return path.trim();
}

const number = (value: number, digits = 0) =>
  value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });

function Tile({
  metric,
  value,
  unit,
  note,
  spark,
  target,
}: {
  metric: MetricId;
  value: string;
  unit: string;
  note: string;
  spark?: Column;
  /** A problem's target for this number and whether the run meets it now (`undefined`: nothing measured yet). */
  target?: { limit: string; met: boolean | undefined };
}) {
  const path = spark ? sparkPath(spark) : "";
  const status = target?.met === undefined ? "" : target.met ? " met" : " missed";
  return (
    <div className={`tile${status}`}>
      <span className="tile-key">
        {METRICS[metric].term}
        <Explain metric={metric} />
      </span>
      <span className="tile-value">
        {value}
        <small>{unit}</small>
      </span>
      {target ? (
        <span className="tile-note">
          {target.met !== undefined && <Icon name={target.met ? "check" : "x"} small />}
          target {target.limit}
          {target.met === false && " · missed"}
        </span>
      ) : (
        <span className="tile-note" title={note}>
          <span className="tile-note-text">{note}</span>
        </span>
      )}
      {path && (
        <svg className="spark" viewBox="0 0 72 22" aria-hidden="true">
          <path d={path} />
        </svg>
      )}
    </div>
  );
}

/**
 * The headline numbers under the canvas: latency, errors, throughput and cost. A problem with a job
 * wait target shows the oldest waiting job in place of throughput, and one with a failed-jobs target
 * adds a tile for the share of jobs whose work failed. Run numbers are
 * averages over the metrics window (the last few seconds of simulated time); cost follows the design.
 */
export function MetricTiles({
  design,
  metrics: latest,
  history,
  targets = [],
}: {
  design: Design;
  metrics: LiveMetrics | undefined;
  history: MetricsHistory;
  /** In a problem: its targets, shown on the matching tiles with whether the run meets them now. */
  targets?: readonly Target[];
}) {
  // A run that has not moved yet has measured nothing; its zeros would read as results.
  const metrics = latest && latest.windowSeconds > 0 ? latest : undefined;
  /** The tile view of a problem's target for a metric, if the problem has one. */
  const targetFor = (metric: TargetMetric, value: number | undefined) => {
    const target = targets.find((t) => t.metric === metric && t.clients === undefined);
    return (
      target && { limit: formatLimit(target), met: value === undefined ? undefined : value < target.max }
    );
  };
  const columns = history.current();
  const sent = metrics?.nodes.reduce((sum, node) => sum + (node.requestsPerSecond ?? 0), 0) ?? 0;
  const rejectedPerSecond = metrics ? metrics.requests.rejected / metrics.windowSeconds : 0;
  const latency = metrics?.latency;
  const cost = liveCost(design, latest);
  // Right now rather than the longest so far: whether the workers are keeping up is what playing shows.
  const jobAges = metrics?.nodes.flatMap((node) =>
    node.oldestJobAgeMs === undefined ? [] : [node.oldestJobAgeMs],
  );
  const oldestJobMs = jobAges && jobAges.length > 0 ? Math.max(...jobAges) : undefined;

  return (
    <section className="tiles" aria-label="Metrics">
      <Tile
        metric="latencyP99"
        value={latency ? number(latency.p99Ms, latency.p99Ms < 10 ? 1 : 0) : "–"}
        unit="ms"
        note={
          latency
            ? `p50 ${number(latency.p50Ms, latency.p50Ms < 100 ? 1 : 0)} ms · slowest 1% above p99`
            : "no requests yet"
        }
        spark={columns.p99Ms}
        target={targetFor("latencyP99Ms", latency?.p99Ms)}
      />
      <Tile
        metric="errorRate"
        value={metrics ? number(metrics.errorRate * 100, 2) : "–"}
        unit="%"
        note={metrics ? `${number(rejectedPerSecond)} rejected per second` : "no requests yet"}
        spark={columns.rejectedPerSecond}
        target={targetFor(
          "errorRate",
          metrics && metrics.requests.completed + metrics.requests.rejected > 0
            ? metrics.errorRate
            : undefined,
        )}
      />
      {targets.some((target) => target.metric === "jobWaitMs" && target.clients === undefined) ? (
        <Tile
          metric="jobAge"
          value={
            oldestJobMs === undefined
              ? "–"
              : oldestJobMs < 1000
                ? number(oldestJobMs)
                : number(oldestJobMs / 1000, 1)
          }
          unit={oldestJobMs !== undefined && oldestJobMs >= 1000 ? "s" : "ms"}
          note=""
          target={targetFor("jobWaitMs", oldestJobMs)}
        />
      ) : (
        <Tile
          metric="throughput"
          value={metrics ? number(metrics.throughputPerSecond) : "–"}
          unit="/s"
          note={metrics ? `of ${number(sent)} sent per second` : "no requests yet"}
          spark={columns.completedPerSecond}
        />
      )}
      {targets.some((target) => target.metric === "jobErrorRate") && (
        <Tile
          metric="failedJobs"
          value={metrics?.jobErrorRate === undefined ? "–" : number(metrics.jobErrorRate * 100, 2)}
          unit="%"
          note=""
          target={targetFor("jobErrorRate", metrics?.jobErrorRate)}
        />
      )}
      {targets.some((target) => target.metric === "staleReadShare") && (
        <Tile
          metric="staleReads"
          value={metrics?.staleReadShare === undefined ? "–" : number(metrics.staleReadShare * 100, 2)}
          unit="%"
          note=""
          target={targetFor("staleReadShare", metrics?.staleReadShare)}
        />
      )}
      {targets.some((target) => target.metric === "wentWithoutShare") && (
        <Tile
          metric="wentWithout"
          value={metrics?.wentWithoutShare === undefined ? "–" : number(metrics.wentWithoutShare * 100, 1)}
          unit="%"
          note=""
          target={targetFor("wentWithoutShare", metrics?.wentWithoutShare)}
        />
      )}
      {targets.some((target) => target.metric === "lostWrites") && (
        <Tile
          metric="lostWrites"
          value={metrics === undefined ? "–" : number(metrics.lostWrites)}
          unit=""
          note="since the run started"
          target={targetFor("lostWrites", metrics?.lostWrites)}
        />
      )}
      {targets.some((target) => target.metric === "searchLagMs") && (
        <Tile
          metric="searchLag"
          value={metrics === undefined ? "–" : formatTargetValue("searchLagMs", metrics.searchLagMs)}
          unit=""
          note="oldest change not searchable yet"
          target={targetFor("searchLagMs", metrics?.searchLagMs)}
        />
      )}
      {targets.some((target) => target.metric === "lateDroppedShare") && (
        <Tile
          metric="lateDropped"
          value={metrics?.lateDroppedShare === undefined ? "–" : number(metrics.lateDroppedShare * 100, 2)}
          unit="%"
          note=""
          target={targetFor("lateDroppedShare", metrics?.lateDroppedShare)}
        />
      )}
      {targets.some((target) => target.metric === "resultDelayMs") && (
        <Tile
          metric="resultDelay"
          value={
            metrics?.resultDelayMs === undefined
              ? "–"
              : formatTargetValue("resultDelayMs", metrics.resultDelayMs)
          }
          unit=""
          note="from a window's end to its count"
          target={targetFor("resultDelayMs", metrics?.resultDelayMs)}
        />
      )}
      <Tile
        metric="cost"
        value={`$${number(cost)}`}
        unit="/mo"
        note={
          design.nodes.some((node) => node.type === "function")
            ? "machines and function use"
            : "machines only"
        }
        target={targetFor("monthlyCost", cost)}
      />
    </section>
  );
}
