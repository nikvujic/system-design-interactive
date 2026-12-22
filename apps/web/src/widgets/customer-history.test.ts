import { describe, expect, it } from "vitest";
import { customerRows, salesByCountry } from "./customer-history";

describe("sales per country after a customer has moved", () => {
  // Ana bought for 40 and 60 while in Serbia and for 50 in Germany; Bo, in Germany, for 30 and 20.
  it("counts each order where its customer lived then, when every change adds a row", () => {
    expect(salesByCountry("versions", "atSale")).toEqual({
      totals: { Serbia: 100, Germany: 100 },
      right: true,
    });
  });

  it("moves old orders along with the customer when the row is overwritten", () => {
    expect(salesByCountry("overwrite", "atSale")).toEqual({
      totals: { Serbia: 0, Germany: 200 },
      right: false,
    });
  });

  it("answers by where customers live now either way", () => {
    for (const storage of ["overwrite", "versions"] as const)
      expect(salesByCountry(storage, "now")).toEqual({ totals: { Serbia: 0, Germany: 200 }, right: true });
  });

  it("keeps one row per customer when overwriting, and one per change otherwise", () => {
    expect(customerRows("overwrite").map((row) => row.country)).toEqual(["Germany", "Germany"]);
    expect(customerRows("versions").map((row) => [row.name, row.country, row.until])).toEqual([
      ["Ana", "Serbia", "28 Feb"],
      ["Ana", "Germany", undefined],
      ["Bo", "Germany", undefined],
    ]);
  });
});
