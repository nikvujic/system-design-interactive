/** A 32-bit FNV-1a hash of a string: fast, deterministic and well spread for short keys. */
export function hash32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  // A final mix spreads keys that differ only in their last characters (key-1, key-2) across the range.
  h ^= h >>> 16;
  h = Math.imul(h, 0x45d9f3b);
  h ^= h >>> 16;
  return h >>> 0;
}

/** The keys the widget places: `count` of them, named key-0, key-1 and so on. */
export function sampleKeys(count: number): string[] {
  return Array.from({ length: count }, (_, i) => `key-${i}`);
}

/** Which of `servers` servers each key goes to with modulo hashing: hash(key) mod servers. */
export function assignModulo(keys: readonly string[], servers: number): number[] {
  return keys.map((key) => hash32(key) % servers);
}

/**
 * Which server each key goes to on a hash ring: each server is placed at `pointsPerServer` positions
 * (virtual nodes), and a key belongs to the first server position at or after its own hash, wrapping
 * round at the end.
 */
export function assignRing(keys: readonly string[], servers: number, pointsPerServer: number): number[] {
  const points = ringPoints(servers, pointsPerServer);
  return keys.map((key) => {
    const h = hash32(key);
    let low = 0;
    let high = points.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (points[mid]!.position < h) low = mid + 1;
      else high = mid;
    }
    return points[low % points.length]!.server;
  });
}

/** Every server's positions on the ring, in order around it. */
export function ringPoints(servers: number, pointsPerServer: number): { position: number; server: number }[] {
  const points: { position: number; server: number }[] = [];
  for (let server = 0; server < servers; server++) {
    for (let v = 0; v < pointsPerServer; v++)
      points.push({ position: hash32(`server-${server}#${v}`), server });
  }
  return points.sort((a, b) => a.position - b.position);
}

/** The share of keys whose server differs between two assignments of the same keys. */
export function movedShare(before: readonly number[], after: readonly number[]): number {
  let moved = 0;
  for (let i = 0; i < before.length; i++) if (before[i] !== after[i]) moved++;
  return before.length === 0 ? 0 : moved / before.length;
}

/** The share of keys each server holds. */
export function loadShares(assignment: readonly number[], servers: number): number[] {
  const counts = Array.from({ length: servers }, () => 0);
  for (const server of assignment) counts[server]!++;
  return counts.map((count) => count / Math.max(1, assignment.length));
}
