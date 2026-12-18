import { describe, expect, it } from "vitest";
import { queryCost } from "./storage-layout";

describe("queryCost", () => {
  it("reads every column of every row from a row store for a two-column total", () => {
    // 10 million rows × 20 columns × 8 bytes = 1.6 GB.
    expect(queryCost("rows", "salesByCountry").bytesRead).toBe(1_600_000_000);
  });

  it("reads a tenth as much from a column store, since only 2 of the 20 columns are needed", () => {
    expect(queryCost("columns", "salesByCountry").bytesRead).toBe(160_000_000);
  });

  it("finds one whole order in one place in a row store, but in every column's file in a column store", () => {
    expect(queryCost("rows", "oneOrder")).toEqual({ bytesRead: 160, placesVisited: 1 });
    expect(queryCost("columns", "oneOrder")).toEqual({ bytesRead: 160, placesVisited: 20 });
  });
});
