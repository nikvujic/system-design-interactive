import { describe, expect, it } from "vitest";
import { BOOK, match, type Order } from "./order-book";

const order = (side: "buy" | "sell", price: number, quantity: number): Order => ({
  id: "N",
  side,
  price,
  quantity,
  time: 10,
});

describe("order matching", () => {
  it("fills a buy from the cheapest asks, earliest first at the same price", () => {
    const { trades } = match(BOOK, order("buy", 101, 40));
    expect(trades).toEqual([
      { buyer: "N", seller: "A1", price: 101, quantity: 30 },
      { buyer: "N", seller: "A3", price: 101, quantity: 10 },
    ]);
  });

  it("leaves what it cannot fill resting at its own price", () => {
    const { trades, book } = match(BOOK, order("buy", 101, 70));
    expect(trades.reduce((sum, t) => sum + t.quantity, 0)).toBe(50);
    expect(book).toContainEqual(expect.objectContaining({ id: "N", side: "buy", price: 101, quantity: 20 }));
  });

  it("trades nothing when no price meets the limit", () => {
    const { trades, book } = match(BOOK, order("sell", 101, 10));
    expect(trades).toEqual([]);
    expect(book).toHaveLength(BOOK.length + 1);
  });

  it("fills a sell from the highest bids, earliest first", () => {
    const { trades } = match(BOOK, order("sell", 100, 30));
    expect(trades.map((t) => t.buyer)).toEqual(["B2", "B3"]);
  });
});
