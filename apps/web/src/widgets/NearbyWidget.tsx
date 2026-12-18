import { type MouseEvent, useState } from "react";
import { distanceKm, type Point, searchNearby } from "./nearby";

const MAP = { cells: 6, cellKm: 1 };
const SCALE = 40; // drawing units per kilometre
const SIZE = MAP.cells * MAP.cellKm * SCALE;
const DRIVERS: Point[] = [
  { x: 3.3, y: 2.7 },
  { x: 2.2, y: 2.1 },
  { x: 0.6, y: 0.7 },
  { x: 1.4, y: 4.3 },
  { x: 4.6, y: 1.2 },
  { x: 5.3, y: 4.8 },
  { x: 0.8, y: 2.9 },
  { x: 3.7, y: 5.4 },
  { x: 4.9, y: 3.1 },
  { x: 2.6, y: 4.9 },
  { x: 1.9, y: 0.4 },
  { x: 5.6, y: 0.5 },
  { x: 0.4, y: 5.5 },
  { x: 3.4, y: 0.9 },
  { x: 4.2, y: 4.2 },
];
const PLACES: { label: string; rider: Point }[] = [
  { label: "Near a cell edge", rider: { x: 2.9, y: 2.5 } },
  { label: "Middle of a cell", rider: { x: 4.5, y: 3.5 } },
  { label: "Empty area", rider: { x: 0.5, y: 1.5 } },
];
const metres = (km: number) => `${Math.round(km * 100) * 10} m`;

/**
 * A map of 1 km cells with drivers on it. The learner places the rider and sees which cells a grid
 * search looks in, which driver it picks, and whether a closer driver sat in a cell it skipped.
 */
export function NearbyWidget() {
  const [rider, setRider] = useState<Point>(PLACES[0]!.rider);
  const [withNeighbours, setWithNeighbours] = useState(false);
  const result = searchNearby(MAP, DRIVERS, rider, withNeighbours);
  const checked = new Set(result.checked);
  const found = result.found === undefined ? undefined : DRIVERS[result.found]!;
  const nearest = result.nearest === undefined ? undefined : DRIVERS[result.nearest]!;
  const missed = nearest && result.found !== result.nearest ? nearest : undefined;

  const placeRider = (event: MouseEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const km = (offset: number, length: number) =>
      Math.min(MAP.cells - 0.01, Math.max(0, (offset / length) * MAP.cells * MAP.cellKm));
    setRider({ x: km(event.clientX - box.left, box.width), y: km(event.clientY - box.top, box.height) });
  };

  return (
    <div className="widget">
      <fieldset className="widget-choices">
        <legend className="caption">Search</legend>
        <label className="widget-check">
          <input
            type="radio"
            name="nearby"
            checked={!withNeighbours}
            onChange={() => setWithNeighbours(false)}
          />
          <span>Only the rider's cell</span>
        </label>
        <label className="widget-check">
          <input
            type="radio"
            name="nearby"
            checked={withNeighbours}
            onChange={() => setWithNeighbours(true)}
          />
          <span>The rider's cell and the eight around it</span>
        </label>
      </fieldset>
      <div className="geo-places">
        {PLACES.map((place) => (
          <button key={place.label} type="button" className="btn" onClick={() => setRider(place.rider)}>
            {place.label}
          </button>
        ))}
      </div>
      {/* Clicking the map is a shortcut; the buttons above place the rider without a pointer. */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the place buttons offer the same action by keyboard. */}
      <svg
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className="geo-map"
        role="img"
        aria-label="Map of drivers and the cells the search looks in"
        onClick={placeRider}
      >
        {Array.from({ length: MAP.cells * MAP.cells }, (_, i) => {
          const col = i % MAP.cells;
          const row = Math.floor(i / MAP.cells);
          const searched = result.searchedCells.some((cell) => cell.col === col && cell.row === row);
          return (
            <rect
              key={`${col},${row}`}
              x={col * MAP.cellKm * SCALE}
              y={row * MAP.cellKm * SCALE}
              width={MAP.cellKm * SCALE}
              height={MAP.cellKm * SCALE}
              className={searched ? "geo-cell searched" : "geo-cell"}
            />
          );
        })}
        {found && (
          <line
            x1={rider.x * SCALE}
            y1={rider.y * SCALE}
            x2={found.x * SCALE}
            y2={found.y * SCALE}
            className={missed ? "geo-link picked" : "geo-link"}
          />
        )}
        {missed && (
          <line
            x1={rider.x * SCALE}
            y1={rider.y * SCALE}
            x2={missed.x * SCALE}
            y2={missed.y * SCALE}
            className="geo-link missed"
          />
        )}
        {DRIVERS.map((driver, i) => (
          <circle
            key={`${driver.x},${driver.y}`}
            cx={driver.x * SCALE}
            cy={driver.y * SCALE}
            r={4}
            className={`geo-driver${checked.has(i) ? " checked" : ""}${missed && i === result.nearest ? " missed" : ""}`}
          />
        ))}
        <circle cx={rider.x * SCALE} cy={rider.y * SCALE} r={6} className="geo-rider" />
      </svg>
      <p className="hint">
        Click the map to move the rider (the larger dot). Filled dots are the drivers whose distance was
        measured.
      </p>
      <p className={`widget-verdict ${found && !missed ? "ok" : "bad"}`} role="status">
        {!found
          ? "No driver in the searched cells. A real search would widen the area and try again."
          : missed
            ? `Picked a driver ${metres(distanceKm(found, rider))} away, but one ${metres(distanceKm(missed, rider))} away is in a cell the search skipped.`
            : `Found the nearest driver, ${metres(distanceKm(found, rider))} away, after measuring ${checked.size} of ${DRIVERS.length} drivers.`}
      </p>
    </div>
  );
}
