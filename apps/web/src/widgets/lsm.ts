/** One key and its value as stored. */
export type Entry = [key: string, value: number];

/**
 * A small LSM tree: a memory table that holds up to `capacity` keys, and files on disk that are
 * never changed once written, newest first. Counts of writes made and entries written to disk show
 * how much extra writing compaction causes.
 */
export interface LsmTree {
  capacity: number;
  memory: Entry[];
  files: Entry[][];
  writes: number;
  diskWrites: number;
}

const sorted = (entries: Iterable<Entry>): Entry[] => [...entries].sort(([a], [b]) => a.localeCompare(b));

export const emptyLsm = (capacity: number): LsmTree => ({
  capacity,
  memory: [],
  files: [],
  writes: 0,
  diskWrites: 0,
});

/** Stores a value in memory; a full memory table is written out as a new sorted file. */
export function write(tree: LsmTree, key: string, value: number): LsmTree {
  const memory = new Map(tree.memory);
  memory.set(key, value);
  const next = { ...tree, memory: sorted(memory), writes: tree.writes + 1 };
  if (memory.size < tree.capacity) return next;
  return {
    ...next,
    memory: [],
    files: [next.memory, ...tree.files],
    diskWrites: tree.diskWrites + memory.size,
  };
}

/**
 * Looks a key up: memory first, then each file from newest to oldest, stopping at the first that has
 * it. With filters, a file that does not hold the key is skipped without being read, as a Bloom filter
 * allows (here without false positives). `checked` lists what was read: "memory" and file indexes.
 */
export function read(
  tree: LsmTree,
  key: string,
  useFilters: boolean,
): { value: number | undefined; checked: ("memory" | number)[] } {
  const checked: ("memory" | number)[] = ["memory"];
  const inMemory = tree.memory.find(([k]) => k === key);
  if (inMemory) return { value: inMemory[1], checked };
  for (const [i, file] of tree.files.entries()) {
    const found = file.find(([k]) => k === key);
    if (useFilters && !found) continue;
    checked.push(i);
    if (found) return { value: found[1], checked };
  }
  return { value: undefined, checked };
}

/** Merges all files into one sorted file, keeping each key's newest value; every kept entry is rewritten. */
export function compact(tree: LsmTree): LsmTree {
  if (tree.files.length < 2) return tree;
  const merged = new Map<string, number>();
  // Oldest first, so newer files overwrite older values.
  for (const file of [...tree.files].reverse()) for (const [key, value] of file) merged.set(key, value);
  return { ...tree, files: [sorted(merged)], diskWrites: tree.diskWrites + merged.size };
}
