import type { Trace } from "@sdi/engine";

/** How far back the traces shown reach, in simulated microseconds: the same as the longest metrics window. */
export const TRACE_WINDOW = 10_000_000;

/** What the client waited for a request in all: its time in the system plus its network and gateway time. */
export const latencyOf = (trace: Trace) => trace.endedAt - trace.sentAt + trace.travel;

/** The traces worth showing from a recent batch: the slowest answered one, a failed one, and a typical one. */
export interface PickedTraces {
  slowest?: Trace;
  failed?: Trace;
  /** The answered request with the median latency. */
  typical?: Trace;
}

export function pickTraces(traces: readonly Trace[]): PickedTraces {
  const answered = traces
    .filter((trace) => trace.outcome === "ok")
    .sort((a, b) => latencyOf(a) - latencyOf(b));
  return {
    slowest: answered.at(-1),
    // The latest failure: it shows what is going wrong now.
    failed: traces.filter((trace) => trace.outcome !== "ok").at(-1),
    typical: answered[Math.floor((answered.length - 1) / 2)],
  };
}

/** A stretch of one row: waiting for a core, working on one, or waiting for the nodes it called. */
export interface Segment {
  kind: "network" | "wait" | "work" | "calls";
  from: number;
  to: number;
}

export interface WaterfallRow {
  label: string;
  depth: number;
  segments: Segment[];
  /** The row's whole stretch, for the duration shown next to it. */
  from: number;
  to: number;
  refused: boolean;
}

/** Totals for a trace, in microseconds: what the client waited for, and how it divides. */
export interface TimeSpent {
  total: number;
  network: number;
  wait: number;
  work: number;
  /** The rest: between tries, while the client waited to retry. */
  other: number;
}

/**
 * The rows of a waterfall, in microseconds from the moment the client sent the request. The network
 * and gateway time is drawn as two halves, one on the way in and one on the way back, since it adds to
 * the latency without a place in the system's timeline.
 */
export function waterfall(trace: Trace): { rows: WaterfallRow[]; spent: TimeSpent } {
  const half = trace.travel / 2;
  const at = (micros: number) => micros - trace.sentAt + half;
  const end = at(trace.endedAt);
  const rows: WaterfallRow[] = [];
  if (trace.travel > 0) rows.push(networkRow(0, half));
  let wait = 0;
  let work = 0;
  for (const span of trace.spans) {
    const from = at(span.arrivedAt);
    const to = at(span.leftAt);
    const segments: Segment[] = [];
    if (span.startedAt === undefined) {
      // Without a core of its own, such as a service run by someone else, its whole stay is its work.
      if (to > from) segments.push({ kind: "work", from, to });
    } else {
      const started = at(span.startedAt);
      const processed = span.processedAt === undefined ? to : at(span.processedAt);
      if (started > from) segments.push({ kind: "wait", from, to: started });
      if (processed > started) segments.push({ kind: "work", from: started, to: processed });
      if (to > processed) segments.push({ kind: "calls", from: processed, to });
    }
    for (const segment of segments) {
      if (segment.kind === "wait") wait += segment.to - segment.from;
      if (segment.kind === "work") work += segment.to - segment.from;
    }
    rows.push({ label: span.node, depth: span.depth, segments, from, to, refused: span.refused === true });
  }
  if (trace.travel > 0) rows.push(networkRow(end, end + half));
  const total = latencyOf(trace);
  return {
    rows,
    spent: {
      total,
      network: trace.travel,
      wait,
      work,
      other: Math.max(0, total - trace.travel - wait - work),
    },
  };
}

function networkRow(from: number, to: number): WaterfallRow {
  return { label: "network", depth: 0, segments: [{ kind: "network", from, to }], from, to, refused: false };
}

/**
 * The traces of the current run's last few simulated seconds. Like the metrics history, it lives
 * outside React state; the waterfall subscribes and redraws itself.
 */
export class RecentTraces {
  private traces: Trace[] = [];
  private readonly listeners = new Set<() => void>();

  /** Adds newly finished traces; `now` is the run's simulated time. A time before the last means a new run. */
  add(finished: readonly Trace[], now: number): void {
    const kept = this.traces.filter((trace) => trace.endedAt >= now - TRACE_WINDOW && trace.endedAt <= now);
    this.traces = [...kept, ...finished];
    this.emit();
  }

  clear(): void {
    this.traces = [];
    this.emit();
  }

  get current(): readonly Trace[] {
    return this.traces;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}
