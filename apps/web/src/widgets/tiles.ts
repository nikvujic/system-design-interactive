/**
 * A web map is a pyramid of square tiles: zoom level 0 is the whole world in one tile, and each level
 * splits every tile into four, so level z has 4^z tiles. Drawing every tile ahead of time gets
 * expensive fast at high zoom.
 */
/** An average stored tile, as a compressed image; an initial estimate. */
export const TILE_KB = 20;

export interface Pyramid {
  /** Tiles at this zoom level alone. */
  tilesAtLevel: number;
  /** Tiles at every level up to and including this one. */
  tilesUpTo: number;
  /** Storage for every tile up to this level, in bytes. */
  bytesUpTo: number;
}

export function pyramid(zoom: number): Pyramid {
  const tilesAtLevel = 4 ** zoom;
  // 4^0 + 4^1 + ... + 4^z = (4^(z+1) - 1) / 3.
  const tilesUpTo = (4 ** (zoom + 1) - 1) / 3;
  return { tilesAtLevel, tilesUpTo, bytesUpTo: tilesUpTo * TILE_KB * 1000 };
}
