/**
 * Finding the most played songs in a huge stream without a counter per song: a count-min sketch.
 * It keeps `depth` rows of `width` counters; each play adds one to one counter per row, picked by
 * that row's hash of the song. A song's estimate is the smallest of its counters. Other songs that
 * share a counter can only add to it, so an estimate is never too low, only sometimes too high; more
 * counters per row make collisions, and so errors, rarer.
 */
export const SONGS = 5_000;
export const PLAYS = 50_000;
export const TOP = 5;

/** A small seeded random generator, so the stream is the same every time. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The plays per song: Zipf popularity, so song 0 is the most played, then song 1, and so on. */
function trueCounts(): number[] {
  const weights = Array.from({ length: SONGS }, (_, i) => 1 / (i + 1));
  const total = weights.reduce((sum, w) => sum + w, 0);
  const cumulative: number[] = [];
  let running = 0;
  for (const w of weights) {
    running += w / total;
    cumulative.push(running);
  }
  const random = mulberry32(7);
  const counts = new Array<number>(SONGS).fill(0);
  for (let p = 0; p < PLAYS; p++) {
    const r = random();
    let low = 0;
    let high = SONGS - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (cumulative[middle]! < r) low = middle + 1;
      else high = middle;
    }
    counts[low]!++;
  }
  return counts;
}

const COUNTS = trueCounts();
/** Songs are numbered by popularity, but a stream knows only ids, so they get scattered names. */
export const songName = (song: number) => `song ${((song * 7919) % 9973) + 1}`;

/** Row `row`'s counter for a song: an integer mixing hash with a different seed per row. */
function bucket(song: number, row: number, width: number): number {
  let h = Math.imul((song + 1) ^ Math.imul(row + 1, 0x9e3779b9), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) % width;
}

export interface SketchResult {
  /** The true most played songs, with their real and estimated plays. */
  top: { song: string; plays: number; estimate: number }[];
  /** Whether the sketch's own top songs are exactly the true top songs, in order. */
  sameTop: boolean;
  /** Counters the sketch keeps, against one per song for exact counting. */
  counters: number;
  /** The largest overestimate among the true top songs, as a share of the true count. */
  worstError: number;
}

/** Feeds every play into a sketch of this shape and compares its top songs with the truth. */
export function sketch(width: number, depth: number): SketchResult {
  const table = Array.from({ length: depth }, () => new Array<number>(width).fill(0));
  COUNTS.forEach((plays, song) => {
    for (let row = 0; row < depth; row++) table[row]![bucket(song, row, width)]! += plays;
  });
  const estimate = (song: number) =>
    Math.min(...Array.from({ length: depth }, (_, row) => table[row]![bucket(song, row, width)]!));
  const estimates = COUNTS.map((_, song) => estimate(song));
  const byEstimate = [...estimates.keys()]
    .sort((x, y) => estimates[y]! - estimates[x]! || x - y)
    .slice(0, TOP);
  const top = Array.from({ length: TOP }, (_, song) => ({
    song: songName(song),
    plays: COUNTS[song]!,
    estimate: estimates[song]!,
  }));
  return {
    top,
    sameTop: byEstimate.every((song, i) => song === i),
    counters: width * depth,
    worstError: Math.max(...top.map((t) => (t.estimate - t.plays) / t.plays)),
  };
}
