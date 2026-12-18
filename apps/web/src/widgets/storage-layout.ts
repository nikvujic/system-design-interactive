/**
 * One orders table stored two ways: row by row, as transactional databases do, or column by
 * column, as analytics databases do. Which layout reads less depends on the query.
 */
export type Layout = "rows" | "columns";
export type Query = "oneOrder" | "salesByCountry";

export const ROWS = 10_000_000;
export const COLUMNS = 20;
/** Bytes per value, the same for every column, for simplicity. */
export const VALUE_BYTES = 8;

const QUERIES: Record<Query, { rows: number; columns: number }> = {
  // Show one order: every column of one row, found through an index.
  oneOrder: { rows: 1, columns: COLUMNS },
  // Total sales per country: two columns (country, amount) of every row.
  salesByCountry: { rows: ROWS, columns: 2 },
};

export interface Cost {
  bytesRead: number;
  /** Separate places on disk the query has to go to. */
  placesVisited: number;
}

/**
 * What a query reads. A row store keeps each row's values together, so it reads whole rows: every
 * column, needed or not, but one row is in one place. A column store keeps each column together, so
 * it reads only the columns asked for, but one row's values are spread over every column's file.
 */
export function queryCost(layout: Layout, query: Query): Cost {
  const { rows, columns } = QUERIES[query];
  if (layout === "rows") {
    return { bytesRead: rows * COLUMNS * VALUE_BYTES, placesVisited: 1 };
  }
  return { bytesRead: rows * columns * VALUE_BYTES, placesVisited: columns };
}
