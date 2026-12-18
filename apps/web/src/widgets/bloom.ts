import { hash32 } from "./hashing";

export interface BloomFilter {
  bits: boolean[];
  hashes: number;
}

/**
 * The bit positions an item maps to: one per hash function, made from two hashes of the item
 * (position i = h1 + i × h2), the usual way to get many hash functions from two.
 */
function positionsOf(item: string, size: number, hashes: number): number[] {
  const h1 = hash32(item);
  // Odd, so the positions step through the whole filter; `>>> 0` keeps it unsigned after the `|`.
  const h2 = (hash32(`${item}#`) | 1) >>> 0;
  return Array.from({ length: hashes }, (_, i) => (h1 + i * h2) % size);
}

/** A filter of `size` bits with `items` added, each setting the bits of its `hashes` positions. */
export function buildBloomFilter(items: readonly string[], size: number, hashes: number): BloomFilter {
  const bits = new Array<boolean>(size).fill(false);
  for (const item of items) for (const position of positionsOf(item, size, hashes)) bits[position] = true;
  return { bits, hashes };
}

/** Where an item's bits are, and whether all of them are set: if not, the item was never added. */
export function lookUp(filter: BloomFilter, item: string): { positions: number[]; present: boolean } {
  const positions = positionsOf(item, filter.bits.length, filter.hashes);
  return { positions, present: positions.every((position) => filter.bits[position]) };
}

/** The share of 2,000 items that were never added which the filter still reports as possibly present. */
export function falsePositiveShare(filter: BloomFilter): number {
  const probes = 2000;
  let wrong = 0;
  for (let i = 0; i < probes; i++) if (lookUp(filter, `absent-${i}`).present) wrong++;
  return wrong / probes;
}
