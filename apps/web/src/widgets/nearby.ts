/** A position on the map, in kilometres from its top-left corner. */
export interface Point {
  x: number;
  y: number;
}

export interface Cell {
  col: number;
  row: number;
}

/** A square map divided into `cells` by `cells` square cells. */
export interface GridMap {
  cells: number;
  cellKm: number;
}

export interface NearbySearch {
  /** The cells the search looked in, row by row. */
  searchedCells: Cell[];
  /** Indexes of the drivers in those cells, the only ones whose distance was measured. */
  checked: number[];
  /** The closest of the checked drivers, if any. */
  found: number | undefined;
  /** The closest driver on the whole map, for comparison. */
  nearest: number | undefined;
}

export const distanceKm = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

function cellOf(map: GridMap, point: Point): Cell {
  const index = (km: number) => Math.min(map.cells - 1, Math.max(0, Math.floor(km / map.cellKm)));
  return { col: index(point.x), row: index(point.y) };
}

function closest(drivers: readonly Point[], indexes: readonly number[], rider: Point): number | undefined {
  let best: number | undefined;
  for (const i of indexes)
    if (best === undefined || distanceKm(drivers[i]!, rider) < distanceKm(drivers[best]!, rider)) best = i;
  return best;
}

/**
 * Finds the driver nearest a rider the way a grid index does: look only at the drivers in the rider's
 * cell, or in that cell and the eight around it, and measure the distance to each of them.
 */
export function searchNearby(
  map: GridMap,
  drivers: readonly Point[],
  rider: Point,
  withNeighbours: boolean,
): NearbySearch {
  const home = cellOf(map, rider);
  const reach = withNeighbours ? 1 : 0;
  const searchedCells: Cell[] = [];
  for (let row = home.row - reach; row <= home.row + reach; row++)
    for (let col = home.col - reach; col <= home.col + reach; col++)
      if (row >= 0 && col >= 0 && row < map.cells && col < map.cells) searchedCells.push({ col, row });
  const searched = new Set(searchedCells.map((cell) => `${cell.col},${cell.row}`));
  const checked = drivers.flatMap((driver, i) => {
    const cell = cellOf(map, driver);
    return searched.has(`${cell.col},${cell.row}`) ? [i] : [];
  });
  return {
    searchedCells,
    checked,
    found: closest(drivers, checked, rider),
    nearest: closest(
      drivers,
      drivers.map((_, i) => i),
      rider,
    ),
  };
}
