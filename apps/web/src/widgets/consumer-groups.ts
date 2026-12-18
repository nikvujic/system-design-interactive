/**
 * A topic split into partitions, read by a group of consumers. Each partition goes to exactly one
 * consumer of the group, so a partition's messages stay in order; a consumer may read several
 * partitions. With more consumers than partitions, the extra consumers have nothing to read.
 */
export const MESSAGES_PER_SECOND = 6_000;
/** What one consumer can process per second; an initial estimate for the diagram. */
export const CONSUMER_CAPACITY = 1_500;

export interface Consumer {
  name: string;
  partitions: number[];
  /** Messages per second arriving on its partitions. */
  load: number;
  /** Whether more arrives than it can process, so its lag grows. */
  behind: boolean;
}

/** Spreads partitions over consumers in turn, as the usual round-robin assignment does. */
export function assign(partitions: number, consumers: number): Consumer[] {
  const perPartition = MESSAGES_PER_SECOND / partitions;
  return Array.from({ length: consumers }, (_, c) => {
    const owned = Array.from({ length: partitions }, (_, p) => p).filter((p) => p % consumers === c);
    const load = owned.length * perPartition;
    return { name: `consumer ${c + 1}`, partitions: owned, load, behind: load > CONSUMER_CAPACITY };
  });
}

export interface GroupSummary {
  idle: number;
  behind: number;
  /** Messages per second the group processes. */
  processed: number;
}

export function summarize(consumers: readonly Consumer[]): GroupSummary {
  return {
    idle: consumers.filter((c) => c.partitions.length === 0).length,
    behind: consumers.filter((c) => c.behind).length,
    processed: consumers.reduce((sum, c) => sum + Math.min(c.load, CONSUMER_CAPACITY), 0),
  };
}
