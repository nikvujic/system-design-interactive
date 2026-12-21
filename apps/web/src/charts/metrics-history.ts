import type { LiveMetrics } from "@sdi/engine";

/** One value per sample; `null` where there was nothing to measure (a gap in the line). */
export type Column = (number | null)[];

export interface HistoryColumns {
  /** Simulated time of each sample, in seconds. */
  time: number[];
  p50Ms: Column;
  p99Ms: Column;
  /** Requests completed and rejected per second, as seen by the clients. */
  completedPerSecond: Column;
  rejectedPerSecond: Column;
  /** Share of busy cores per server, database or cache, from 0 to 1, in the order they first appeared. */
  utilization: { id: string; values: Column }[];
  /** Times at which a change to the design started a new run that the history carries on with. */
  changes: number[];
}

/** Samples kept per run. At one sample a second of real time this is ten minutes. */
export const HISTORY_SAMPLES = 600;

/**
 * The metrics of the current run over time, for charts. Each update from the simulation adds one
 * sample. Every sample is the average over the metrics window (the last few seconds of simulated
 * time), so the lines are already smoothed.
 *
 * Like the live store, it lives outside React state: charts subscribe and redraw themselves, and
 * nothing else re-renders when a sample arrives.
 */
export class MetricsHistory {
  private columns: HistoryColumns = emptyColumns();
  private readonly listeners = new Set<() => void>();
  /** Added to the times of the current run, which carries on after earlier ones. */
  private offset = 0;

  constructor(private readonly limit = HISTORY_SAMPLES) {}

  /**
   * Adds a sample. An update for the same simulated time as the last one (sent when pausing)
   * replaces it; an earlier time means a new run, which starts the history again unless it was told
   * to carry on (`continueAfterChange`).
   */
  add(metrics: LiveMetrics): void {
    // A run carried on from has its last sample at the new run's time 0, when nothing is measured yet.
    if (this.offset > 0 && metrics.timeSeconds === 0) return;
    const timeSeconds = metrics.timeSeconds + this.offset;
    const { time } = this.columns;
    const last = time.at(-1);
    if (last !== undefined && timeSeconds < last) {
      this.columns = emptyColumns();
      this.offset = 0;
    } else if (last !== undefined && timeSeconds === last) this.drop(1);

    const c = this.columns;
    c.time.push(timeSeconds);
    c.p50Ms.push(metrics.latency?.p50Ms ?? null);
    c.p99Ms.push(metrics.latency?.p99Ms ?? null);
    c.completedPerSecond.push(metrics.throughputPerSecond);
    c.rejectedPerSecond.push(
      metrics.windowSeconds > 0 ? metrics.requests.rejected / metrics.windowSeconds : 0,
    );
    const addUtilization = (id: string, value: number) => {
      let series = c.utilization.find((s) => s.id === id);
      if (!series) {
        // A server seen for the first time has no values for the earlier samples.
        series = { id, values: new Array<number | null>(c.time.length - 1).fill(null) };
        c.utilization.push(series);
      }
      series.values.push(value);
    };
    for (const node of metrics.nodes) {
      if (node.utilization !== undefined) addUtilization(node.id, node.utilization);
      // A database's read replicas get a line of their own.
      if (node.replicaUtilization !== undefined)
        addUtilization(`${node.id} replicas`, node.replicaUtilization);
    }
    // A server missing from this sample gets a gap, so every column stays the same length.
    for (const series of c.utilization) {
      if (series.values.length < c.time.length) series.values.push(null);
    }

    if (c.time.length > this.limit) {
      this.drop(c.time.length - this.limit, "oldest");
      c.changes = c.changes.filter((change) => change >= c.time[0]!);
    }
    this.notify();
  }

  clear(): void {
    this.columns = emptyColumns();
    this.offset = 0;
    this.notify();
  }

  /**
   * Keeps the samples so far when a change to the design starts a new run: the new run's samples come
   * after them, and the moment of the change is kept in `changes`.
   */
  continueAfterChange(): void {
    const last = this.columns.time.at(-1);
    if (last === undefined) return;
    this.offset = last;
    // Several edits before the next sample are one change.
    if (this.columns.changes.at(-1) !== last) this.columns.changes.push(last);
    this.notify();
  }

  /** Seconds of earlier runs the current one carries on from, to add to its own time. */
  get carriedSeconds(): number {
    return this.offset;
  }

  /** The samples so far. The arrays are reused, so read them, do not keep them. */
  current(): HistoryColumns {
    return this.columns;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private drop(count: number, from: "oldest" | "newest" = "newest"): void {
    const c = this.columns;
    const columns = [
      c.time,
      c.p50Ms,
      c.p99Ms,
      c.completedPerSecond,
      c.rejectedPerSecond,
      ...c.utilization.map((s) => s.values),
    ];
    for (const column of columns) {
      if (from === "oldest") column.splice(0, count);
      else column.splice(-count, count);
    }
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}

function emptyColumns(): HistoryColumns {
  return {
    time: [],
    p50Ms: [],
    p99Ms: [],
    completedPerSecond: [],
    rejectedPerSecond: [],
    utilization: [],
    changes: [],
  };
}
