/**
 * Events about three orders going through a log split into partitions, each read by its own
 * consumer, as in Kafka-style logs. How events are spread over the partitions decides whether the
 * events of one order are handled in the order they happened.
 */

/** Round robin: each event goes to the next partition. By order: all events of an order share one. */
export type Spread = "roundRobin" | "byOrder" | "onePartition";

export const PARTITIONS = 3;

export interface OrderEvent {
  order: "A" | "B" | "C";
  /** 1 placed, 2 paid, 3 shipped: the order they happen in for one order. */
  step: 1 | 2 | 3;
  /** Time units a consumer takes to handle it; a payment check can be slow. */
  duration: number;
}

export const STEP_NAME = { 1: "placed", 2: "paid", 3: "shipped" } as const;

/** The events in the order they were written, one per time unit. */
export const EVENTS: readonly OrderEvent[] = [
  { order: "A", step: 1, duration: 1 },
  { order: "A", step: 2, duration: 4 },
  { order: "B", step: 1, duration: 1 },
  { order: "A", step: 3, duration: 1 },
  { order: "B", step: 2, duration: 3 },
  { order: "C", step: 1, duration: 1 },
  { order: "B", step: 3, duration: 1 },
  { order: "C", step: 2, duration: 1 },
  { order: "C", step: 3, duration: 2 },
];

export interface HandledEvent extends OrderEvent {
  partition: number;
  /** When it was written, and when its consumer started and finished handling it. */
  writtenAt: number;
  start: number;
  finish: number;
}

/** Which partition an event goes to; `index` is its place in the log. */
function partitionOf(spread: Spread, event: OrderEvent, index: number): number {
  if (spread === "onePartition") return 0;
  if (spread === "byOrder") return "ABC".indexOf(event.order) % PARTITIONS;
  return index % PARTITIONS;
}

/**
 * Plays the events through the partitions. Each partition's consumer handles its events one at a
 * time, in the order they were written to it, starting each when it has arrived and the previous
 * one is done.
 */
export function handle(spread: Spread): HandledEvent[] {
  const busyUntil = new Array<number>(PARTITIONS).fill(0);
  return EVENTS.map((event, index) => {
    const partition = partitionOf(spread, event, index);
    const start = Math.max(index, busyUntil[partition]!);
    const finish = start + event.duration;
    busyUntil[partition] = finish;
    return { ...event, partition, writtenAt: index, start, finish };
  });
}

/**
 * Events (`step`) whose handling started before an earlier event of the same order (`before`) was
 * done: handled ahead of it, or alongside it on another consumer.
 */
export function outOfOrder(
  handled: readonly HandledEvent[],
): { order: string; step: number; before: number }[] {
  const found: { order: string; step: number; before: number }[] = [];
  for (const event of handled) {
    const earlier = handled.find(
      (other) => other.order === event.order && other.step < event.step && other.finish > event.start,
    );
    if (earlier) found.push({ order: event.order, step: event.step, before: earlier.step });
  }
  return found;
}

/** When the last event is done. */
export function allDoneAt(handled: readonly HandledEvent[]): number {
  return Math.max(...handled.map((event) => event.finish));
}
