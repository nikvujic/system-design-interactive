import type { Micros } from "./time";

const NONE = -1;

/**
 * Which data items a cache holds. When it is full, storing a new item drops the one that was used
 * least recently (LRU). Items are numbers from 0 to `itemCount - 1`.
 *
 * The items form a linked list from most to least recently used, kept in two arrays indexed by item,
 * so every operation takes the same short time however large the cache is.
 *
 * With a time to live (`ttl`), each stored item expires: a lookup at or after its expiry time misses
 * and removes it. Storing an item again, as a server does after fetching it, starts a new time to live;
 * reading it does not.
 */
export class LruCache {
  private readonly newer: Int32Array;
  private readonly older: Int32Array;
  private readonly stored: Uint8Array;
  /** When each stored item expires, in simulated microseconds; only with a time to live. */
  private expiresAt: Float64Array | undefined;
  private newest = NONE;
  private oldest = NONE;
  private count = 0;
  private hitCount = 0;
  private missCount = 0;

  constructor(
    private capacity: number,
    private readonly itemCount: number,
    /** How long a stored item stays valid. Without it, items stay until they are dropped. */
    private ttl?: Micros,
  ) {
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new RangeError(`capacity must be a positive integer, got ${capacity}`);
    }
    this.newer = new Int32Array(itemCount).fill(NONE);
    this.older = new Int32Array(itemCount).fill(NONE);
    this.stored = new Uint8Array(itemCount);
    this.expiresAt = ttl ? new Float64Array(itemCount) : undefined;
  }

  /** Items stored now. */
  get size(): number {
    return this.count;
  }

  /** Lookups so far that found their item. */
  get hits(): number {
    return this.hitCount;
  }

  /** Lookups so far that did not. */
  get misses(): number {
    return this.missCount;
  }

  /** Whether the item is stored and has not expired at `now`. Counts as a use of it. */
  lookup(item: number, now: Micros = 0): boolean {
    if (this.stored[item] === 1 && this.expiresAt && now >= this.expiresAt[item]!) this.remove(item);
    if (this.stored[item] !== 1) {
      this.missCount++;
      return false;
    }
    this.hitCount++;
    this.moveToFront(item);
    return true;
  }

  /** Stores an item as the most recently used, dropping the least recently used one if full. */
  store(item: number, now: Micros = 0): void {
    if (this.expiresAt) this.expiresAt[item] = now + this.ttl!;
    // Two requests can miss the same item at the same time; the second finds it stored already.
    if (this.stored[item] === 1) {
      this.moveToFront(item);
      return;
    }
    if (this.count === this.capacity) {
      const dropped = this.oldest;
      this.unlink(dropped);
      this.stored[dropped] = 0;
      this.count--;
    }
    this.stored[item] = 1;
    this.count++;
    this.linkFirst(item);
  }

  /**
   * Changes the size and time to live while running. A smaller cache drops its least recently used
   * items until they fit; stored items expire at most a time to live after `now`.
   */
  retune(capacity: number, ttl: Micros | undefined, now: Micros): void {
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new RangeError(`capacity must be a positive integer, got ${capacity}`);
    }
    this.capacity = capacity;
    while (this.count > this.capacity) this.remove(this.oldest);
    if (ttl) {
      const first = !this.expiresAt;
      if (!this.expiresAt) this.expiresAt = new Float64Array(this.itemCount);
      const expiresAt = this.expiresAt;
      // Stored items live at most `ttl` from now: all of them when a time to live is first set, and
      // those that would otherwise outlive a shortened one.
      for (let item = this.newest; item !== NONE; item = this.older[item]!) {
        expiresAt[item] = first ? now + ttl : Math.min(expiresAt[item]!, now + ttl);
      }
    }
    if (!ttl) this.expiresAt = undefined;
    this.ttl = ttl;
  }

  /** Removes an item, for example because the data it holds has changed. */
  remove(item: number): void {
    if (this.stored[item] !== 1) return;
    this.unlink(item);
    this.stored[item] = 0;
    this.count--;
  }

  private moveToFront(item: number): void {
    if (item === this.newest) return;
    this.unlink(item);
    this.linkFirst(item);
  }

  private linkFirst(item: number): void {
    this.newer[item] = NONE;
    this.older[item] = this.newest;
    if (this.newest === NONE) this.oldest = item;
    else this.newer[this.newest] = item;
    this.newest = item;
  }

  private unlink(item: number): void {
    const newer = this.newer[item]!;
    const older = this.older[item]!;
    if (newer === NONE) this.newest = older;
    else this.older[newer] = older;
    if (older === NONE) this.oldest = newer;
    else this.newer[older] = newer;
  }
}
