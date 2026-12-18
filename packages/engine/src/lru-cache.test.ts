import { describe, expect, it } from "vitest";
import { LruCache } from "./lru-cache";
import { zipfPicker, zipfShares } from "./popularity";
import { createStream } from "./random";

describe("LruCache", () => {
  it("misses an item until it is stored", () => {
    const cache = new LruCache(2, 10);
    expect(cache.lookup(3)).toBe(false);
    cache.store(3);
    expect(cache.lookup(3)).toBe(true);
    expect([cache.hits, cache.misses, cache.size]).toEqual([1, 1, 1]);
  });

  it("drops the least recently used item when full", () => {
    const cache = new LruCache(2, 10);
    cache.store(1);
    cache.store(2);
    cache.lookup(1); // now 2 is the least recently used
    cache.store(3);
    expect([1, 2, 3].map((item) => cache.lookup(item))).toEqual([true, false, true]);
    expect(cache.size).toBe(2);
  });

  it("keeps one copy when an item is stored twice", () => {
    const cache = new LruCache(2, 10);
    cache.store(1);
    cache.store(2);
    cache.store(1);
    expect(cache.size).toBe(2);
    cache.store(3);
    expect(cache.lookup(1)).toBe(true);
    expect(cache.lookup(2)).toBe(false);
  });

  it("removes items, keeping the rest in order", () => {
    const cache = new LruCache(3, 10);
    for (const item of [1, 2, 3]) cache.store(item);
    cache.remove(2);
    cache.remove(7); // not stored: nothing happens
    expect(cache.size).toBe(2);
    cache.store(4);
    cache.store(5); // full again: drops 1, the least recently used
    expect([1, 2, 3, 4, 5].map((item) => cache.lookup(item))).toEqual([false, false, true, true, true]);
  });

  it("works with room for a single item", () => {
    const cache = new LruCache(1, 10);
    cache.store(1);
    cache.store(2);
    expect([cache.lookup(1), cache.lookup(2), cache.size]).toEqual([false, true, 1]);
  });

  it("behaves like a simple reference version over many random operations", () => {
    const cache = new LruCache(20, 100);
    const reference: number[] = []; // least recently used first
    const rng = createStream(1, "operations");
    const pick = zipfPicker(100, 0.8);
    for (let i = 0; i < 20_000; i++) {
      const item = pick(rng);
      const index = reference.indexOf(item);
      expect(cache.lookup(item)).toBe(index >= 0);
      if (index >= 0) reference.splice(index, 1);
      else if (reference.length === 20) reference.shift();
      reference.push(item);
      cache.store(item);
    }
  });
});

describe("zipfPicker", () => {
  it("picks every item equally often without skew", () => {
    expect([...zipfShares(4, 0)]).toEqual([0.25, 0.25, 0.25, 0.25]);
  });

  it("picks items as often as their share says", () => {
    const shares = zipfShares(1_000, 1);
    // With skew 1, the second item is requested half as often as the first.
    expect(shares[1]! / shares[0]!).toBeCloseTo(0.5);

    const pick = zipfPicker(1_000, 1);
    const rng = createStream(1, "picks");
    const counts = new Array<number>(1_000).fill(0);
    const picks = 200_000;
    for (let i = 0; i < picks; i++) counts[pick(rng)]!++;
    for (const item of [0, 1, 9]) {
      expect(Math.abs(counts[item]! / picks / shares[item]! - 1)).toBeLessThan(0.05);
    }
  });
});

describe("LruCache with a time-to-live", () => {
  it("misses an item once its time-to-live has passed", () => {
    const cache = new LruCache(10, 10, 1_000);
    cache.store(4, 0);
    expect(cache.lookup(4, 999)).toBe(true);
    expect(cache.lookup(4, 1_000)).toBe(false);
    expect(cache.size).toBe(0);
    expect([cache.hits, cache.misses]).toEqual([1, 1]);
  });

  it("starts a fresh time-to-live when an item is stored again", () => {
    const cache = new LruCache(10, 10, 1_000);
    cache.store(4, 0);
    cache.store(4, 800);
    expect(cache.lookup(4, 1_500)).toBe(true);
    expect(cache.lookup(4, 1_800)).toBe(false);
  });

  it("does not extend the time-to-live when an item is read", () => {
    const cache = new LruCache(10, 10, 1_000);
    cache.store(4, 0);
    expect(cache.lookup(4, 900)).toBe(true);
    expect(cache.lookup(4, 1_100)).toBe(false);
  });

  it("keeps items forever without a time-to-live", () => {
    const cache = new LruCache(10, 10);
    cache.store(4, 0);
    expect(cache.lookup(4, Number.MAX_SAFE_INTEGER)).toBe(true);
  });

  it("brings stored items' expiry forward when the time to live is shortened while running", () => {
    const cache = new LruCache(10, 10, 1_000_000);
    cache.store(4, 0);
    cache.retune(10, 1_000, 500);
    // Item 4 was stored to live until 1,000,000; now it expires 1,000 after the change.
    expect(cache.lookup(4, 1_400)).toBe(true);
    expect(cache.lookup(4, 1_500)).toBe(false);
  });
});
