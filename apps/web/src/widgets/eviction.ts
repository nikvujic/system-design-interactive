/** Which item a full cache drops: the one that came in first, went unused the longest, or was read least. */
export type EvictionPolicy = "oldest" | "leastRecent" | "leastFrequent";

export const PLACES = 3;

/** Reads in the order they arrive, each letter an item. */
export const READS = {
  favorite: "ABACADAEABAC",
  scan: "ABABABCDEFAB",
  moving: "AAABBBCDCDCD",
} as const;
export type ReadPattern = keyof typeof READS;

export interface CachedRead {
  item: string;
  hit: boolean;
  /** The item that had to go to make room, if any. */
  dropped?: string;
  /** What the cache holds afterwards, in the order the items came in. */
  held: string[];
}

interface Entry {
  item: string;
  lastRead: number;
  reads: number;
}

/** Sends the reads of a pattern through an empty cache, which stores each item it had to fetch. */
export function playReads(pattern: ReadPattern, policy: EvictionPolicy): CachedRead[] {
  let entries: Entry[] = [];
  return [...READS[pattern]].map((item, now) => {
    const found = entries.find((entry) => entry.item === item);
    if (found) {
      entries = entries.map((entry) =>
        entry === found ? { ...entry, lastRead: now, reads: entry.reads + 1 } : entry,
      );
      return { item, hit: true, held: entries.map((entry) => entry.item) };
    }
    const dropped = entries.length === PLACES ? toDrop(entries, policy) : undefined;
    entries = [...entries.filter((entry) => entry !== dropped), { item, lastRead: now, reads: 1 }];
    return {
      item,
      hit: false,
      ...(dropped && { dropped: dropped.item }),
      held: entries.map((entry) => entry.item),
    };
  });
}

/** Entries are kept in the order they came in; among items read equally often, the one unused longest goes. */
function toDrop(entries: Entry[], policy: EvictionPolicy): Entry | undefined {
  if (policy === "oldest") return entries[0];
  return [...entries].sort(
    (a, b) => (policy === "leastFrequent" ? a.reads - b.reads : 0) || a.lastRead - b.lastRead,
  )[0];
}

export const hits = (reads: CachedRead[]) => reads.filter((read) => read.hit).length;
