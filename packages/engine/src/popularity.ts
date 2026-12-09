import type { RandomStream } from "./random";

/** Picks which data item a request asks for: 0 is the most popular item, 1 the next, and so on. */
export type ItemPicker = (rng: RandomStream) => number;

/**
 * Each item's share of requests under a Zipf distribution: the item at rank r (from 1) is requested
 * in proportion to 1 / r^skew. Skew 0 makes all items equally popular; around 1, a few items get
 * most of the requests, as is common in real traffic. Shares add up to 1.
 */
export function zipfShares(items: number, skew: number): Float64Array {
  if (!(Number.isInteger(items) && items > 0 && skew >= 0)) {
    throw new RangeError(`zipf needs a positive number of items and skew >= 0, got ${items} and ${skew}`);
  }
  const shares = new Float64Array(items);
  let total = 0;
  for (let i = 0; i < items; i++) {
    shares[i] = (i + 1) ** -skew;
    total += shares[i]!;
  }
  for (let i = 0; i < items; i++) shares[i]! /= total;
  return shares;
}

/** Picks items at random with the popularity of `zipfShares`. Draws one random number per pick. */
export function zipfPicker(items: number, skew: number): ItemPicker {
  // cumulative[i] is the share of requests for items 0 to i, so a uniform random number falls
  // into item i's stretch exactly as often as item i is requested.
  const cumulative = zipfShares(items, skew);
  for (let i = 1; i < items; i++) cumulative[i]! += cumulative[i - 1]!;
  return (rng) => {
    const target = rng.next();
    let low = 0;
    let high = items - 1; // also the answer if rounding leaves the last sum just below `target`
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (cumulative[middle]! > target) high = middle;
      else low = middle + 1;
    }
    return low;
  };
}
