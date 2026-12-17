import { zipfShares } from "@sdi/engine";
import { hash32 } from "./hashing";

/**
 * Ways to choose a shard key, with how many different values each has and how unevenly traffic falls
 * on them (a Zipf skew). The numbers are illustrative estimates, not measurements of a real system.
 */
export const SHARD_KEYS = {
  user: { label: "User id", values: 100_000, skew: 0.6, valueName: "user" },
  country: { label: "Country", values: 60, skew: 1.1, valueName: "country" },
  product: { label: "Product, during a flash sale", values: 10_000, skew: 1.4, valueName: "product" },
} as const;

export type ShardKeyChoice = keyof typeof SHARD_KEYS;

export interface ShardLoad {
  /** Each shard's share of the traffic, in shard order. */
  shards: number[];
  /** The busiest shard's share. */
  hottest: number;
  /** The single busiest key value's share: no shard holding it can carry less. */
  topValue: number;
}

/** How the traffic splits across `shards` shards when each key value is placed by its hash. */
export function shardLoad(choice: ShardKeyChoice, shards: number): ShardLoad {
  const { values, skew, valueName } = SHARD_KEYS[choice];
  const shares = zipfShares(values, skew);
  const loads = Array.from({ length: shards }, () => 0);
  for (let rank = 0; rank < values; rank++) loads[hash32(`${valueName}-${rank}`) % shards]! += shares[rank]!;
  return { shards: loads, hottest: Math.max(...loads), topValue: shares[0]! };
}
