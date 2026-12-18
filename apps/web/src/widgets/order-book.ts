/**
 * An exchange's order book for one stock: buy orders (bids) and sell orders (asks) waiting at their
 * limit prices. An incoming order trades with the best opposite orders first (lowest asks for a buy,
 * highest bids for a sell), and among orders at the same price, the earliest first: price-time
 * priority. Whatever it cannot fill rests in the book at its own price.
 */
export type Side = "buy" | "sell";

export interface Order {
  id: string;
  side: Side;
  price: number;
  quantity: number;
  /** When it arrived; lower is earlier. */
  time: number;
}

export interface Trade {
  buyer: string;
  seller: string;
  price: number;
  quantity: number;
}

export const BOOK: Order[] = [
  { id: "A1", side: "sell", price: 101, quantity: 30, time: 1 },
  { id: "A2", side: "sell", price: 102, quantity: 50, time: 2 },
  { id: "A3", side: "sell", price: 101, quantity: 20, time: 3 },
  { id: "A4", side: "sell", price: 104, quantity: 40, time: 4 },
  { id: "B1", side: "buy", price: 99, quantity: 40, time: 5 },
  { id: "B2", side: "buy", price: 100, quantity: 25, time: 6 },
  { id: "B3", side: "buy", price: 100, quantity: 35, time: 7 },
];

/** The orders a new order may trade with, best first by price-time priority. */
function opposite(book: readonly Order[], incoming: Order): Order[] {
  return book
    .filter((o) => o.side !== incoming.side)
    .filter((o) => (incoming.side === "buy" ? o.price <= incoming.price : o.price >= incoming.price))
    .sort((x, y) => (incoming.side === "buy" ? x.price - y.price : y.price - x.price) || x.time - y.time);
}

export interface Match {
  trades: Trade[];
  /** The book afterwards: partly filled orders reduced, filled ones gone, any rest of the new order added. */
  book: Order[];
}

/** Matches one incoming order against the book. Trades happen at the resting order's price. */
export function match(book: readonly Order[], incoming: Order): Match {
  const remaining = new Map(book.map((o) => [o.id, o.quantity]));
  const trades: Trade[] = [];
  let left = incoming.quantity;
  for (const resting of opposite(book, incoming)) {
    if (left === 0) break;
    const quantity = Math.min(left, remaining.get(resting.id)!);
    remaining.set(resting.id, remaining.get(resting.id)! - quantity);
    left -= quantity;
    trades.push({
      buyer: incoming.side === "buy" ? incoming.id : resting.id,
      seller: incoming.side === "sell" ? incoming.id : resting.id,
      price: resting.price,
      quantity,
    });
  }
  const after = book.map((o) => ({ ...o, quantity: remaining.get(o.id)! })).filter((o) => o.quantity > 0);
  if (left > 0) after.push({ ...incoming, quantity: left });
  return { trades, book: after };
}
