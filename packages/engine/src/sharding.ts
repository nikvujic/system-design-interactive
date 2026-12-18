import type { Server, SimRequest } from "./server";

/** Running totals of one shard, as its server counts them. */
export interface ShardTotals {
  completed: number;
  rejected: number;
  busyCoreMicros: number;
  capacityMicros: number;
}

/**
 * The shards of one database: separate databases that each hold part of the items. A request goes
 * to the shard that holds the item it asks for, so the split is only as even as the traffic to the
 * items is. One very popular item keeps a single shard busy however many shards there are.
 */
export class Sharding {
  constructor(readonly shards: readonly Server[]) {}

  /**
   * The shard holding `item`. Items are numbered by popularity, so they are scrambled first: with a
   * plain `item % shards`, the most popular items would always sit together on the first shards.
   */
  shardOf(item: number): number {
    // Knuth's multiplicative hashing: multiplying by 2^32 / golden ratio spreads consecutive numbers
    // across the 32-bit range, and the high bits pick the shard. The low bits would not do: they
    // follow the item's own low bits, so with 2, 4 or 8 shards the result would be `item % shards`.
    return Math.floor(((Math.imul(item, 0x9e3779b1) >>> 0) * this.shards.length) / 2 ** 32);
  }

  receive(request: SimRequest): void {
    this.shards[this.shardOf(request.item!)]!.receive(request);
  }

  get cores(): number {
    return this.shards[0]!.cores;
  }

  get totals(): ShardTotals[] {
    return this.shards.map((shard) => {
      const { completed, rejected, busyCoreMicros, capacityMicros } = shard.stats;
      return { completed, rejected, busyCoreMicros, capacityMicros };
    });
  }
}
