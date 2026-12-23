import { type MouseEvent, useState } from "react";
import { groupPoints, type Point, search } from "./vector-search";

const SIZE = 240;
const WANTED = 5;
const CLOUDS: Point[] = [
  { x: 55, y: 60 },
  { x: 170, y: 50 },
  { x: 115, y: 125 },
  { x: 190, y: 165 },
  { x: 55, y: 185 },
];
/** A number from 0 to 1 that looks random but is always the same for `n`. */
const scattered = (n: number) => {
  const mixed = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d) ^ Math.imul(n + 0x9e37, 0x297a2d39);
  return ((mixed ^ (mixed >>> 13)) >>> 0) / 2 ** 32;
};
/** Items whose meanings lie in a few loose clouds, so that the picture is the same every time. */
const ITEMS: Point[] = Array.from({ length: 200 }, (_, i) => {
  const cloud = CLOUDS[i % CLOUDS.length]!;
  const angle = 2 * Math.PI * scattered(7919 * i + 1);
  const radius = 68 * scattered(104_729 * i + 2) ** 0.7;
  const inside = (value: number) => Math.min(SIZE - 6, Math.max(6, value));
  return { x: inside(cloud.x + radius * Math.cos(angle)), y: inside(cloud.y + radius * Math.sin(angle)) };
});
const GROUPS = groupPoints(ITEMS, 12);
const QUERIES: { label: string; at: Point }[] = [
  { label: "Between groups", at: { x: 86, y: 126 } },
  { label: "Inside a group", at: { x: 210, y: 202 } },
  { label: "Near a border", at: { x: 70, y: 74 } },
];

/**
 * Items as points, near each other when they mean similar things, and an index that keeps them in groups. The
 * learner places a query and picks how many groups to look into, and sees the work and what is missed.
 */
export function VectorSearchWidget() {
  const [query, setQuery] = useState<Point>(QUERIES[0]!.at);
  const [depth, setDepth] = useState(1);
  const result = search(ITEMS, GROUPS, query, depth, WANTED);
  const compared = new Set(result.compared);
  const missed = new Set(result.missed);
  const work = result.compared.length + GROUPS.length;

  const place = (event: MouseEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    setQuery({
      x: ((event.clientX - box.left) / box.width) * SIZE,
      y: ((event.clientY - box.top) / box.height) * SIZE,
    });
  };

  return (
    <div className="widget">
      <label className="widget-slider">
        <span className="caption">
          Groups to look into: <b>{depth}</b> of {GROUPS.length}
        </span>
        <input
          type="range"
          min={1}
          max={GROUPS.length}
          value={depth}
          onChange={(event) => setDepth(Number(event.target.value))}
        />
      </label>
      <div className="geo-places">
        {QUERIES.map(({ label, at }) => (
          <button key={label} type="button" className="btn" onClick={() => setQuery(at)}>
            {label}
          </button>
        ))}
      </div>
      {/* Clicking the picture is a shortcut; the buttons above place the query without a pointer. */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the buttons offer the same action by keyboard. */}
      <svg
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className="geo-map"
        role="img"
        aria-label="Items as points, and the ones the search compared with the query"
        onClick={place}
      >
        <rect width={SIZE} height={SIZE} className="geo-cell" />
        {result.found.map((i) => (
          <line
            key={i}
            x1={query.x}
            y1={query.y}
            x2={ITEMS[i]!.x}
            y2={ITEMS[i]!.y}
            className={result.nearest.includes(i) ? "geo-link" : "geo-link picked"}
          />
        ))}
        {result.missed.map((i) => (
          <line
            key={i}
            x1={query.x}
            y1={query.y}
            x2={ITEMS[i]!.x}
            y2={ITEMS[i]!.y}
            className="geo-link missed"
          />
        ))}
        {ITEMS.map((item, i) => (
          <circle
            key={`${item.x},${item.y}`}
            cx={item.x}
            cy={item.y}
            r={3}
            className={`geo-driver${compared.has(i) ? " checked" : ""}${missed.has(i) ? " missed" : ""}`}
          />
        ))}
        <circle cx={query.x} cy={query.y} r={5} className="geo-rider" />
      </svg>
      <p className="hint">
        Click to move the query (the larger dot). Filled dots are the items it was compared with.
      </p>
      <p className={`widget-verdict ${missed.size === 0 ? "ok" : "bad"}`} role="status">
        Found {WANTED - missed.size} of the {WANTED} closest items with {work} comparisons. Comparing with
        every item takes {ITEMS.length}.
      </p>
    </div>
  );
}
