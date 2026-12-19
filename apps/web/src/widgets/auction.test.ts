import { describe, expect, it } from "vitest";
import { playBids } from "./auction";

const prices = (...bids: [string, number][]) =>
  playBids(bids.map(([bidder, max]) => ({ bidder, max }))).map(
    ({ after, accepted }) => `${accepted ? "" : "refused "}${after.leader} $${after.price}`,
  );

describe("automatic bidding", () => {
  it("starts at the opening price, whatever the first bidder would pay", () => {
    expect(prices(["Ana", 50])).toEqual(["Ana $10"]);
  });

  it("raises the leader's bid just enough to stay ahead, or passes the lead one step above them", () => {
    expect(prices(["Ana", 50], ["Ben", 30], ["Cleo", 80])).toEqual(["Ana $10", "Ana $31", "Cleo $51"]);
  });

  it("lets the first of two equal maximums lead, at that price", () => {
    expect(prices(["Ana", 50], ["Ben", 50])).toEqual(["Ana $10", "Ana $50"]);
    expect(prices(["Ben", 50], ["Ana", 50])).toEqual(["Ben $10", "Ben $50"]);
  });

  it("never charges more than the bidder's maximum when they lead by less than a step", () => {
    expect(prices(["Ana", 50], ["Ben", 50.5])).toEqual(["Ana $10", "Ben $50.5"]);
  });

  it("moves a tied leader a full step ahead once they raise their maximum", () => {
    expect(prices(["Ana", 50], ["Ben", 50], ["Ana", 80])).toEqual(["Ana $10", "Ana $50", "Ana $51"]);
  });

  it("refuses bids that do not beat the price, and lets leaders raise their maximum quietly", () => {
    expect(prices(["Ana", 50], ["Ben", 30], ["Cleo", 31], ["Ana", 60])).toEqual([
      "Ana $10",
      "Ana $31",
      "refused Ana $31",
      "Ana $31",
    ]);
  });
});
