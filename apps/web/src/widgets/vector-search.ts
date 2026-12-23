export interface Point {
  x: number;
  y: number;
}

/** Points that lie together, and the middle of them. */
export interface Group {
  center: Point;
  /** Indexes of its points. */
  members: number[];
}

export interface SearchResult {
  /** Indexes of the groups looked into, nearest center first. */
  groups: number[];
  /** Indexes of the points in them, the only ones compared with the query. */
  compared: number[];
  /** The closest of those, nearest first. */
  found: number[];
  /** The truly closest points, nearest first, and which of them were not found. */
  nearest: number[];
  missed: number[];
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** The `count` of `indexes` whose points are closest to `query`, nearest first. */
const closest = (points: readonly Point[], indexes: readonly number[], query: Point, count: number) =>
  [...indexes]
    .sort((a, b) => distance(points[a]!, query) - distance(points[b]!, query) || a - b)
    .slice(0, count);

/**
 * Divides points into groups around centers, as an index over vectors does when it is built: each point joins
 * its nearest center, each center moves to the middle of its points, and so on until nothing changes much
 * (k-means). Starts from points spread evenly over the list.
 */
export function groupPoints(points: readonly Point[], count: number): Group[] {
  let centers = Array.from({ length: count }, (_, i) => points[Math.floor((i * points.length) / count)]!);
  let groups: Group[] = [];
  for (let round = 0; round < 20; round++) {
    groups = centers.map((center) => ({ center, members: [] }));
    points.forEach((point, i) => {
      const [home] = closest(
        centers,
        centers.map((_, c) => c),
        point,
        1,
      );
      groups[home!]!.members.push(i);
    });
    centers = groups.map(({ center, members }) => {
      if (members.length === 0) return center;
      const middle = (pick: (point: Point) => number) =>
        members.reduce((sum, i) => sum + pick(points[i]!), 0) / members.length;
      return { x: middle((point) => point.x), y: middle((point) => point.y) };
    });
  }
  return groups.map(({ members }, i) => ({ center: centers[i]!, members }));
}

/** Finds the `want` points closest to a query by looking only into the `depth` groups with the nearest centers. */
export function search(
  points: readonly Point[],
  groups: readonly Group[],
  query: Point,
  depth: number,
  want: number,
): SearchResult {
  const all = (list: readonly unknown[]) => list.map((_, i) => i);
  const chosen = closest(
    groups.map((group) => group.center),
    all(groups),
    query,
    depth,
  );
  const compared = chosen.flatMap((i) => groups[i]!.members);
  const found = closest(points, compared, query, want);
  const nearest = closest(points, all(points), query, want);
  return { groups: chosen, compared, found, nearest, missed: nearest.filter((i) => !found.includes(i)) };
}
