import { useState } from "react";
import { COLUMNS, type Layout, type Query, queryCost, ROWS } from "./storage-layout";

const QUERY_OPTIONS: { id: Query; label: string }[] = [
  { id: "oneOrder", label: "Show order 42" },
  { id: "salesByCountry", label: "Total sales per country" },
];
const LAYOUTS: { id: Layout; label: string }[] = [
  { id: "rows", label: "Row store (transactions)" },
  { id: "columns", label: "Column store (analytics)" },
];
/** A small sketch of the table: 6 rows of 5 columns, the last two being country and amount. */
const SKETCH_ROWS = 6;
const SKETCH_COLUMNS = 5;

function bytes(value: number): string {
  if (value >= 1e9) return `${(value / 1e9).toFixed(1)} GB`;
  if (value >= 1e6) return `${Math.round(value / 1e6)} MB`;
  return `${value} bytes`;
}

/** Whether a sketch cell is read: the query's rows and columns, and with a row store, whole rows. */
function isRead(layout: Layout, query: Query, row: number, column: number): boolean {
  const rowWanted = query === "salesByCountry" || row === 2;
  const columnWanted = query === "oneOrder" || column >= SKETCH_COLUMNS - 2;
  return rowWanted && (layout === "rows" || columnWanted);
}

/** The same query against a row store and a column store: which values each reads, and how much. */
export function StorageLayoutWidget() {
  const [query, setQuery] = useState<Query>("salesByCountry");
  return (
    <div className="widget">
      <div className="geo-places">
        <span className="caption">Query</span>
        {QUERY_OPTIONS.map((option) => (
          <button
            key={option.id}
            type="button"
            className="btn"
            aria-pressed={query === option.id}
            onClick={() => setQuery(option.id)}
          >
            {option.label}
          </button>
        ))}
      </div>
      <div className="layout-compare">
        {LAYOUTS.map((layout) => {
          const cost = queryCost(layout.id, query);
          return (
            <figure key={layout.id} className="layout-store">
              <figcaption className="caption">{layout.label}</figcaption>
              <div
                className={`layout-grid ${layout.id}`}
                role="img"
                aria-label={`${layout.label}: the highlighted values are read`}
              >
                {Array.from({ length: SKETCH_ROWS * SKETCH_COLUMNS }, (_, cell) => {
                  const row = Math.floor(cell / SKETCH_COLUMNS);
                  const column = cell % SKETCH_COLUMNS;
                  return (
                    <span
                      key={`${row}-${column}`}
                      className={isRead(layout.id, query, row, column) ? "layout-cell read" : "layout-cell"}
                    />
                  );
                })}
              </div>
              <p className="figure-readout">
                reads {bytes(cost.bytesRead)} · {cost.placesVisited}{" "}
                {cost.placesVisited === 1 ? "place" : "places"} on disk
              </p>
            </figure>
          );
        })}
      </div>
      <p className="hint">
        {ROWS.toLocaleString("en-US")} orders with {COLUMNS} columns. In the sketch, each row store row and
        each column store column sits together on disk; the last two columns are country and amount.
      </p>
    </div>
  );
}
