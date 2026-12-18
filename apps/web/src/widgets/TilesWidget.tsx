import { useState } from "react";
import { bytes } from "./cardinality";
import { Stepper } from "./Stepper";
import { pyramid, TILE_KB } from "./tiles";

/** The tile pyramid of a web map: tiles per zoom level, and what drawing them all ahead of time costs. */
export function TilesWidget() {
  const [zoom, setZoom] = useState(12);
  const result = pyramid(zoom);
  return (
    <div className="widget">
      <Stepper label="Zoom level" value={zoom} min={0} max={20} onChange={setZoom} />
      <div className="figure-table">
        <table>
          <tbody>
            <tr>
              <th scope="row">Tiles at this level</th>
              <td className="mono">{result.tilesAtLevel.toLocaleString("en-US")}</td>
            </tr>
            <tr>
              <th scope="row">Tiles at every level up to it</th>
              <td className="mono">{result.tilesUpTo.toLocaleString("en-US")}</td>
            </tr>
            <tr>
              <th scope="row">Storage for all of them, at {TILE_KB} KB a tile</th>
              <td className="mono">{bytes(result.bytesUpTo)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="hint">
        Level 0 is the whole world in one tile; each level splits every tile into four. Streets become
        readable around level 15.
      </p>
    </div>
  );
}
